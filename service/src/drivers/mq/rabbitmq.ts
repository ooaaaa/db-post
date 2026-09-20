/**
 * RabbitMQ 驱动
 * 通过 Management HTTP API 操作
 */

import type { MqDriver } from './types.js'
import { MqError } from './types.js'

interface RabbitConnectionParams {
  url: string
  username: string
  password: string
  vhost?: string
}

/** Management API 返回的消息结构 */
interface RabbitRawMessage {
  payload?: unknown
  routing_key?: unknown
  exchange?: unknown
  properties?: { headers?: unknown; timestamp?: unknown } | null
  message_count?: unknown
  redelivered?: unknown
}

/** 统一的消息结构 */
export interface RabbitMessageView {
  topic: string
  key: string | null
  value: string | null
  timestamp: number
  headers: Record<string, unknown>
  exchange: string | null
  redelivered: boolean
}

/** RabbitMQ 不支持的 message action，明确说明原因 */
const UNSUPPORTED_MESSAGE_ACTIONS: Record<string, string> = {
  queryByOffset: 'RabbitMQ 没有 offset 概念，无法按位点查询；请使用 peek 预览队列消息',
  queryByTime: 'RabbitMQ Management API 不支持按时间范围检索消息；请使用 peek 预览队列消息',
  queryById: 'RabbitMQ 不提供按消息 ID 检索的能力；请使用 peek 预览队列消息',
  queryByKey: 'RabbitMQ 不提供按 Key 检索的能力；请使用 peek 预览队列消息',
}

/**
 * 把 Management API 的消息映射为统一结构
 * key 对应 routing_key，timestamp 取 properties.timestamp（单位秒，转毫秒）
 */
export function toRabbitMessageView(raw: RabbitRawMessage, queue: string): RabbitMessageView {
  const properties = (raw.properties ?? {}) as { headers?: unknown; timestamp?: unknown }
  const rawTimestamp = Number(properties.timestamp)
  // AMQP 的 timestamp 属性以秒为单位
  const timestamp = Number.isFinite(rawTimestamp) && rawTimestamp > 0 ? rawTimestamp * 1000 : 0

  return {
    topic: queue,
    key: typeof raw.routing_key === 'string' ? raw.routing_key : null,
    value: typeof raw.payload === 'string' ? raw.payload : raw.payload === undefined ? null : String(raw.payload),
    timestamp,
    headers: isRecord(properties.headers) ? properties.headers : {},
    exchange: typeof raw.exchange === 'string' ? raw.exchange : null,
    redelivered: raw.redelivered === true,
  }
}

export const rabbitmqDriver: MqDriver = {
  async admin(
    connection: Record<string, unknown>,
    action: string,
    params: Record<string, unknown>,
    timeout: number,
  ): Promise<unknown> {
    const conn = connection as unknown as RabbitConnectionParams
    const api = new RabbitAPI(conn, timeout)
    const vhost = encodeVhost(conn.vhost)
    const start = Date.now()

    try {
      switch (action) {
        case 'clusterInfo':
          return await api.get('/api/overview')

        case 'listTopics': {
          // RabbitMQ 的 Topic 对应 Queue
          const queues = (await api.get(`/api/queues/${vhost}`)) as Record<string, unknown>[]
          return {
            topics: queues.map((q) => ({
              name: q.name,
              messages: q.messages ?? 0,
              consumers: q.consumers ?? 0,
              durable: q.durable ?? null,
            })),
            total: queues.length,
          }
        }

        case 'topicDetail': {
          const queue = requireStr(params, 'topic')
          return await api.get(`/api/queues/${vhost}/${encodeURIComponent(queue)}`)
        }

        case 'createTopic': {
          const queue = requireStr(params, 'topic')
          await api.put(`/api/queues/${vhost}/${encodeURIComponent(queue)}`, {
            durable: params.durable ?? true,
            auto_delete: params.autoDelete ?? false,
          })
          return { topic: queue, created: true }
        }

        case 'deleteTopic': {
          const queue = requireStr(params, 'topic')
          await api.del(`/api/queues/${vhost}/${encodeURIComponent(queue)}`)
          return { topic: queue, deleted: true }
        }

        case 'listConsumerGroups': {
          // RabbitMQ 没有消费组概念，返回 consumer 列表
          const consumers = (await api.get('/api/consumers')) as Record<string, unknown>[]
          return { groups: consumers, total: consumers.length }
        }

        case 'consumerProgress': {
          const queue = requireStr(params, 'group')
          const detail = (await api.get(`/api/queues/${vhost}/${encodeURIComponent(queue)}`)) as Record<
            string,
            unknown
          >
          return {
            group: queue,
            ready: detail.messages_ready ?? 0,
            unacked: detail.messages_unacknowledged ?? 0,
            total: detail.messages ?? 0,
            consumers: detail.consumers ?? 0,
          }
        }

        case 'resetOffset': {
          // RabbitMQ 无位点概念，等价操作是清空队列
          const queue = typeof params.topic === 'string' ? params.topic : requireStr(params, 'group')
          await api.del(`/api/queues/${vhost}/${encodeURIComponent(queue)}/contents`)
          return { topic: queue, purged: true, message: 'RabbitMQ 无位点概念，已清空队列内容' }
        }

        case 'listExchanges': {
          const exchanges = (await api.get(`/api/exchanges/${vhost}`)) as Record<string, unknown>[]
          return { exchanges, total: exchanges.length }
        }

        case 'listBindings': {
          const exchange = requireStr(params, 'exchange')
          const bindings = (await api.get(
            `/api/exchanges/${vhost}/${encodeURIComponent(exchange)}/bindings/source`,
          )) as Record<string, unknown>[]
          return { exchange, bindings, total: bindings.length }
        }

        case 'createExchange': {
          const exchange = requireStr(params, 'exchange')
          await api.put(`/api/exchanges/${vhost}/${encodeURIComponent(exchange)}`, {
            type: params.type ?? 'direct',
            durable: params.durable ?? true,
          })
          return { exchange, created: true }
        }

        case 'deleteExchange': {
          const exchange = requireStr(params, 'exchange')
          await api.del(`/api/exchanges/${vhost}/${encodeURIComponent(exchange)}`)
          return { exchange, deleted: true }
        }

        case 'createBinding': {
          const exchange = requireStr(params, 'exchange')
          const queue = requireStr(params, 'queue')
          await api.post(
            `/api/bindings/${vhost}/e/${encodeURIComponent(exchange)}/q/${encodeURIComponent(queue)}`,
            { routing_key: params.routingKey ?? '' },
          )
          return { exchange, queue, routingKey: params.routingKey ?? '', created: true }
        }

        default:
          throw new Error(`RabbitMQ 不支持的 admin action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      throw new MqError(err instanceof Error ? err.message : String(err), Date.now() - start)
    }
  },

  async message(
    connection: Record<string, unknown>,
    action: string,
    params: Record<string, unknown>,
    timeout: number,
  ): Promise<unknown> {
    const conn = connection as unknown as RabbitConnectionParams
    const api = new RabbitAPI(conn, timeout)
    const vhost = encodeVhost(conn.vhost)
    const start = Date.now()

    const unsupported = UNSUPPORTED_MESSAGE_ACTIONS[action]
    if (unsupported) throw new MqError(unsupported, 0)

    try {
      switch (action) {
        case 'send': {
          // 默认交换机为空串，此时 routingKey 即队列名
          const exchange = typeof params.exchange === 'string' ? params.exchange : ''
          const routingKey =
            typeof params.routingKey === 'string' && params.routingKey.length > 0
              ? params.routingKey
              : requireStr(params, 'topic')
          const value = requireStr(params, 'value')

          const result = (await api.post(
            `/api/exchanges/${vhost}/${encodeURIComponent(exchange)}/publish`,
            {
              routing_key: routingKey,
              payload: value,
              payload_encoding: 'string',
              properties: {
                headers: isRecord(params.headers) ? params.headers : {},
                timestamp: Math.floor(Date.now() / 1000),
              },
            },
          )) as { routed?: boolean }

          return { exchange, routingKey, routed: result?.routed ?? false }
        }

        case 'peek': {
          const queue = typeof params.queue === 'string' ? params.queue : requireStr(params, 'topic')
          const count = clampCount(params.count)
          // ack_requeue_true 保证预览不消费消息
          const raw = (await api.post(`/api/queues/${vhost}/${encodeURIComponent(queue)}/get`, {
            count,
            ackmode: 'ack_requeue_true',
            encoding: 'auto',
          })) as RabbitRawMessage[] | null

          const list = Array.isArray(raw) ? raw : []
          const messages = list.map((m) => toRabbitMessageView(m, queue))
          return { messages, totalFound: messages.length }
        }

        default:
          throw new Error(`RabbitMQ 不支持的 message action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      throw new MqError(err instanceof Error ? err.message : String(err), Date.now() - start)
    }
  },
}

/** RabbitMQ Management API 封装 */
class RabbitAPI {
  private baseUrl: string
  private auth: string
  private timeout: number

  constructor(conn: RabbitConnectionParams, timeout: number) {
    this.baseUrl = conn.url.endsWith('/') ? conn.url.slice(0, -1) : conn.url
    this.auth = `Basic ${Buffer.from(`${conn.username}:${conn.password}`).toString('base64')}`
    this.timeout = timeout
  }

  get(path: string): Promise<unknown> {
    return this.request('GET', path)
  }

  post(path: string, body: unknown): Promise<unknown> {
    return this.request('POST', path, body)
  }

  put(path: string, body: unknown): Promise<unknown> {
    return this.request('PUT', path, body)
  }

  del(path: string): Promise<unknown> {
    return this.request('DELETE', path)
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeout),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`RabbitMQ API 返回 HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
    }
    if (res.status === 204) return { success: true }
    const contentType = res.headers.get('content-type') || ''
    if (contentType.includes('application/json')) return res.json()
    return res.text()
  }
}

export function encodeVhost(vhost?: string): string {
  return encodeURIComponent(vhost || '/')
}

function requireStr(params: Record<string, unknown>, key: string): string {
  const value = params[key]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`params.${key} 必填`)
  return value
}

function clampCount(value: unknown, max = 100): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return 10
  return Math.min(Math.floor(n), max)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
