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

export const rabbitmqDriver: MqDriver = {
  async admin(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const conn = connection as unknown as RabbitConnectionParams
    const api = new RabbitAPI(conn, timeout)
    const start = Date.now()

    try {
      switch (action) {
        case 'clusterInfo':
          return api.get('/api/overview')

        case 'listTopics':
          // RabbitMQ 的 Topic 对应 Queue
          return { topics: await api.get(`/api/queues/${encodeVhost(conn.vhost)}`) }

        case 'topicDetail': {
          const queue = requireStr(params, 'topic')
          return api.get(`/api/queues/${encodeVhost(conn.vhost)}/${encodeURIComponent(queue)}`)
        }

        case 'createTopic': {
          const queue = requireStr(params, 'topic')
          return api.put(`/api/queues/${encodeVhost(conn.vhost)}/${encodeURIComponent(queue)}`, {
            durable: params.durable ?? true,
            auto_delete: params.autoDelete ?? false,
          })
        }

        case 'deleteTopic': {
          const queue = requireStr(params, 'topic')
          return api.del(`/api/queues/${encodeVhost(conn.vhost)}/${encodeURIComponent(queue)}`)
        }

        case 'listConsumerGroups':
          // RabbitMQ 没有消费组概念，返回 consumers
          return { groups: await api.get('/api/consumers') }

        case 'consumerProgress': {
          const queue = params.group as string || params.topic as string
          if (!queue) throw new Error('params.group 必填')
          const detail = await api.get(`/api/queues/${encodeVhost(conn.vhost)}/${encodeURIComponent(queue)}`)
          return {
            group: queue,
            ready: (detail as Record<string, unknown>).messages_ready,
            unacked: (detail as Record<string, unknown>).messages_unacknowledged,
            total: (detail as Record<string, unknown>).messages,
          }
        }

        case 'resetOffset': {
          // RabbitMQ 通过 purge 实现类似效果
          const queue = params.topic as string || requireStr(params, 'group')
          return api.del(`/api/queues/${encodeVhost(conn.vhost)}/${encodeURIComponent(queue)}/contents`)
        }

        // RabbitMQ 独有
        case 'listExchanges':
          return { exchanges: await api.get(`/api/exchanges/${encodeVhost(conn.vhost)}`) }

        case 'listBindings': {
          const exchange = requireStr(params, 'exchange')
          return { bindings: await api.get(`/api/exchanges/${encodeVhost(conn.vhost)}/${encodeURIComponent(exchange)}/bindings/source`) }
        }

        case 'createExchange': {
          const exchange = requireStr(params, 'exchange')
          return api.put(`/api/exchanges/${encodeVhost(conn.vhost)}/${encodeURIComponent(exchange)}`, {
            type: params.type || 'direct',
            durable: params.durable ?? true,
          })
        }

        case 'deleteExchange': {
          const exchange = requireStr(params, 'exchange')
          return api.del(`/api/exchanges/${encodeVhost(conn.vhost)}/${encodeURIComponent(exchange)}`)
        }

        case 'createBinding': {
          const exchange = requireStr(params, 'exchange')
          const queue = requireStr(params, 'queue')
          return api.post(`/api/bindings/${encodeVhost(conn.vhost)}/e/${encodeURIComponent(exchange)}/q/${encodeURIComponent(queue)}`, {
            routing_key: params.routingKey || '',
          })
        }

        default:
          throw new Error(`RabbitMQ 不支持的 admin action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      const duration = Date.now() - start
      throw new MqError(err instanceof Error ? err.message : String(err), duration)
    }
  },

  async message(connection: Record<string, unknown>, action: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const conn = connection as unknown as RabbitConnectionParams
    const api = new RabbitAPI(conn, timeout)
    const start = Date.now()

    try {
      switch (action) {
        case 'send': {
          const exchange = (params.exchange as string) || ''
          const routingKey = (params.routingKey as string) || requireStr(params, 'topic')
          return api.post(`/api/exchanges/${encodeVhost(conn.vhost)}/${encodeURIComponent(exchange)}/publish`, {
            routing_key: routingKey,
            payload: params.value || params.key || '',
            payload_encoding: 'string',
            properties: { headers: params.headers || {} },
          })
        }

        case 'peek': {
          const queue = (params.queue as string) || requireStr(params, 'topic')
          const count = Math.min(Number(params.count) || 10, 100)
          const messages = await api.post(`/api/queues/${encodeVhost(conn.vhost)}/${encodeURIComponent(queue)}/get`, {
            count,
            ackmode: 'ack_requeue_true',
            encoding: 'auto',
          })
          return {
            messages: ((messages as unknown[]) || []).map((m: unknown) => {
              const msg = m as Record<string, unknown>
              return {
                topic: queue,
                key: (msg.properties as Record<string, unknown>)?.headers ? JSON.stringify((msg.properties as Record<string, unknown>).headers) : null,
                value: msg.payload,
                timestamp: 0,
                headers: (msg.properties as Record<string, unknown>)?.headers || {},
              }
            }),
            totalFound: ((messages as unknown[]) || []).length,
          }
        }

        default:
          throw new Error(`RabbitMQ 不支持的 message action: ${action}`)
      }
    } catch (err) {
      if (err instanceof MqError) throw err
      const duration = Date.now() - start
      throw new MqError(err instanceof Error ? err.message : String(err), duration)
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

  async get(path: string): Promise<unknown> {
    return this.request('GET', path)
  }

  async post(path: string, body: unknown): Promise<unknown> {
    return this.request('POST', path, body)
  }

  async put(path: string, body: unknown): Promise<unknown> {
    return this.request('PUT', path, body)
  }

  async del(path: string): Promise<unknown> {
    return this.request('DELETE', path)
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: { 'Authorization': this.auth, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeout),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`RabbitMQ API 返回 HTTP ${res.status}: ${text.slice(0, 200)}`)
    }
    if (res.status === 204) return { success: true }
    const contentType = res.headers.get('content-type') || ''
    if (contentType.includes('application/json')) return res.json()
    return res.text()
  }
}

function encodeVhost(vhost?: string): string {
  return encodeURIComponent(vhost || '/')
}

function requireStr(params: Record<string, unknown>, key: string): string {
  const val = params[key]
  if (!val || typeof val !== 'string') throw new Error(`params.${key} 必填`)
  return val
}
