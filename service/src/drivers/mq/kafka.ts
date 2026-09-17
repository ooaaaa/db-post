/**
 * Kafka 驱动
 */

import type { MqDriver } from './types.js'
import { MqError } from './types.js'

interface KafkaConnectionParams {
  brokers: string
  sasl?: { mechanism: string; username: string; password: string }
  ssl?: boolean
}

export const kafkaDriver: MqDriver = {
  async admin(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const { Kafka } = await import('kafkajs')
    const conn = connection as unknown as KafkaConnectionParams
    const brokers = conn.brokers.split(',').map((b) => b.trim())

    const kafka = new Kafka({
      brokers,
      sasl: conn.sasl ? {
        mechanism: conn.sasl.mechanism as 'plain',
        username: conn.sasl.username,
        password: conn.sasl.password,
      } : undefined,
      ssl: conn.ssl || undefined,
      connectionTimeout: 5000,
      requestTimeout: timeout,
    })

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
          const topics = await admin.listTopics()
          const metadata = await admin.fetchTopicMetadata({ topics })
          return {
            topics: metadata.topics.map((t) => ({
              name: t.name,
              partitions: t.partitions.length,
            })),
          }
        }

        case 'topicDetail': {
          const topic = requireStr(params, 'topic')
          const metadata = await admin.fetchTopicMetadata({ topics: [topic] })
          const offsets = await admin.fetchTopicOffsets(topic)
          return { ...metadata.topics[0], offsets }
        }

        case 'topicPartitions': {
          const topic = requireStr(params, 'topic')
          const offsets = await admin.fetchTopicOffsets(topic)
          return { topic, partitions: offsets }
        }

        case 'createTopic': {
          const topic = requireStr(params, 'topic')
          const created = await admin.createTopics({
            topics: [{
              topic,
              numPartitions: Number(params.numPartitions) || 1,
              replicationFactor: Number(params.replicationFactor) || 1,
            }],
          })
          return { created }
        }

        case 'deleteTopic': {
          const topic = requireStr(params, 'topic')
          await admin.deleteTopics({ topics: [topic] })
          return { deleted: true }
        }

        case 'listConsumerGroups': {
          const groups = await admin.listGroups()
          return { groups: groups.groups }
        }

        case 'consumerProgress': {
          const group = requireStr(params, 'group')
          const description = await admin.describeGroups([group])
          const offsets = await admin.fetchOffsets({ groupId: group })
          return { group, offsets, description: description.groups[0] }
        }

        case 'resetOffset': {
          const group = requireStr(params, 'group')
          const topic = requireStr(params, 'topic')
          // kafkajs 不直接支持按时间重置，需要先获取时间对应的 offset
          await admin.resetOffsets({ groupId: group, topic, earliest: true })
          return { reset: true }
        }

        default:
          throw new Error(`Kafka 不支持的 admin action: ${action}`)
      }
    } catch (err) {
      const duration = Date.now() - start
      throw new MqError(err instanceof Error ? err.message : String(err), duration)
    } finally {
      await admin.disconnect().catch(() => {})
    }
  },

  async message(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const { Kafka } = await import('kafkajs')
    const conn = connection as unknown as KafkaConnectionParams
    const brokers = conn.brokers.split(',').map((b) => b.trim())

    const kafka = new Kafka({
      brokers,
      sasl: conn.sasl ? {
        mechanism: conn.sasl.mechanism as 'plain',
        username: conn.sasl.username,
        password: conn.sasl.password,
      } : undefined,
      ssl: conn.ssl || undefined,
      connectionTimeout: 5000,
      requestTimeout: timeout,
    })

    const start = Date.now()

    switch (action) {
      case 'send': {
        const producer = kafka.producer()
        try {
          await producer.connect()
          const topic = requireStr(params, 'topic')
          const result = await producer.send({
            topic,
            messages: [{
              key: params.key as string || undefined,
              value: requireStr(params, 'value'),
              partition: params.partition as number | undefined,
              headers: params.headers as Record<string, string> | undefined,
            }],
          })
          return { topic, partition: result[0].partition, offset: result[0].baseOffset }
        } finally {
          await producer.disconnect().catch(() => {})
        }
      }

      case 'queryByOffset':
      case 'peek': {
        const admin = kafka.admin()
        const consumer = kafka.consumer({ groupId: `dbx-peek-${Date.now()}` })
        try {
          await admin.connect()
          await consumer.connect()

          const topic = requireStr(params, 'topic')
          const partition = Number(params.partition) || 0
          const count = Math.min(Number(params.count) || 10, 100)

          let offset: string
          if (action === 'peek') {
            const offsets = await admin.fetchTopicOffsets(topic)
            const partOffset = offsets.find((o) => o.partition === partition)
            offset = String(Math.max(0, Number(partOffset?.offset ?? 0) - count))
          } else {
            offset = String(params.offset ?? 0)
          }

          await consumer.subscribe({ topic, fromBeginning: false })

          const messages: unknown[] = []
          await new Promise<void>((resolve) => {
            let collected = 0
            const timer = setTimeout(resolve, Math.min(timeout, 5000))

            consumer.run({
              eachMessage: async ({ message, partition: p }) => {
                messages.push({
                  topic,
                  partition: p,
                  offset: message.offset,
                  key: message.key?.toString() ?? null,
                  value: message.value?.toString() ?? null,
                  timestamp: Number(message.timestamp),
                  headers: message.headers ? Object.fromEntries(
                    Object.entries(message.headers).map(([k, v]) => [k, v?.toString() ?? null]),
                  ) : {},
                })
                collected++
                if (collected >= count) { clearTimeout(timer); resolve() }
              },
            })

            consumer.seek({ topic, partition, offset })
          })

          return { messages, totalFound: messages.length }
        } finally {
          await consumer.disconnect().catch(() => {})
          await admin.disconnect().catch(() => {})
        }
      }

      default:
        throw new MqError(`Kafka 不支持的 message action: ${action}`, Date.now() - start)
    }
  },
}

function requireStr(params: Record<string, unknown>, key: string): string {
  const val = params[key]
  if (!val || typeof val !== 'string') throw new Error(`params.${key} 必填`)
  return val
}
