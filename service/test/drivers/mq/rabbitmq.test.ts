/**
 * RabbitMQ 驱动单测
 * 重点验证消息字段映射修正与不支持 action 的明确报错
 */

import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rabbitmqDriver, toRabbitMessageView, encodeVhost } from '../../../src/drivers/mq/rabbitmq.js'
import { MqError } from '../../../src/drivers/mq/types.js'
import { mockFetch, type FetchMock } from '../../helpers/mock-fetch.js'

const conn = { url: 'http://127.0.0.1:15672', username: 'guest', password: 'guest' }

let active: FetchMock | null = null

afterEach(() => {
  active?.restore()
  active = null
})

describe('encodeVhost', () => {
  it('默认 vhost 为 / 且被编码', () => {
    assert.equal(encodeVhost(undefined), '%2F')
    assert.equal(encodeVhost(''), '%2F')
  })

  it('自定义 vhost 被编码', () => {
    assert.equal(encodeVhost('/prod'), '%2Fprod')
    assert.equal(encodeVhost('app'), 'app')
  })
})

describe('toRabbitMessageView 字段映射', () => {
  it('key 映射自 routing_key 而非 headers', () => {
    const view = toRabbitMessageView(
      { payload: 'body', routing_key: 'order.created', properties: { headers: { a: '1' } } },
      'q1',
    )
    assert.equal(view.key, 'order.created', 'key 必须是 routing_key')
    assert.deepEqual(view.headers, { a: '1' })
  })

  it('timestamp 由秒转毫秒', () => {
    const view = toRabbitMessageView({ payload: 'x', properties: { timestamp: 1725753600 } }, 'q')
    assert.equal(view.timestamp, 1725753600000)
  })

  it('无 timestamp 时归零', () => {
    assert.equal(toRabbitMessageView({ payload: 'x' }, 'q').timestamp, 0)
  })

  it('timestamp 为 0 时归零', () => {
    assert.equal(toRabbitMessageView({ payload: 'x', properties: { timestamp: 0 } }, 'q').timestamp, 0)
  })

  it('topic 取队列名', () => {
    assert.equal(toRabbitMessageView({ payload: 'x' }, 'my-queue').topic, 'my-queue')
  })

  it('无 routing_key 时 key 为 null', () => {
    assert.equal(toRabbitMessageView({ payload: 'x' }, 'q').key, null)
  })

  it('headers 缺失时为空对象', () => {
    assert.deepEqual(toRabbitMessageView({ payload: 'x' }, 'q').headers, {})
  })

  it('properties 为 null 时不抛错', () => {
    const view = toRabbitMessageView({ payload: 'x', properties: null }, 'q')
    assert.deepEqual(view.headers, {})
    assert.equal(view.timestamp, 0)
  })

  it('payload 缺失时 value 为 null', () => {
    assert.equal(toRabbitMessageView({}, 'q').value, null)
  })

  it('exchange 与 redelivered 被保留', () => {
    const view = toRabbitMessageView({ payload: 'x', exchange: 'ex', redelivered: true }, 'q')
    assert.equal(view.exchange, 'ex')
    assert.equal(view.redelivered, true)
  })
})

describe('不支持的 message action', () => {
  const cases = ['queryByOffset', 'queryByTime', 'queryById', 'queryByKey']

  for (const action of cases) {
    it(`${action} 明确报错并说明原因`, async () => {
      active = mockFetch([])
      await assert.rejects(
        () => rabbitmqDriver.message(conn, action, { topic: 'q' }, 5000),
        (err: unknown) => err instanceof MqError && /RabbitMQ/.test(err.message),
      )
      assert.equal(active.calls.length, 0, '不应发起请求')
    })
  }
})

describe('message: send', () => {
  it('默认交换机时 routingKey 取 topic', async () => {
    active = mockFetch([{ match: '/publish', response: { json: { routed: true } } }])
    const result = (await rabbitmqDriver.message(
      conn,
      'send',
      { topic: 'my-queue', value: 'hello' },
      5000,
    )) as { exchange: string; routingKey: string; routed: boolean }

    assert.equal(result.exchange, '')
    assert.equal(result.routingKey, 'my-queue')
    assert.equal(result.routed, true)

    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(body.payload, 'hello')
    assert.equal(body.routing_key, 'my-queue')
    assert.equal(body.payload_encoding, 'string')
  })

  it('显式 exchange 与 routingKey 被使用', async () => {
    active = mockFetch([{ match: '/publish', response: { json: { routed: true } } }])
    const result = (await rabbitmqDriver.message(
      conn,
      'send',
      { topic: 'q', value: 'v', exchange: 'my-ex', routingKey: 'order.created' },
      5000,
    )) as { exchange: string; routingKey: string }

    assert.equal(result.exchange, 'my-ex')
    assert.equal(result.routingKey, 'order.created')
  })

  it('缺 value 时报错且不回退到 key', async () => {
    active = mockFetch([])
    await assert.rejects(
      () => rabbitmqDriver.message(conn, 'send', { topic: 'q', key: 'k' }, 5000),
      (err: unknown) => err instanceof MqError && /params\.value 必填/.test(err.message),
    )
    assert.equal(active.calls.length, 0)
  })

  it('发送时写入 timestamp 属性', async () => {
    active = mockFetch([{ match: '/publish', response: { json: { routed: true } } }])
    await rabbitmqDriver.message(conn, 'send', { topic: 'q', value: 'v' }, 5000)
    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(typeof body.properties.timestamp, 'number')
  })

  it('routed 为 false 时如实返回', async () => {
    active = mockFetch([{ match: '/publish', response: { json: { routed: false } } }])
    const result = (await rabbitmqDriver.message(conn, 'send', { topic: 'q', value: 'v' }, 5000)) as {
      routed: boolean
    }
    assert.equal(result.routed, false)
  })
})

describe('message: peek', () => {
  it('使用 ack_requeue_true 避免消费消息', async () => {
    active = mockFetch([{ match: '/get', response: { json: [] } }])
    await rabbitmqDriver.message(conn, 'peek', { topic: 'q' }, 5000)
    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(body.ackmode, 'ack_requeue_true')
    assert.equal(body.count, 10, '默认预览 10 条')
  })

  it('count 上限为 100', async () => {
    active = mockFetch([{ match: '/get', response: { json: [] } }])
    await rabbitmqDriver.message(conn, 'peek', { topic: 'q', count: 500 }, 5000)
    assert.equal(JSON.parse(active.calls[0].body ?? '{}').count, 100)
  })

  it('消息按统一结构返回', async () => {
    active = mockFetch([
      {
        match: '/get',
        response: {
          json: [
            {
              payload: '{"id":1}',
              routing_key: 'order.created',
              exchange: 'ex',
              properties: { headers: { trace: 'abc' }, timestamp: 1725753600 },
            },
          ],
        },
      },
    ])

    const result = (await rabbitmqDriver.message(conn, 'peek', { topic: 'my-q' }, 5000)) as {
      messages: { topic: string; key: string; value: string; timestamp: number }[]
      totalFound: number
    }

    assert.equal(result.totalFound, 1)
    assert.equal(result.messages[0].topic, 'my-q')
    assert.equal(result.messages[0].key, 'order.created')
    assert.equal(result.messages[0].value, '{"id":1}')
    assert.equal(result.messages[0].timestamp, 1725753600000)
  })

  it('queue 参数优先于 topic', async () => {
    active = mockFetch([{ match: '/get', response: { json: [] } }])
    await rabbitmqDriver.message(conn, 'peek', { topic: 'a', queue: 'b' }, 5000)
    assert.match(active.calls[0].url, /\/b\/get$/)
  })

  it('响应为 null 时返回空列表', async () => {
    active = mockFetch([{ match: '/get', response: { json: null } }])
    const result = (await rabbitmqDriver.message(conn, 'peek', { topic: 'q' }, 5000)) as {
      totalFound: number
    }
    assert.equal(result.totalFound, 0)
  })
})

describe('admin action', () => {
  it('listTopics 返回队列摘要', async () => {
    active = mockFetch([
      { match: '/api/queues/', response: { json: [{ name: 'q1', messages: 5, consumers: 1, durable: true }] } },
    ])
    const result = (await rabbitmqDriver.admin(conn, 'listTopics', {}, 5000)) as {
      topics: { name: string; messages: number }[]
      total: number
    }
    assert.equal(result.total, 1)
    assert.equal(result.topics[0].name, 'q1')
    assert.equal(result.topics[0].messages, 5)
  })

  it('consumerProgress 返回 ready 与 unacked', async () => {
    active = mockFetch([
      {
        match: '/api/queues/%2F/q1',
        response: { json: { messages_ready: 3, messages_unacknowledged: 2, messages: 5, consumers: 1 } },
      },
    ])
    const result = (await rabbitmqDriver.admin(conn, 'consumerProgress', { group: 'q1' }, 5000)) as {
      ready: number
      unacked: number
      total: number
    }
    assert.equal(result.ready, 3)
    assert.equal(result.unacked, 2)
    assert.equal(result.total, 5)
  })

  it('resetOffset 走 purge 并说明语义', async () => {
    active = mockFetch([{ match: '/contents', method: 'DELETE', response: { status: 204 } }])
    const result = (await rabbitmqDriver.admin(conn, 'resetOffset', { group: 'q1' }, 5000)) as {
      purged: boolean
      message: string
    }
    assert.equal(result.purged, true)
    assert.match(result.message, /无位点概念/)
  })

  it('createTopic 用 PUT 创建队列', async () => {
    active = mockFetch([{ match: '/api/queues/', method: 'PUT', response: { status: 201, json: {} } }])
    const result = (await rabbitmqDriver.admin(conn, 'createTopic', { topic: 'q-new' }, 5000)) as {
      created: boolean
    }
    assert.equal(result.created, true)
    const body = JSON.parse(active.calls[0].body ?? '{}')
    assert.equal(body.durable, true)
  })

  it('createBinding 提交 routing_key', async () => {
    active = mockFetch([{ match: '/api/bindings/', method: 'POST', response: { status: 201, json: {} } }])
    await rabbitmqDriver.admin(
      conn,
      'createBinding',
      { exchange: 'ex', queue: 'q', routingKey: 'order.*' },
      5000,
    )
    assert.equal(JSON.parse(active.calls[0].body ?? '{}').routing_key, 'order.*')
  })

  it('未知 admin action 报错', async () => {
    active = mockFetch([])
    await assert.rejects(
      () => rabbitmqDriver.admin(conn, 'unknownOp', {}, 5000),
      (err: unknown) => err instanceof MqError && /不支持的 admin action/.test(err.message),
    )
  })

  it('HTTP 错误被包装为 MqError', async () => {
    active = mockFetch([{ match: '/api/overview', response: { status: 401, text: 'unauthorized' } }])
    await assert.rejects(
      () => rabbitmqDriver.admin(conn, 'clusterInfo', {}, 5000),
      (err: unknown) => err instanceof MqError && /HTTP 401/.test(err.message),
    )
  })

  it('请求携带 Basic 认证头', async () => {
    active = mockFetch([{ match: '/api/overview', response: { json: {} } }])
    await rabbitmqDriver.admin(conn, 'clusterInfo', {}, 5000)
    assert.equal(
      active.calls[0].headers['authorization'],
      `Basic ${Buffer.from('guest:guest').toString('base64')}`,
    )
  })
})
