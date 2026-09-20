/**
 * Kafka 驱动
 */

import { randomUUID } from 'node:crypto'
import type { Kafka, Admin } from 'kafkajs'
import type { MqDriver } from './types.js'
import { MqError } from './types.js'
import {
  computePeekOffset,
  computePullRange,
  clampCount,
  findPartition,
  type PartitionOffsets,
} from './kafka-offset.js'

interface KafkaConnectionParams {
  brokers: string
  sasl?: { mechanism: string; username: string; password: string }
  ssl?: boolean
}

/** 统一的消息结构，与设计文档定义一致 */
interface KafkaMessageView {
  topic: string
  partition: number
  offset: string
  key: string | null
  value: string | null
  timestamp: number
  headers: Record<string, string | null>
}

/** 按连接参数创建 Kafka 客户端 */
async function createClient(conn: KafkaConnectionParams, timeout: number): Promise<Kafka> {
  const { Kafka: KafkaClient } = await import('kafkajs')
  return new KafkaClient({
    brokers: conn.brokers.split(',').map((b) => b.trim()),
    sasl: conn.sasl
      ? {
          mechanism: conn.sasl.mechanism as 'plain',
          username: conn.sasl.username,
          password: conn.sasl.password,
        }
      : undefined,
    ssl: conn.ssl || undefined,
    connectionTimeout: 5000,
    requestTimeout: timeout,
    // 关闭 kafkajs 自身的重试，避免超时后仍在后台重连
    retry: { retries: 0 },
    logLevel: 1,
  })
}

/** 取指定 Topic 的分区位点 */
async function fetchOffsets(admin: Admin, topic: string): Promise<PartitionOffsets[]> {
  const offsets = await admin.fetchTopicOffsets(topic)
  return offsets.map((o) => ({ partition: o.partition, low: o.low, high: o.high }))
}

export const kafkaDriver: MqDriver = {
  async admin(
    connection: Record<string, unknown>,
    action: string,
    params: Record<string, unknown>,
    timeout: number,
  ): Promise<unknown> {
    const conn = connection as unknown as KafkaConnectionParams
    const kafka = await createClient(conn, timeout)
    const admin = kafka.admin()
    const start = Date.now()

    try {
      await admin.connect()

      switch (action) {
        case 'clusterInfo': {
          const cluster = await admin.describeCluster()
          return { brokers: cluster.brokers, controller: cluster.controller, clusterId: cluster.clusterId }
        }

        case 'listTopics': {
          const names = await admin.listTopics()
          if (names.length === 0) return { topics: [], total: 0 }
          const metadata = await admin.fetchTopicMetadata({ topics: names })
          return {
            topics: metadata.topics.map((t) => ({ name: t.name, partitions: t.partitions.length })),
            total: metadata.topics.length,
          }
        }

        case 'topicDetail': {
          const topic = requireStr(params, 'topic')
          const metadata = await admin.fetchTopicMetadata({ topics: [topic] })
          const offsets = await fetchOffsets(admin, topic)
          const configs = await admin
            .describeConfigs({
              includeSynonyms: false,
              // resourceType 2 表示 TOPIC
              resources: [{ type: 2, name: topic }],
            })
            .catch(() => null)

          const messageCount = offsets.reduce(
            (sum, o) => sum + Number(BigInt(o.high) - BigInt(o.low)),
            0,
          )

          return {
            topic,
            partitions: metadata.topics[0]?.partitions ?? [],
            partitionCount: metadata.topics[0]?.partitions.length ?? 0,
            offsets,
            messageCount,
            configs: configs?.resources?.[0]?.configEntries ?? [],
          }
        }

        case 'topicPartitions': {
          const topic = requireStr(params, 'topic')
          return { topic, partitions: await fetchOffsets(admin, topic) }
        }

        case 'createTopic': {
          const topic = requireStr(params, 'topic')
          const created = await admin.createTopics({
            topics: [
              {
                topic,
                numPartitions: numberOr(params.numPartitions, 1),
                replicationFactor: numberOr(params.replicationFactor, 1),
              },
            ],
          })
          return { topic, created }
        }

        case 'deleteTopic': {
          const topic = requireStr(params, 'topic')
          await admin.deleteTopics({ topics: [topic] })
          return { topic, deleted: true }
        }

        case 'listConsumerGroups': {
          const groups = await admin.listGroups()
          return { groups: groups.groups, total: groups.groups.length }
        }

        case 'consumerProgress': {
          const group = requireStr(params, 'group')
          const description = await admin.describeGroups([group])
          const groupOffsets = await admin.fetchOffsets({ groupId: group })

          // 用 Topic 高水位计算 lag
          const enriched = []
          for (const item of groupOffsets) {
            const topicOffsets = await fetchOffsets(admin, item.topic).catch(() => [])
            enriched.push({
              topic: item.topic,
              partitions: item.partitions.map((p) => {
                const high = findPartition(topicOffsets, p.partition)?.high
                const lag =
                  high !== undefined && p.offset !== '-1'
                    ? Number(BigInt(high) - BigInt(p.offset))
                    : null
                return { partition: p.partition, offset: p.offset, high: high ?? null, lag }
              }),
            })
          }

          const totalLag = enriched.reduce(
            (sum, t) => sum + t.partitions.reduce((s, p) => s + Math.max(0, p.lag ?? 0), 0),
            0,
          )

          return { group, totalLag, offsets: enriched, description: description.groups[0] }
        }

        case 'resetOffset': {
          const group = requireStr(params, 'group')
          const topic = requireStr(params, 'topic')
          const position = typeof params.position === 'string' ? params.position : undefined

          // 按时间戳重置：先定位每个分区在该时刻的 offset
          if (position === 'timestamp' || params.timestamp !== undefined) {
            const timestamp = numberOr(params.timestamp, Date.now())
            const targets = await admin.fetchTopicOffsetsByTimestamp(topic, timestamp)
            await admin.setOffsets({
              groupId: group,
              topic,
              partitions: targets.map((t) => ({ partition: t.partition, offset: t.offset })),
            })
            return { group, topic, timestamp, position: 'timestamp', reset: true }
          }

          const toLatest = position === 'latest'
          await admin.resetOffsets({ groupId: group, topic, earliest: !toLatest })
          return { group, topic, position: toLatest ? 'latest' : 'earliest', reset: true }
        }

        default:
          throw new Error(`Kafka 不支持的 admin action: ${action}`)
      }
    } catch (err) {
      throw new MqError(err instanceof Error ? err.message : String(err), Date.now() - start)
    } finally {
      await admin.disconnect().catch(() => {})
    }
  },

  async message(
    connection: Record<string, unknown>,
    action: string,
    params: Record<string, unknown>,
    timeout: number,
  ): Promise<unknown> {
    const conn = connection as unknown as KafkaConnectionParams
    const kafka = await createClient(conn, timeout)
    const start = Date.now()

    try {
      switch (action) {
        case 'send': {
          const producer = kafka.producer()
          try {
            await producer.connect()
            const topic = requireStr(params, 'topic')
            const result = await producer.send({
              topic,
              messages: [
                {
                  key: typeof params.key === 'string' ? params.key : undefined,
                  value: requireStr(params, 'value'),
                  partition: params.partition === undefined ? undefined : Number(params.partition),
                  headers: isStringRecord(params.headers) ? params.headers : undefined,
                },
              ],
            })
            return { topic, partition: result[0].partition, offset: result[0].baseOffset }
          } finally {
            await producer.disconnect().catch(() => {})
          }
        }

        case 'queryByOffset': {
          const topic = requireStr(params, 'topic')
          const partition = numberOr(params.partition, 0)
          const count = clampCount(params.count)
          const requested = String(numberOr(params.offset, 0))
          return readMessages(kafka, topic, partition, requested, count, timeout)
        }

        case 'queryByTime': {
          const topic = requireStr(params, 'topic')
          const partition = numberOr(params.partition, 0)
          const count = clampCount(params.maxCount)
          const begin = numberOr(params.begin, 0)
          const end = params.end === undefined ? undefined : numberOr(params.end, 0)

          const admin = kafka.admin()
          let startOffset: string
          try {
            await admin.connect()
            const targets = await admin.fetchTopicOffsetsByTimestamp(topic, begin)
            const target = targets.find((t) => t.partition === partition)
            if (!target) throw new Error(`Topic ${topic} 不存在分区 ${partition}`)
            startOffset = target.offset
          } finally {
            await admin.disconnect().catch(() => {})
          }

          // offset 为 -1 表示该时刻之后没有消息
          if (startOffset === '-1') return { messages: [], totalFound: 0, startOffset }

          const result = await readMessages(kafka, topic, partition, startOffset, count, timeout)
          const messages = end === undefined ? result.messages : result.messages.filter((m) => m.timestamp <= end)
          return { ...result, messages, totalFound: messages.length, startOffset }
        }

        case 'peek': {
          const topic = requireStr(params, 'topic')
          const partition = numberOr(params.partition, 0)
          const count = clampCount(params.count)

          const admin = kafka.admin()
          let range: PartitionOffsets
          try {
            await admin.connect()
            const offsets = await fetchOffsets(admin, topic)
            const found = findPartition(offsets, partition)
            if (!found) throw new Error(`Topic ${topic} 不存在分区 ${partition}`)
            range = found
          } finally {
            await admin.disconnect().catch(() => {})
          }

          const startOffset = computePeekOffset(range.low, range.high, count)
          const result = await readMessages(kafka, topic, partition, startOffset, count, timeout)
          return { ...result, low: range.low, high: range.high }
        }

        default:
          throw new Error(`Kafka 不支持的 message action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      throw new MqError(err instanceof Error ? err.message : String(err), Date.now() - start)
    }
  },
}

/**
 * 从指定分区的确定 offset 区间读取消息
 * 区间由高低水位裁剪得出，读满即返回，不依赖固定等待时间
 */
async function readMessages(
  kafka: Kafka,
  topic: string,
  partition: number,
  requestedOffset: string,
  count: number,
  timeout: number,
): Promise<{ messages: KafkaMessageView[]; totalFound: number; startOffset: string; endOffset: string }> {
  const admin = kafka.admin()
  let range: PartitionOffsets
  try {
    await admin.connect()
    const offsets = await fetchOffsets(admin, topic)
    const found = findPartition(offsets, partition)
    if (!found) throw new Error(`Topic ${topic} 不存在分区 ${partition}`)
    range = found
  } finally {
    await admin.disconnect().catch(() => {})
  }

  const pull = computePullRange(range.low, range.high, requestedOffset, count)
  if (pull.count <= 0) {
    return { messages: [], totalFound: 0, startOffset: pull.start, endOffset: pull.end }
  }

  // 临时消费组仅用于一次性读取，读完立即删除，不留下位点
  const groupId = `dbx-read-${randomUUID()}`
  const consumer = kafka.consumer({ groupId, sessionTimeout: 10000, rebalanceTimeout: 10000 })
  const messages: KafkaMessageView[] = []
  const endOffset = BigInt(pull.end)

  try {
    await consumer.connect()
    await consumer.subscribe({ topic, fromBeginning: true })

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        // 超时视为读到的即为全部，不作为错误
        resolve()
      }, timeout)

      const done = () => {
        clearTimeout(timer)
        resolve()
      }

      consumer
        .run({
          autoCommit: false,
          eachBatch: async ({ batch }) => {
            if (batch.partition !== partition) return
            for (const message of batch.messages) {
              if (BigInt(message.offset) >= endOffset) {
                done()
                return
              }
              messages.push(toMessageView(topic, batch.partition, message))
              if (messages.length >= pull.count) {
                done()
                return
              }
            }
            // 本批已到区间末尾
            if (BigInt(batch.lastOffset()) >= endOffset - 1n) done()
          },
        })
        .then(() => {
          // run 启动后才能 seek，这是 kafkajs 的要求
          consumer.seek({ topic, partition, offset: pull.start })
        })
        .catch((err) => {
          clearTimeout(timer)
          reject(err)
        })
    })
  } finally {
    await consumer.disconnect().catch(() => {})
    await deleteGroup(kafka, groupId)
  }

  const result = messages.slice(0, pull.count)
  return { messages: result, totalFound: result.length, startOffset: pull.start, endOffset: pull.end }
}

/** 清理临时消费组，失败不影响主流程 */
async function deleteGroup(kafka: Kafka, groupId: string): Promise<void> {
  const admin: Admin = kafka.admin()
  try {
    await admin.connect()
    await admin.deleteGroups([groupId])
  } catch {
    // 组可能因未提交位点而不存在，忽略
  } finally {
    await admin.disconnect().catch(() => {})
  }
}

/** kafkajs 消息转统一结构 */
function toMessageView(
  topic: string,
  partition: number,
  message: { offset: string; key: Buffer | null; value: Buffer | null; timestamp: string; headers?: unknown },
): KafkaMessageView {
  const headers: Record<string, string | null> = {}
  if (message.headers && typeof message.headers === 'object') {
    for (const [key, value] of Object.entries(message.headers as Record<string, unknown>)) {
      headers[key] = value === null || value === undefined ? null : String(value)
    }
  }
  return {
    topic,
    partition,
    offset: message.offset,
    key: message.key?.toString() ?? null,
    value: message.value?.toString() ?? null,
    timestamp: Number(message.timestamp),
    headers,
  }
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

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
