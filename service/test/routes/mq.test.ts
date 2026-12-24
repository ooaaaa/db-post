/**
 * MQ 路由单测
 * 校验类型判定、参数校验与错误码映射，不触达真实中间件
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mqRoutes } from '../../src/routes/mq.js'
import { isConnectionError, isTimeoutError } from '../../src/lib/error-class.js'
import { mountRoute, postJson } from '../helpers/app.js'

const app = mountRoute('/api/mq', mqRoutes)
const kafkaConn = { brokers: '127.0.0.1:9092' }
const rocketConn = { namesrvAddr: '127.0.0.1:9876' }
const rabbitConn = { url: 'http://127.0.0.1:15672', username: 'guest', password: 'guest' }

describe('mqType 判定', () => {
  it('未知 mqType 返回 UNSUPPORTED_TYPE', async () => {
    const res = await postJson(app, '/api/mq/pulsar/admin', { connection: {}, action: 'listTopics' })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'UNSUPPORTED_TYPE')
    assert.match(res.body.error?.message ?? '', /pulsar/)
  })

  it('message 端点同样校验 mqType', async () => {
    const res = await postJson(app, '/api/mq/nsq/message', { connection: {}, action: 'send', params: {} })
    assert.equal(res.body.error?.code, 'UNSUPPORTED_TYPE')
  })
})

describe('连接参数校验', () => {
  it('kafka 缺 brokers 返回字段级错误', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', { connection: {}, action: 'listTopics' })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'connection.brokers')
  })

  it('kafka brokers 缺端口被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', {
      connection: { brokers: '127.0.0.1' },
      action: 'listTopics',
    })
    assert.equal(res.body.error?.details?.[0].field, 'connection.brokers')
  })

  it('rocketmq 缺 namesrvAddr 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/rocketmq/admin', { connection: {}, action: 'listTopics' })
    assert.equal(res.body.error?.details?.[0].field, 'connection.namesrvAddr')
  })

  it('rabbitmq 缺 username 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/rabbitmq/admin', {
      connection: { url: 'http://h:15672', password: 'p' },
      action: 'listTopics',
    })
    assert.equal(res.body.error?.details?.[0].field, 'connection.username')
  })

  it('缺 connection 整体被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', { action: 'listTopics' })
    assert.equal(res.body.error?.details?.[0].field, 'connection')
  })
})

describe('action 白名单', () => {
  it('kafka 不支持 listExchanges', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', { connection: kafkaConn, action: 'listExchanges' })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'action')
  })

  it('rabbitmq 不支持 topicPartitions', async () => {
    const res = await postJson(app, '/api/mq/rabbitmq/admin', {
      connection: rabbitConn,
      action: 'topicPartitions',
      params: { topic: 't' },
    })
    assert.equal(res.body.error?.details?.[0].field, 'action')
  })

  it('rabbitmq message 不支持 queryByKey', async () => {
    const res = await postJson(app, '/api/mq/rabbitmq/message', {
      connection: rabbitConn,
      action: 'queryByKey',
      params: { topic: 'q', key: 'k' },
    })
    assert.equal(res.body.error?.details?.[0].field, 'action')
  })

  it('缺 action 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', { connection: kafkaConn })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
  })
})

describe('params 二次校验', () => {
  it('topicDetail 缺 topic 时定位到 params.topic', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', {
      connection: kafkaConn,
      action: 'topicDetail',
      params: {},
    })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'params.topic')
  })

  it('consumerProgress 缺 group 时定位到 params.group', async () => {
    const res = await postJson(app, '/api/mq/rocketmq/admin', {
      connection: rocketConn,
      action: 'consumerProgress',
      params: {},
    })
    assert.equal(res.body.error?.details?.[0].field, 'params.group')
  })

  it('resetOffset 缺 topic 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', {
      connection: kafkaConn,
      action: 'resetOffset',
      params: { group: 'g' },
    })
    assert.equal(res.body.error?.details?.[0].field, 'params.topic')
  })

  it('send 缺 value 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/message', {
      connection: kafkaConn,
      action: 'send',
      params: { topic: 't' },
    })
    assert.equal(res.body.error?.details?.[0].field, 'params.value')
  })

  it('queryByOffset 的 count 超限被拒绝', async () => {
    const res = await postJson(app, '/api/mq/rocketmq/message', {
      connection: rocketConn,
      action: 'queryByOffset',
      params: { topic: 't', offset: 0, count: 500 },
    })
    assert.equal(res.body.error?.details?.[0].field, 'params.count')
  })

  it('message 请求缺 params 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/message', { connection: kafkaConn, action: 'send' })
    assert.equal(res.body.error?.details?.[0].field, 'params')
  })
})

describe('timeout 校验', () => {
  it('超过 60000 被拒绝', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', {
      connection: kafkaConn,
      action: 'listTopics',
      timeout: 90000,
    })
    assert.equal(res.body.error?.details?.[0].field, 'timeout')
  })
})

describe('请求体格式', () => {
  it('非法 JSON 返回固定提示', async () => {
    const res = await postJson(app, '/api/mq/kafka/admin', '{oops')
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.message, '请求体必须是合法的 JSON')
  })
})

describe('isConnectionError', () => {
  const positives = ['ECONNREFUSED 127.0.0.1', 'ENOTFOUND host', '连接失败 a:1', '没有可用的 NameServer', 'fetch failed']
  for (const msg of positives) {
    it(`识别为连接错误: ${msg}`, () => assert.equal(isConnectionError(msg), true))
  }

  it('普通业务错误不误判', () => {
    assert.equal(isConnectionError('Topic 不存在'), false)
  })
})

describe('isTimeoutError', () => {
  const positives = ['RocketMQ 请求超时（5000ms）', 'ETIMEDOUT', 'operation timed out', 'Timeout exceeded']
  for (const msg of positives) {
    it(`识别为超时: ${msg}`, () => assert.equal(isTimeoutError(msg), true))
  }

  it('普通业务错误不误判', () => {
    assert.equal(isTimeoutError('队列不存在'), false)
  })
})
