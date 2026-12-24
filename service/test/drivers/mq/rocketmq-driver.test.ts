/**
 * RocketMQ 驱动 action 单测
 * 通过注入 invoker 隔离 TCP，验证寻址、请求头构造与响应组装
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createRocketmqDriver, computePeekOffset, selectQueue } from '../../../src/drivers/mq/rocketmq/index.js'
import { RequestCode } from '../../../src/drivers/mq/rocketmq/request-code.js'
import type { RemotingCommand } from '../../../src/drivers/mq/rocketmq/remoting.js'
import type { Invoker } from '../../../src/drivers/mq/rocketmq/transport.js'
import { MqError } from '../../../src/drivers/mq/types.js'
import { buildMessage } from '../../helpers/rocketmq-message.js'

const NAMESRV = '127.0.0.1:9876'
const BROKER = '10.0.0.1:10911'
const conn = { namesrvAddr: NAMESRV }

/** 被记录的一次请求 */
interface Call {
  address: string
  code: number
  extFields: Record<string, string>
  body: Buffer | null
}

/** 按 code 返回预设响应的 invoker */
function fakeInvoker(
  responses: Partial<Record<number, RemotingCommand | ((call: Call) => RemotingCommand)>>,
): { invoker: Invoker; calls: Call[] } {
  const calls: Call[] = []
  const invoker: Invoker = async (address, request, _timeout) => {
    const call: Call = {
      address,
      code: request.code,
      extFields: Object.fromEntries(
        Object.entries(request.extFields ?? {}).map(([k, v]) => [k, String(v)]),
      ),
      body: request.body ?? null,
    }
    calls.push(call)

    const preset = responses[request.code]
    if (!preset) throw new Error(`测试未预设 code ${request.code} 的响应`)
    return typeof preset === 'function' ? preset(call) : preset
  }
  return { invoker, calls }
}

/** 构造成功响应 */
function okResponse(body?: unknown, extFields?: Record<string, string>): RemotingCommand {
  return {
    header: { code: 0, opaque: 1, flag: 0, extFields: extFields ?? null },
    body: body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf-8'),
  }
}

/** 构造带原始字节 body 的成功响应 */
function okRawResponse(body: Buffer, extFields?: Record<string, string>): RemotingCommand {
  return { header: { code: 0, opaque: 1, flag: 0, extFields: extFields ?? null }, body }
}

/** 构造错误响应 */
function errResponse(code: number, remark: string): RemotingCommand {
  return { header: { code, opaque: 1, flag: 0, remark }, body: null }
}

/** 标准的单 broker Topic 路由响应 */
const routeResponse = okResponse({
  brokerDatas: [{ brokerName: 'broker-a', brokerAddrs: { '0': BROKER } }],
  queueDatas: [{ brokerName: 'broker-a', readQueueNums: 2, writeQueueNums: 2, perm: 6 }],
})

/** 标准的集群信息响应 */
const clusterResponse = okResponse({
  brokerAddrTable: { 'broker-a': { brokerName: 'broker-a', cluster: 'c1', brokerAddrs: { '0': BROKER } } },
  clusterAddrTable: { c1: ['broker-a'] },
})

describe('admin: clusterInfo', () => {
  it('向 NameServer 发 GET_BROKER_CLUSTER_INFO 并组装结果', async () => {
    const { invoker, calls } = fakeInvoker({ [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse })
    const driver = createRocketmqDriver(invoker)

    const result = (await driver.admin(conn, 'clusterInfo', {}, 5000)) as {
      clusters: { cluster: string; brokers: string[] }[]
      brokers: { brokerName: string }[]
    }

    assert.equal(calls.length, 1)
    assert.equal(calls[0].address, NAMESRV)
    assert.deepEqual(result.clusters, [{ cluster: 'c1', brokers: ['broker-a'] }])
    assert.equal(result.brokers[0].brokerName, 'broker-a')
  })
})

describe('admin: listTopics', () => {
  it('返回 Topic 名称列表与总数', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ALL_TOPIC_LIST_FROM_NAMESERVER]: okResponse({ topicList: ['A', 'B'] }),
    })
    const driver = createRocketmqDriver(invoker)

    const result = (await driver.admin(conn, 'listTopics', {}, 5000)) as {
      topics: { name: string }[]
      total: number
    }
    assert.deepEqual(result.topics, [{ name: 'A' }, { name: 'B' }])
    assert.equal(result.total, 2)
  })

  it('空列表返回 total 为 0', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ALL_TOPIC_LIST_FROM_NAMESERVER]: okResponse({}),
    })
    const result = (await createRocketmqDriver(invoker).admin(conn, 'listTopics', {}, 5000)) as {
      total: number
    }
    assert.equal(result.total, 0)
  })
})

describe('admin: topicDetail', () => {
  it('先查路由再向 Broker 查统计', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.GET_TOPIC_STATS_INFO]: okResponse({
        offsetTable: { 'q0': { minOffset: 0, maxOffset: 100, lastUpdateTimestamp: 1 } },
      }),
    })

    const result = (await createRocketmqDriver(invoker).admin(
      conn,
      'topicDetail',
      { topic: 'OrderTopic' },
      5000,
    )) as { topic: string; queueCount: number; messageCount: number; brokers: string[] }

    assert.equal(calls[0].code, RequestCode.GET_ROUTEINFO_BY_TOPIC)
    assert.equal(calls[0].extFields.topic, 'OrderTopic')
    assert.equal(calls[1].address, BROKER, '统计请求应发到 Broker')
    assert.equal(result.topic, 'OrderTopic')
    assert.equal(result.queueCount, 2)
    assert.equal(result.messageCount, 100)
    assert.deepEqual(result.brokers, ['broker-a'])
  })

  it('Topic 不存在时报错', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: okResponse({ brokerDatas: [] }),
    })
    await assert.rejects(
      () => createRocketmqDriver(invoker).admin(conn, 'topicDetail', { topic: 'None' }, 5000),
      (err: unknown) => err instanceof MqError && /Topic 不存在/.test(err.message),
    )
  })
})

describe('admin: createTopic', () => {
  it('向所有 master 发创建请求并带默认队列数', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse,
      [RequestCode.UPDATE_AND_CREATE_TOPIC]: okResponse(),
    })

    const result = (await createRocketmqDriver(invoker).admin(
      conn,
      'createTopic',
      { topic: 'NewTopic' },
      5000,
    )) as { topic: string; queueNums: number; created: boolean }

    const createCall = calls.find((c) => c.code === RequestCode.UPDATE_AND_CREATE_TOPIC)
    assert.ok(createCall)
    assert.equal(createCall.address, BROKER)
    assert.equal(createCall.extFields.topic, 'NewTopic')
    assert.equal(createCall.extFields.readQueueNums, '4')
    assert.equal(createCall.extFields.writeQueueNums, '4')
    assert.equal(createCall.extFields.perm, '6')
    assert.equal(result.created, true)
    assert.equal(result.queueNums, 4)
  })

  it('numPartitions 覆盖默认队列数', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse,
      [RequestCode.UPDATE_AND_CREATE_TOPIC]: okResponse(),
    })
    await createRocketmqDriver(invoker).admin(conn, 'createTopic', { topic: 'T', numPartitions: 8 }, 5000)
    const createCall = calls.find((c) => c.code === RequestCode.UPDATE_AND_CREATE_TOPIC)
    assert.equal(createCall?.extFields.writeQueueNums, '8')
  })
})

describe('admin: deleteTopic', () => {
  it('先删 Broker 再删 NameServer 路由', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse,
      [RequestCode.DELETE_TOPIC_IN_BROKER]: okResponse(),
      [RequestCode.DELETE_TOPIC_IN_NAMESRV]: okResponse(),
    })

    const result = (await createRocketmqDriver(invoker).admin(conn, 'deleteTopic', { topic: 'Old' }, 5000)) as {
      deleted: boolean
    }

    const codes = calls.map((c) => c.code)
    assert.ok(
      codes.indexOf(RequestCode.DELETE_TOPIC_IN_BROKER) < codes.indexOf(RequestCode.DELETE_TOPIC_IN_NAMESRV),
      'Broker 删除应先于 NameServer',
    )
    assert.equal(result.deleted, true)
  })
})

describe('admin: listConsumerGroups', () => {
  it('聚合并去重多个 Broker 的消费组', async () => {
    const clusterTwo = okResponse({
      brokerAddrTable: {
        a: { brokerName: 'a', brokerAddrs: { '0': '10.0.0.1:10911' } },
        b: { brokerName: 'b', brokerAddrs: { '0': '10.0.0.2:10911' } },
      },
    })
    const { invoker } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterTwo,
      [RequestCode.GET_ALL_SUBSCRIPTIONGROUP_CONFIG]: (call) =>
        call.address === '10.0.0.1:10911'
          ? okResponse({ subscriptionGroupTable: { g1: {}, g2: {} } })
          : okResponse({ subscriptionGroupTable: { g2: {}, g3: {} } }),
    })

    const result = (await createRocketmqDriver(invoker).admin(conn, 'listConsumerGroups', {}, 5000)) as {
      groups: { group: string }[]
      total: number
    }
    assert.deepEqual(
      result.groups.map((g) => g.group),
      ['g1', 'g2', 'g3'],
    )
    assert.equal(result.total, 3)
  })
})

describe('admin: consumerProgress', () => {
  it('计算 lag 并汇总', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse,
      [RequestCode.GET_CONSUME_STATS]: okResponse({
        consumeTps: 12,
        offsetTable: {
          q0: { brokerOffset: 100, consumerOffset: 90 },
          q1: { brokerOffset: 50, consumerOffset: 50 },
        },
      }),
    })

    const result = (await createRocketmqDriver(invoker).admin(
      conn,
      'consumerProgress',
      { group: 'order-service' },
      5000,
    )) as { group: string; totalLag: number; consumeTps: number; offsets: { lag: number }[] }

    const statsCall = calls.find((c) => c.code === RequestCode.GET_CONSUME_STATS)
    assert.equal(statsCall?.extFields.consumerGroup, 'order-service')
    assert.equal(result.totalLag, 10)
    assert.equal(result.consumeTps, 12)
    assert.deepEqual(
      result.offsets.map((o) => o.lag).sort(),
      [0, 10],
    )
  })

  it('consumerOffset 超过 brokerOffset 时 lag 不为负', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse,
      [RequestCode.GET_CONSUME_STATS]: okResponse({
        offsetTable: { q0: { brokerOffset: 10, consumerOffset: 20 } },
      }),
    })
    const result = (await createRocketmqDriver(invoker).admin(conn, 'consumerProgress', { group: 'g' }, 5000)) as {
      totalLag: number
    }
    assert.equal(result.totalLag, 0)
  })

  it('指定 topic 时按 Topic 路由寻址', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.GET_CONSUME_STATS]: okResponse({ offsetTable: {} }),
    })
    await createRocketmqDriver(invoker).admin(conn, 'consumerProgress', { group: 'g', topic: 'T' }, 5000)
    assert.equal(calls[0].code, RequestCode.GET_ROUTEINFO_BY_TOPIC)
    assert.equal(calls[1].extFields.topic, 'T')
  })
})

describe('admin: resetOffset', () => {
  it('position 为 earliest 时 timestamp 为 0', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.INVOKE_BROKER_TO_RESET_OFFSET]: okResponse({}),
    })
    await createRocketmqDriver(invoker).admin(
      conn,
      'resetOffset',
      { group: 'g', topic: 'T', position: 'earliest' },
      5000,
    )
    const call = calls.find((c) => c.code === RequestCode.INVOKE_BROKER_TO_RESET_OFFSET)
    assert.equal(call?.extFields.timestamp, '0')
    assert.equal(call?.extFields.isForce, 'true')
  })

  it('显式 timestamp 被透传', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.INVOKE_BROKER_TO_RESET_OFFSET]: okResponse({}),
    })
    await createRocketmqDriver(invoker).admin(
      conn,
      'resetOffset',
      { group: 'g', topic: 'T', timestamp: 1725753600000 },
      5000,
    )
    const call = calls.find((c) => c.code === RequestCode.INVOKE_BROKER_TO_RESET_OFFSET)
    assert.equal(call?.extFields.timestamp, '1725753600000')
  })
})

describe('message: send', () => {
  it('使用 V2 缩写头字段并透传消息体', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.SEND_MESSAGE_V2]: okResponse(undefined, {
        queueId: '1',
        queueOffset: '2048',
        msgId: 'MSGID-1',
      }),
    })

    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'send',
      { topic: 'OrderTopic', value: 'hello', key: 'order-1', tag: 'paid', partition: 1 },
      5000,
    )) as { topic: string; partition: number; offset: string; msgId: string }

    const sendCall = calls.find((c) => c.code === RequestCode.SEND_MESSAGE_V2)
    assert.ok(sendCall)
    assert.equal(sendCall.address, BROKER)
    assert.equal(sendCall.extFields.b, 'OrderTopic', 'b 为 topic')
    assert.equal(sendCall.extFields.e, '1', 'e 为 queueId')
    assert.equal(sendCall.body?.toString('utf-8'), 'hello')
    assert.match(sendCall.extFields.i, /order-1/, 'properties 含 KEYS')
    assert.match(sendCall.extFields.i, /paid/, 'properties 含 TAGS')

    assert.equal(result.partition, 1)
    assert.equal(result.offset, '2048')
    assert.equal(result.msgId, 'MSGID-1')
  })

  it('指定不存在的队列时报错', async () => {
    const { invoker } = fakeInvoker({ [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse })
    await assert.rejects(
      () =>
        createRocketmqDriver(invoker).message(conn, 'send', { topic: 'T', value: 'v', partition: 99 }, 5000),
      (err: unknown) => err instanceof MqError && /不存在队列 99/.test(err.message),
    )
  })

  it('Broker 返回错误时抛出 remark', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.SEND_MESSAGE_V2]: errResponse(1, 'broker busy'),
    })
    await assert.rejects(
      () => createRocketmqDriver(invoker).message(conn, 'send', { topic: 'T', value: 'v' }, 5000),
      (err: unknown) => err instanceof MqError && /broker busy/.test(err.message),
    )
  })
})

describe('message: queryByOffset', () => {
  it('按指定 offset 拉取并解码消息', async () => {
    const body = Buffer.concat([
      buildMessage({ topic: 'T', body: 'm1', queueOffset: 5n }),
      buildMessage({ topic: 'T', body: 'm2', queueOffset: 6n }),
    ])
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.PULL_MESSAGE]: okRawResponse(body),
    })

    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByOffset',
      { topic: 'T', offset: 5, count: 10 },
      5000,
    )) as { messages: { value: string }[]; totalFound: number }

    const pullCall = calls.find((c) => c.code === RequestCode.PULL_MESSAGE)
    assert.equal(pullCall?.extFields.queueOffset, '5')
    assert.equal(pullCall?.extFields.maxMsgNums, '10')
    assert.equal(result.totalFound, 2)
    assert.deepEqual(
      result.messages.map((m) => m.value),
      ['m1', 'm2'],
    )
  })

  it('count 截断超量返回', async () => {
    const body = Buffer.concat([
      buildMessage({ topic: 'T', body: 'a' }),
      buildMessage({ topic: 'T', body: 'b' }),
      buildMessage({ topic: 'T', body: 'c' }),
    ])
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.PULL_MESSAGE]: okRawResponse(body),
    })
    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByOffset',
      { topic: 'T', offset: 0, count: 2 },
      5000,
    )) as { totalFound: number }
    assert.equal(result.totalFound, 2)
  })

  it('PULL_NOT_FOUND 返回空列表而非报错', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.PULL_MESSAGE]: errResponse(19, 'no message'),
    })
    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByOffset',
      { topic: 'T', offset: 0 },
      5000,
    )) as { totalFound: number }
    assert.equal(result.totalFound, 0)
  })
})

describe('message: queryByTime', () => {
  it('先按时间定位 offset 再拉取', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.SEARCH_OFFSET_BY_TIMESTAMP]: okResponse(undefined, { offset: '42' }),
      [RequestCode.PULL_MESSAGE]: okRawResponse(
        buildMessage({ topic: 'T', body: 'x', bornTimestamp: 1000 }),
      ),
    })

    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByTime',
      { topic: 'T', begin: 900 },
      5000,
    )) as { startOffset: string; totalFound: number }

    const searchCall = calls.find((c) => c.code === RequestCode.SEARCH_OFFSET_BY_TIMESTAMP)
    assert.equal(searchCall?.extFields.timestamp, '900')
    const pullCall = calls.find((c) => c.code === RequestCode.PULL_MESSAGE)
    assert.equal(pullCall?.extFields.queueOffset, '42')
    assert.equal(result.startOffset, '42')
    assert.equal(result.totalFound, 1)
  })

  it('end 作为上界过滤掉更晚的消息', async () => {
    const body = Buffer.concat([
      buildMessage({ topic: 'T', body: 'in', bornTimestamp: 1000 }),
      buildMessage({ topic: 'T', body: 'out', bornTimestamp: 5000 }),
    ])
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.SEARCH_OFFSET_BY_TIMESTAMP]: okResponse(undefined, { offset: '0' }),
      [RequestCode.PULL_MESSAGE]: okRawResponse(body),
    })

    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByTime',
      { topic: 'T', begin: 500, end: 2000 },
      5000,
    )) as { messages: { value: string }[]; totalFound: number }

    assert.equal(result.totalFound, 1)
    assert.equal(result.messages[0].value, 'in')
  })
})

describe('message: peek', () => {
  it('用最大最小位点回退 count 条', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.GET_MAX_OFFSET]: okResponse(undefined, { offset: '100' }),
      [RequestCode.GET_MIN_OFFSET]: okResponse(undefined, { offset: '0' }),
      [RequestCode.PULL_MESSAGE]: okRawResponse(buildMessage({ topic: 'T', body: 'last' })),
    })

    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'peek',
      { topic: 'T', count: 10 },
      5000,
    )) as { minOffset: string; maxOffset: string; totalFound: number }

    const pullCall = calls.find((c) => c.code === RequestCode.PULL_MESSAGE)
    assert.equal(pullCall?.extFields.queueOffset, '90', '应从 100-10 开始拉取')
    assert.equal(result.minOffset, '0')
    assert.equal(result.maxOffset, '100')
    assert.equal(result.totalFound, 1)
  })

  it('消息不足 count 时从最小位点开始', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.GET_MAX_OFFSET]: okResponse(undefined, { offset: '5' }),
      [RequestCode.GET_MIN_OFFSET]: okResponse(undefined, { offset: '3' }),
      [RequestCode.PULL_MESSAGE]: okRawResponse(Buffer.alloc(0)),
    })
    await createRocketmqDriver(invoker).message(conn, 'peek', { topic: 'T', count: 10 }, 5000)
    const pullCall = calls.find((c) => c.code === RequestCode.PULL_MESSAGE)
    assert.equal(pullCall?.extFields.queueOffset, '3')
  })
})

describe('message: queryByKey', () => {
  it('向 Broker 发 QUERY_MESSAGE 并解码', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.QUERY_MESSAGE]: okRawResponse(
        buildMessage({ topic: 'T', body: 'found', properties: { KEYS: 'order-1' } }),
      ),
    })

    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByKey',
      { topic: 'T', key: 'order-1', maxCount: 5 },
      5000,
    )) as { messages: { key: string }[]; totalFound: number }

    const queryCall = calls.find((c) => c.code === RequestCode.QUERY_MESSAGE)
    assert.equal(queryCall?.extFields.key, 'order-1')
    assert.equal(queryCall?.extFields.maxNum, '5')
    assert.equal(result.totalFound, 1)
    assert.equal(result.messages[0].key, 'order-1')
  })

  it('QUERY_NOT_FOUND 返回空列表', async () => {
    const { invoker } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: routeResponse,
      [RequestCode.QUERY_MESSAGE]: errResponse(22, 'not found'),
    })
    const result = (await createRocketmqDriver(invoker).message(
      conn,
      'queryByKey',
      { topic: 'T', key: 'k' },
      5000,
    )) as { totalFound: number }
    assert.equal(result.totalFound, 0)
  })
})

describe('message: queryById', () => {
  it('从 msgId 解析 offset 并查询', async () => {
    const msgId = '7F000001' + '00002A9F' + '00000000000004D2'
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_BROKER_CLUSTER_INFO]: clusterResponse,
      [RequestCode.VIEW_MESSAGE_BY_ID]: okRawResponse(buildMessage({ topic: 'T', body: 'byid' })),
    })

    const result = (await createRocketmqDriver(invoker).message(conn, 'queryById', { msgId }, 5000)) as {
      messages: { value: string }[]
      totalFound: number
    }

    const viewCall = calls.find((c) => c.code === RequestCode.VIEW_MESSAGE_BY_ID)
    assert.equal(viewCall?.extFields.offset, '1234', 'msgId 末 8 字节为 offset')
    assert.equal(result.totalFound, 1)
    assert.equal(result.messages[0].value, 'byid')
  })

  it('msgId 格式非法时报错', async () => {
    const { invoker } = fakeInvoker({})
    await assert.rejects(
      () => createRocketmqDriver(invoker).message(conn, 'queryById', { msgId: 'zzz' }, 5000),
      (err: unknown) => err instanceof MqError && /msgId 格式非法/.test(err.message),
    )
  })
})

describe('不支持的 action', () => {
  it('admin 未知 action 报错', async () => {
    const { invoker } = fakeInvoker({})
    await assert.rejects(
      () => createRocketmqDriver(invoker).admin(conn, 'compact', {}, 5000),
      (err: unknown) => err instanceof MqError && /不支持的 admin action/.test(err.message),
    )
  })

  it('message 未知 action 报错', async () => {
    const { invoker } = fakeInvoker({})
    await assert.rejects(
      () => createRocketmqDriver(invoker).message(conn, 'consume', {}, 5000),
      (err: unknown) => err instanceof MqError && /不支持的 message action/.test(err.message),
    )
  })

  it('缺必填参数报错', async () => {
    const { invoker } = fakeInvoker({})
    await assert.rejects(
      () => createRocketmqDriver(invoker).admin(conn, 'topicDetail', {}, 5000),
      (err: unknown) => err instanceof MqError && /params\.topic 必填/.test(err.message),
    )
  })
})

describe('NameServer 故障转移', () => {
  it('首个 NameServer 失败时尝试下一个', async () => {
    const calls: string[] = []
    const invoker: Invoker = async (address) => {
      calls.push(address)
      if (address === 'bad:9876') throw new Error('连接失败')
      return okResponse({ topicList: ['A'] })
    }

    const result = (await createRocketmqDriver(invoker).admin(
      { namesrvAddr: 'bad:9876;good:9876' },
      'listTopics',
      {},
      5000,
    )) as { total: number }

    assert.deepEqual(calls, ['bad:9876', 'good:9876'])
    assert.equal(result.total, 1)
  })

  it('全部 NameServer 失败时抛出最后一个错误', async () => {
    const invoker: Invoker = async () => {
      throw new Error('连接失败')
    }
    await assert.rejects(
      () => createRocketmqDriver(invoker).admin({ namesrvAddr: 'a:9876;b:9876' }, 'listTopics', {}, 5000),
      (err: unknown) => err instanceof MqError && /连接失败/.test(err.message),
    )
  })
})

describe('computePeekOffset', () => {
  it('从末尾回退 count 条', () => {
    assert.equal(computePeekOffset(0n, 100n, 10), 90n)
  })

  it('不早于最小位点', () => {
    assert.equal(computePeekOffset(50n, 55n, 10), 50n)
  })

  it('区间刚好等于 count 时返回最小位点', () => {
    assert.equal(computePeekOffset(0n, 10n, 10), 0n)
  })

  it('空队列返回最小位点', () => {
    assert.equal(computePeekOffset(7n, 7n, 5), 7n)
  })
})

describe('selectQueue', () => {
  const queues = [
    { brokerName: 'a', brokerAddr: 'a:1', queueId: 0 },
    { brokerName: 'a', brokerAddr: 'a:1', queueId: 1 },
  ]

  it('指定 partition 时精确匹配', () => {
    assert.equal(selectQueue(queues, 1).queueId, 1)
  })

  it('未指定时返回列表中的某一个', () => {
    const picked = selectQueue(queues, undefined)
    assert.ok(queues.includes(picked))
  })

  it('partition 不存在时报错', () => {
    assert.throws(() => selectQueue(queues, 9), /不存在队列 9/)
  })
})

describe('ACL 签名', () => {
  const topicListResponse = okResponse({ topicList: ['T'] })

  it('同时提供 accessKey 与 secretKey 时附加签名字段', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ALL_TOPIC_LIST_FROM_NAMESERVER]: topicListResponse,
    })
    await createRocketmqDriver(invoker).admin(
      { namesrvAddr: NAMESRV, accessKey: 'ak', secretKey: 'sk' },
      'listTopics',
      {},
      5000,
    )

    assert.equal(calls[0].extFields.AccessKey, 'ak')
    // HMAC-SHA1 输出 20 字节，Base64 后固定 28 字符
    assert.match(calls[0].extFields.Signature, /^[A-Za-z0-9+/]{27}=$/)
  })

  it('未提供凭证时不附加签名字段', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ALL_TOPIC_LIST_FROM_NAMESERVER]: topicListResponse,
    })
    await createRocketmqDriver(invoker).admin(conn, 'listTopics', {}, 5000)

    assert.equal(calls[0].extFields.AccessKey, undefined)
    assert.equal(calls[0].extFields.Signature, undefined)
  })

  it('每个请求的签名随字段变化', async () => {
    const { invoker, calls } = fakeInvoker({
      [RequestCode.GET_ROUTEINFO_BY_TOPIC]: okResponse({ brokerDatas: [], queueDatas: [] }),
    })
    const driver = createRocketmqDriver(invoker)
    const aclConn = { namesrvAddr: NAMESRV, accessKey: 'ak', secretKey: 'sk' }

    await driver.admin(aclConn, 'topicRoute', { topic: 'A' }, 5000).catch(() => {})
    await driver.admin(aclConn, 'topicRoute', { topic: 'B' }, 5000).catch(() => {})

    assert.notEqual(calls[0].extFields.Signature, calls[1].extFields.Signature)
  })
})
