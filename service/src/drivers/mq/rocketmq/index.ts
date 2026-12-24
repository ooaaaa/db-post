/**
 * RocketMQ 驱动
 * 通过 remoting 协议直连 NameServer 与 Broker，不依赖 Dashboard 或原生 SDK
 */

import type { MqDriver } from '../types.js'
import { MqError } from '../types.js'
import { RequestCode, ResponseCode } from './request-code.js'
import { invoke, invokeOk, type Invoker } from './transport.js'
import { normalizeExtFields, parseJsonBody, type RemotingRequest } from './remoting.js'
import { aclCredentialsOf, signExtFields, type AclCredentials } from './acl.js'
import { decodeMessages, stringifyProperties, parseCommitLogOffsetFromMsgId, type RocketMessage } from './message-codec.js'
import {
  collectMasterAddrs,
  collectRouteMasterAddrs,
  collectWritableQueues,
  collectReadableQueues,
  type ClusterInfo,
  type TopicList,
  type TopicRouteData,
  type TopicStatsTable,
  type SubscriptionGroupWrapper,
  type ConsumeStats,
  type MessageQueue,
} from './types.js'

interface RocketMQConnectionParams {
  namesrvAddr: string
  accessKey?: string | null
  secretKey?: string | null
}

/** 管理操作使用的消费组名，服务端仅用于标识来源 */
const ADMIN_GROUP = 'DBX_ADMIN_GROUP'

/** 单次拉取的最大消息数上限 */
const MAX_PULL_COUNT = 100

/** 执行上下文，封装寻址与请求发送 */
class RocketMQContext {
  private readonly namesrvAddrs: string[]
  private readonly acl: AclCredentials | null

  constructor(
    conn: RocketMQConnectionParams,
    private readonly timeout: number,
    private readonly invoker: Invoker,
  ) {
    this.namesrvAddrs = conn.namesrvAddr
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    if (this.namesrvAddrs.length === 0) throw new Error('namesrvAddr 不得为空')
    this.acl = aclCredentialsOf(conn.accessKey, conn.secretKey)
  }

  /** ACL 开启时补 AccessKey 与 Signature */
  private sign(request: Omit<RemotingRequest, 'opaque'>): Omit<RemotingRequest, 'opaque'> {
    if (!this.acl) return request
    return {
      ...request,
      extFields: signExtFields(normalizeExtFields(request.extFields), request.body, this.acl),
    }
  }

  /** 向任一可用 NameServer 发请求，全部失败时抛出最后一个错误 */
  async callNameServer(
    code: number,
    extFields?: Record<string, string | number | boolean | undefined>,
    body?: Buffer | null,
  ) {
    let lastError: Error | null = null
    for (const addr of this.namesrvAddrs) {
      try {
        return await invokeOk(this.invoker, addr, this.sign({ code, extFields, body }), this.timeout)
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err))
      }
    }
    throw lastError ?? new Error('没有可用的 NameServer')
  }

  /** 向指定 Broker 发请求 */
  async callBroker(
    addr: string,
    code: number,
    extFields?: Record<string, string | number | boolean | undefined>,
    body?: Buffer | null,
  ) {
    return invokeOk(this.invoker, addr, this.sign({ code, extFields, body }), this.timeout)
  }

  /** 向 Broker 发请求但允许特定响应码，用于 PULL/QUERY 的"未找到"语义 */
  async callBrokerAllowing(
    addr: string,
    allowedCodes: readonly number[],
    code: number,
    extFields?: Record<string, string | number | boolean | undefined>,
    body?: Buffer | null,
  ) {
    const command = await this.invoker(addr, this.sign({ code, extFields, body }), this.timeout)
    if (command.header.code === ResponseCode.SUCCESS || allowedCodes.includes(command.header.code)) {
      return command
    }
    throw new Error(`RocketMQ 返回错误: ${command.header.remark || `响应码 ${command.header.code}`}`)
  }

  /** 获取集群信息 */
  async clusterInfo(): Promise<ClusterInfo> {
    const command = await this.callNameServer(RequestCode.GET_BROKER_CLUSTER_INFO)
    return parseJsonBody<ClusterInfo>(command.body) ?? {}
  }

  /** 获取 Topic 路由 */
  async topicRoute(topic: string): Promise<TopicRouteData> {
    const command = await this.callNameServer(RequestCode.GET_ROUTEINFO_BY_TOPIC, { topic })
    const route = parseJsonBody<TopicRouteData>(command.body)
    if (!route || (route.brokerDatas ?? []).length === 0) {
      throw new Error(`Topic 不存在或没有路由信息: ${topic}`)
    }
    return route
  }

  /** 取 Topic 所在的第一个 master broker 地址 */
  async firstBrokerOf(topic: string): Promise<string> {
    const route = await this.topicRoute(topic)
    const addrs = collectRouteMasterAddrs(route)
    if (addrs.length === 0) throw new Error(`Topic ${topic} 没有可用的 master broker`)
    return addrs[0]
  }

  /** 取集群内所有 master broker 地址 */
  async allMasterAddrs(): Promise<string[]> {
    const addrs = collectMasterAddrs(await this.clusterInfo())
    if (addrs.length === 0) throw new Error('集群中没有可用的 master broker')
    return addrs
  }
}

/** 从连接参数构造上下文 */
function contextOf(
  connection: Record<string, unknown>,
  timeout: number,
  invoker: Invoker,
): RocketMQContext {
  return new RocketMQContext(connection as unknown as RocketMQConnectionParams, timeout, invoker)
}

/** admin 操作实现 */
async function executeAdmin(
  ctx: RocketMQContext,
  action: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (action) {
    case 'clusterInfo': {
      const info = await ctx.clusterInfo()
      return {
        clusters: Object.entries(info.clusterAddrTable ?? {}).map(([name, brokers]) => ({
          cluster: name,
          brokers,
        })),
        brokers: Object.values(info.brokerAddrTable ?? {}).map((b) => ({
          brokerName: b.brokerName,
          cluster: b.cluster,
          addrs: b.brokerAddrs,
        })),
      }
    }

    case 'listTopics': {
      const command = await ctx.callNameServer(RequestCode.GET_ALL_TOPIC_LIST_FROM_NAMESERVER)
      const list = parseJsonBody<TopicList>(command.body) ?? {}
      const topics = list.topicList ?? []
      return { topics: topics.map((name) => ({ name })), total: topics.length }
    }

    case 'topicRoute': {
      const topic = requireStr(params, 'topic')
      return ctx.topicRoute(topic)
    }

    case 'topicDetail':
    case 'topicStats': {
      const topic = requireStr(params, 'topic')
      const route = await ctx.topicRoute(topic)
      const addrs = collectRouteMasterAddrs(route)

      const offsetTable: Record<string, unknown> = {}
      for (const addr of addrs) {
        const command = await ctx.callBroker(addr, RequestCode.GET_TOPIC_STATS_INFO, { topic })
        const stats = parseJsonBody<TopicStatsTable>(command.body)
        Object.assign(offsetTable, stats?.offsetTable ?? {})
      }

      const queueCount = (route.queueDatas ?? []).reduce((sum, q) => sum + q.writeQueueNums, 0)
      const messageCount = Object.values(offsetTable).reduce((sum: number, v) => {
        const o = v as { maxOffset?: number; minOffset?: number }
        return sum + Math.max(0, (o.maxOffset ?? 0) - (o.minOffset ?? 0))
      }, 0)

      return {
        topic,
        queueCount,
        messageCount,
        brokers: route.brokerDatas?.map((b) => b.brokerName) ?? [],
        queueDatas: route.queueDatas ?? [],
        offsetTable,
      }
    }

    case 'createTopic': {
      const topic = requireStr(params, 'topic')
      const queueNums = numberOr(params.numPartitions, 4)
      const addrs = await ctx.allMasterAddrs()

      for (const addr of addrs) {
        await ctx.callBroker(addr, RequestCode.UPDATE_AND_CREATE_TOPIC, {
          topic,
          defaultTopic: 'TBW102',
          readQueueNums: queueNums,
          writeQueueNums: queueNums,
          // 6 = 可读(4) + 可写(2)
          perm: 6,
          topicFilterType: 'SINGLE_TAG',
          topicSysFlag: 0,
          order: false,
        })
      }
      return { topic, queueNums, brokers: addrs, created: true }
    }

    case 'deleteTopic': {
      const topic = requireStr(params, 'topic')
      const brokerAddrs = await ctx.allMasterAddrs()

      for (const addr of brokerAddrs) {
        await ctx.callBroker(addr, RequestCode.DELETE_TOPIC_IN_BROKER, { topic })
      }
      // Broker 删除后还要从 NameServer 摘除路由
      await ctx.callNameServer(RequestCode.DELETE_TOPIC_IN_NAMESRV, { topic })

      return { topic, brokers: brokerAddrs, deleted: true }
    }

    case 'listConsumerGroups': {
      const addrs = await ctx.allMasterAddrs()
      const groups = new Set<string>()
      for (const addr of addrs) {
        const command = await ctx.callBroker(addr, RequestCode.GET_ALL_SUBSCRIPTIONGROUP_CONFIG)
        const wrapper = parseJsonBody<SubscriptionGroupWrapper>(command.body)
        for (const name of Object.keys(wrapper?.subscriptionGroupTable ?? {})) groups.add(name)
      }
      const list = [...groups].sort()
      return { groups: list.map((name) => ({ group: name })), total: list.length }
    }

    case 'consumerProgress': {
      const group = requireStr(params, 'group')
      const topic = typeof params.topic === 'string' ? params.topic : undefined
      const addrs = topic ? collectRouteMasterAddrs(await ctx.topicRoute(topic)) : await ctx.allMasterAddrs()

      const offsets: {
        queue: string
        brokerOffset: number
        consumerOffset: number
        lag: number
        lastTimestamp?: number
      }[] = []
      let consumeTps = 0

      for (const addr of addrs) {
        const command = await ctx.callBroker(addr, RequestCode.GET_CONSUME_STATS, {
          consumerGroup: group,
          ...(topic ? { topic } : {}),
        })
        const stats = parseJsonBody<ConsumeStats>(command.body)
        consumeTps += stats?.consumeTps ?? 0
        for (const [queue, wrapper] of Object.entries(stats?.offsetTable ?? {})) {
          offsets.push({
            queue,
            brokerOffset: wrapper.brokerOffset,
            consumerOffset: wrapper.consumerOffset,
            lag: Math.max(0, wrapper.brokerOffset - wrapper.consumerOffset),
            lastTimestamp: wrapper.lastTimestamp,
          })
        }
      }

      const totalLag = offsets.reduce((sum, o) => sum + o.lag, 0)
      return { group, topic, consumeTps, totalLag, offsets }
    }

    case 'resetOffset': {
      const group = requireStr(params, 'group')
      const topic = requireStr(params, 'topic')
      const position = typeof params.position === 'string' ? params.position : undefined
      // timestamp 为 0 时服务端语义为重置到最早位点
      const timestamp =
        position === 'earliest'
          ? 0
          : position === 'latest'
            ? Date.now()
            : numberOr(params.timestamp, Date.now())

      const addrs = collectRouteMasterAddrs(await ctx.topicRoute(topic))
      const results: Record<string, unknown> = {}
      for (const addr of addrs) {
        const command = await ctx.callBroker(addr, RequestCode.INVOKE_BROKER_TO_RESET_OFFSET, {
          topic,
          group,
          timestamp,
          isForce: true,
        })
        results[addr] = parseJsonBody(command.body) ?? { success: true }
      }
      return { group, topic, timestamp, results }
    }

    default:
      throw new Error(`RocketMQ 不支持的 admin action: ${action}`)
  }
}

/** message 操作实现 */
async function executeMessage(
  ctx: RocketMQContext,
  action: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (action) {
    case 'send': {
      const topic = requireStr(params, 'topic')
      const value = requireStr(params, 'value')
      const route = await ctx.topicRoute(topic)
      const queues = collectWritableQueues(route)
      if (queues.length === 0) throw new Error(`Topic ${topic} 没有可写队列`)

      const queue = selectQueue(queues, params.partition)
      const properties: Record<string, string> = {}
      if (typeof params.key === 'string' && params.key.length > 0) properties['KEYS'] = params.key
      if (typeof params.tag === 'string' && params.tag.length > 0) properties['TAGS'] = params.tag
      properties['WAIT'] = 'true'
      if (isStringRecord(params.headers)) Object.assign(properties, params.headers)

      const command = await ctx.callBroker(
        queue.brokerAddr,
        RequestCode.SEND_MESSAGE_V2,
        {
          // SendMessageRequestHeaderV2 使用单字母缩写字段
          a: 'DBX_PRODUCER_GROUP',
          b: topic,
          c: 'TBW102',
          d: 4,
          e: queue.queueId,
          f: 0,
          g: Date.now(),
          h: 0,
          i: stringifyProperties(properties),
          j: 0,
          k: false,
          m: false,
          n: queue.brokerName,
        },
        Buffer.from(value, 'utf-8'),
      )

      const ext = command.header.extFields ?? {}
      return {
        topic,
        partition: Number(ext.queueId ?? queue.queueId),
        offset: ext.queueOffset ?? null,
        msgId: ext.msgId ?? ext.uniqMsgId ?? null,
        brokerName: queue.brokerName,
      }
    }

    case 'queryByOffset': {
      const topic = requireStr(params, 'topic')
      const offset = numberOr(params.offset, 0)
      const count = clampCount(params.count)
      const queue = await resolveReadQueue(ctx, topic, params.partition)
      const messages = await pullMessages(ctx, queue, topic, BigInt(offset), count)
      return { messages, totalFound: messages.length }
    }

    case 'queryByTime': {
      const topic = requireStr(params, 'topic')
      const begin = numberOr(params.begin, 0)
      const end = params.end === undefined ? undefined : numberOr(params.end, 0)
      const count = clampCount(params.maxCount)
      const queue = await resolveReadQueue(ctx, topic, params.partition)

      const searchCommand = await ctx.callBroker(queue.brokerAddr, RequestCode.SEARCH_OFFSET_BY_TIMESTAMP, {
        topic,
        queueId: queue.queueId,
        timestamp: begin,
      })
      const startOffset = BigInt(searchCommand.header.extFields?.offset ?? '0')

      const pulled = await pullMessages(ctx, queue, topic, startOffset, count)
      // end 为上界时按 bornTimestamp 过滤
      const messages = end === undefined ? pulled : pulled.filter((m) => m.timestamp <= end)
      return { messages, totalFound: messages.length, startOffset: startOffset.toString() }
    }

    case 'queryById': {
      const msgId = requireStr(params, 'msgId')
      const topic = typeof params.topic === 'string' ? params.topic : undefined
      const commitLogOffset = parseCommitLogOffsetFromMsgId(msgId)
      if (commitLogOffset === null) throw new Error(`msgId 格式非法: ${msgId}`)

      // VIEW_MESSAGE_BY_ID 需要发到消息所在 Broker，用 Topic 路由或集群任一 master
      const addrs = topic ? collectRouteMasterAddrs(await ctx.topicRoute(topic)) : await ctx.allMasterAddrs()

      let lastError: Error | null = null
      for (const addr of addrs) {
        try {
          const command = await ctx.callBroker(addr, RequestCode.VIEW_MESSAGE_BY_ID, {
            offset: commitLogOffset.toString(),
            ...(topic ? { topic } : {}),
          })
          const messages = command.body ? decodeMessages(command.body) : []
          if (messages.length > 0) return { messages, totalFound: messages.length }
        } catch (err) {
          lastError = err instanceof Error ? err : new Error(String(err))
        }
      }
      if (lastError) throw lastError
      return { messages: [], totalFound: 0 }
    }

    case 'queryByKey': {
      const topic = requireStr(params, 'topic')
      const key = requireStr(params, 'key')
      const maxNum = clampCount(params.maxCount)
      const addrs = collectRouteMasterAddrs(await ctx.topicRoute(topic))

      const messages: RocketMessage[] = []
      for (const addr of addrs) {
        const command = await ctx.callBrokerAllowing(
          addr,
          [ResponseCode.QUERY_NOT_FOUND],
          RequestCode.QUERY_MESSAGE,
          {
            topic,
            key,
            maxNum,
            beginTimestamp: 0,
            endTimestamp: Date.now(),
            // 服务端按此标记决定是否返回消息体
            _UNIQUE_KEY_QUERY: 'false',
          },
        )
        if (command.body) messages.push(...decodeMessages(command.body))
        if (messages.length >= maxNum) break
      }
      const result = messages.slice(0, maxNum)
      return { messages: result, totalFound: result.length }
    }

    case 'peek': {
      const topic = requireStr(params, 'topic')
      const count = clampCount(params.count)
      const queue = await resolveReadQueue(ctx, topic, params.partition)

      const maxCommand = await ctx.callBroker(queue.brokerAddr, RequestCode.GET_MAX_OFFSET, {
        topic,
        queueId: queue.queueId,
      })
      const maxOffset = BigInt(maxCommand.header.extFields?.offset ?? '0')

      const minCommand = await ctx.callBroker(queue.brokerAddr, RequestCode.GET_MIN_OFFSET, {
        topic,
        queueId: queue.queueId,
      })
      const minOffset = BigInt(minCommand.header.extFields?.offset ?? '0')

      const startOffset = computePeekOffset(minOffset, maxOffset, count)
      const messages = await pullMessages(ctx, queue, topic, startOffset, count)
      return {
        messages,
        totalFound: messages.length,
        minOffset: minOffset.toString(),
        maxOffset: maxOffset.toString(),
      }
    }

    default:
      throw new Error(`RocketMQ 不支持的 message action: ${action}`)
  }
}

/** 计算 peek 的起始 offset：从末尾回退 count 条，但不早于最小位点 */
export function computePeekOffset(minOffset: bigint, maxOffset: bigint, count: number): bigint {
  const target = maxOffset - BigInt(count)
  return target < minOffset ? minOffset : target
}

/** 从指定队列拉取消息 */
async function pullMessages(
  ctx: RocketMQContext,
  queue: MessageQueue,
  topic: string,
  offset: bigint,
  count: number,
): Promise<RocketMessage[]> {
  const command = await ctx.callBrokerAllowing(
    queue.brokerAddr,
    [ResponseCode.PULL_NOT_FOUND, ResponseCode.PULL_RETRY_IMMEDIATELY, ResponseCode.PULL_OFFSET_MOVED],
    RequestCode.PULL_MESSAGE,
    {
      consumerGroup: ADMIN_GROUP,
      topic,
      queueId: queue.queueId,
      queueOffset: offset.toString(),
      maxMsgNums: count,
      // sysFlag 0 表示不提交位点、不挂起、不带子过滤
      sysFlag: 0,
      commitOffset: 0,
      suspendTimeoutMillis: 0,
      subscription: '*',
      subVersion: 0,
      expressionType: 'TAG',
    },
  )

  if (command.header.code !== ResponseCode.SUCCESS || !command.body) return []
  return decodeMessages(command.body).slice(0, count)
}

/** 解析要读的队列，未指定 partition 时取第一个可读队列 */
async function resolveReadQueue(
  ctx: RocketMQContext,
  topic: string,
  partition: unknown,
): Promise<MessageQueue> {
  const route = await ctx.topicRoute(topic)
  const queues = collectReadableQueues(route)
  if (queues.length === 0) throw new Error(`Topic ${topic} 没有可读队列`)

  if (partition === undefined || partition === null) return queues[0]
  const queueId = Number(partition)
  const found = queues.find((q) => q.queueId === queueId)
  if (!found) throw new Error(`Topic ${topic} 不存在队列 ${queueId}`)
  return found
}

/** 选择写入队列，指定 partition 时精确匹配，否则轮转选择 */
export function selectQueue(queues: MessageQueue[], partition: unknown): MessageQueue {
  if (partition === undefined || partition === null) {
    return queues[Math.floor(Math.random() * queues.length)]
  }
  const queueId = Number(partition)
  const found = queues.find((q) => q.queueId === queueId)
  if (!found) throw new Error(`不存在队列 ${queueId}`)
  return found
}

function requireStr(params: Record<string, unknown>, key: string): string {
  const value = params[key]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`params.${key} 必填`)
  return value
}

function numberOr(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function clampCount(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return 10
  return Math.min(Math.floor(n), MAX_PULL_COUNT)
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 创建驱动，invoker 可注入以便测试 */
export function createRocketmqDriver(invoker: Invoker = invoke): MqDriver {
  return {
    async admin(connection, action, params, timeout) {
      const start = Date.now()
      try {
        return await executeAdmin(contextOf(connection, timeout, invoker), action, params)
      } catch (err) {
        throw new MqError(err instanceof Error ? err.message : String(err), Date.now() - start)
      }
    },

    async message(connection, action, params, timeout) {
      const start = Date.now()
      try {
        return await executeMessage(contextOf(connection, timeout, invoker), action, params)
      } catch (err) {
        throw new MqError(err instanceof Error ? err.message : String(err), Date.now() - start)
      }
    },
  }
}

export const rocketmqDriver: MqDriver = createRocketmqDriver()
