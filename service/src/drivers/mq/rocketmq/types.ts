/**
 * RocketMQ 管理接口的响应体结构
 * 字段名与服务端 JSON 保持一致
 */

/** Topic 路由信息 */
export interface TopicRouteData {
  orderTopicConf?: string
  queueDatas?: QueueData[]
  brokerDatas?: BrokerData[]
  filterServerTable?: Record<string, string[]>
}

export interface QueueData {
  brokerName: string
  readQueueNums: number
  writeQueueNums: number
  perm: number
  topicSysFlag?: number
}

export interface BrokerData {
  cluster?: string
  brokerName: string
  /** key 为 brokerId，"0" 为 master */
  brokerAddrs: Record<string, string>
}

/** 集群信息 */
export interface ClusterInfo {
  brokerAddrTable?: Record<string, BrokerData>
  clusterAddrTable?: Record<string, string[]>
}

/** Topic 列表 */
export interface TopicList {
  topicList?: string[]
  brokerAddr?: string
}

/** Topic 统计 */
export interface TopicStatsTable {
  offsetTable?: Record<string, TopicOffset>
}

export interface TopicOffset {
  minOffset: number
  maxOffset: number
  lastUpdateTimestamp: number
}

/** 消费组配置 */
export interface SubscriptionGroupWrapper {
  subscriptionGroupTable?: Record<string, Record<string, unknown>>
}

/** 消费进度 */
export interface ConsumeStats {
  offsetTable?: Record<string, OffsetWrapper>
  consumeTps?: number
}

export interface OffsetWrapper {
  brokerOffset: number
  consumerOffset: number
  lastTimestamp?: number
}

/** master 的 brokerId */
export const MASTER_BROKER_ID = '0'

/** 从 BrokerData 中取出 master 地址 */
export function masterAddr(broker: BrokerData): string | null {
  return broker.brokerAddrs?.[MASTER_BROKER_ID] ?? null
}

/** 从集群信息中收集所有 master 地址 */
export function collectMasterAddrs(cluster: ClusterInfo): string[] {
  const table = cluster.brokerAddrTable ?? {}
  const addrs: string[] = []
  for (const broker of Object.values(table)) {
    const addr = masterAddr(broker)
    if (addr) addrs.push(addr)
  }
  return addrs
}

/** 从 Topic 路由中收集所有 master 地址 */
export function collectRouteMasterAddrs(route: TopicRouteData): string[] {
  const addrs: string[] = []
  for (const broker of route.brokerDatas ?? []) {
    const addr = masterAddr(broker)
    if (addr) addrs.push(addr)
  }
  return addrs
}

/** 可写队列列表，用于发送消息时选队列 */
export interface MessageQueue {
  brokerName: string
  brokerAddr: string
  queueId: number
}

/** 从路由信息展开所有可写队列 */
export function collectWritableQueues(route: TopicRouteData): MessageQueue[] {
  const brokerAddrByName = new Map<string, string>()
  for (const broker of route.brokerDatas ?? []) {
    const addr = masterAddr(broker)
    if (addr) brokerAddrByName.set(broker.brokerName, addr)
  }

  const queues: MessageQueue[] = []
  for (const queue of route.queueDatas ?? []) {
    const addr = brokerAddrByName.get(queue.brokerName)
    if (!addr) continue
    // perm 的写权限位为 0x2
    if ((queue.perm & 0x2) === 0) continue
    for (let i = 0; i < queue.writeQueueNums; i++) {
      queues.push({ brokerName: queue.brokerName, brokerAddr: addr, queueId: i })
    }
  }
  return queues
}

/** 从路由信息展开所有可读队列 */
export function collectReadableQueues(route: TopicRouteData): MessageQueue[] {
  const brokerAddrByName = new Map<string, string>()
  for (const broker of route.brokerDatas ?? []) {
    const addr = masterAddr(broker)
    if (addr) brokerAddrByName.set(broker.brokerName, addr)
  }

  const queues: MessageQueue[] = []
  for (const queue of route.queueDatas ?? []) {
    const addr = brokerAddrByName.get(queue.brokerName)
    if (!addr) continue
    // perm 的读权限位为 0x4
    if ((queue.perm & 0x4) === 0) continue
    for (let i = 0; i < queue.readQueueNums; i++) {
      queues.push({ brokerName: queue.brokerName, brokerAddr: addr, queueId: i })
    }
  }
  return queues
}
