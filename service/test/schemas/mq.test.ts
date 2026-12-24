/**
 * 消息队列请求 schema 单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  mqTypeSchema,
  mqAdminRequestSchema,
  mqMessageRequestSchema,
  adminParamsSchema,
  messageParamsSchema,
} from '../../src/schemas/mq.js'

const kafkaConn = { brokers: '127.0.0.1:9092' }
const rabbitConn = { url: 'http://127.0.0.1:15672', username: 'guest', password: 'guest' }
const rocketConn = { namesrvAddr: '127.0.0.1:9876' }

function firstField(result: { success: boolean; error?: { issues: { path: unknown[] }[] } }): string {
  return (result.error?.issues[0].path ?? []).join('.')
}

describe('mqTypeSchema', () => {
  for (const t of ['kafka', 'rabbitmq', 'rocketmq']) {
    it(`接受 ${t}`, () => assert.equal(mqTypeSchema.safeParse(t).success, true))
  }
  it('拒绝未知类型', () => assert.equal(mqTypeSchema.safeParse('pulsar').success, false))
})

describe('kafka 连接参数', () => {
  const schema = mqAdminRequestSchema('kafka')

  it('单个 broker 通过', () => {
    assert.equal(schema.safeParse({ connection: kafkaConn, action: 'listTopics' }).success, true)
  })

  it('多个 broker 用逗号分隔通过', () => {
    assert.equal(
      schema.safeParse({ connection: { brokers: '127.0.0.1:9092,127.0.0.1:9093' }, action: 'listTopics' })
        .success,
      true,
    )
  })

  it('缺端口失败', () => {
    const r = schema.safeParse({ connection: { brokers: '127.0.0.1' }, action: 'listTopics' })
    assert.equal(r.success, false)
    assert.equal(firstField(r), 'connection.brokers')
  })

  it('sasl 机制受枚举约束', () => {
    assert.equal(
      schema.safeParse({
        connection: { ...kafkaConn, sasl: { mechanism: 'scram-sha-512', username: 'u', password: 'p' } },
        action: 'listTopics',
      }).success,
      true,
    )
    assert.equal(
      schema.safeParse({
        connection: { ...kafkaConn, sasl: { mechanism: 'gssapi', username: 'u', password: 'p' } },
        action: 'listTopics',
      }).success,
      false,
    )
  })
})

describe('rocketmq 连接参数', () => {
  const schema = mqAdminRequestSchema('rocketmq')

  it('多个 NameServer 用分号分隔通过', () => {
    assert.equal(
      schema.safeParse({ connection: { namesrvAddr: 'a:9876;b:9876' }, action: 'listTopics' }).success,
      true,
    )
  })

  it('用逗号分隔失败', () => {
    assert.equal(
      schema.safeParse({ connection: { namesrvAddr: 'a:9876,b:9876' }, action: 'listTopics' }).success,
      false,
    )
  })

  it('accessKey 允许为 null', () => {
    assert.equal(
      schema.safeParse({ connection: { ...rocketConn, accessKey: null }, action: 'listTopics' }).success,
      true,
    )
  })

  it('accessKey 与 secretKey 同时提供时通过', () => {
    assert.equal(
      schema.safeParse({
        connection: { ...rocketConn, accessKey: 'ak', secretKey: 'sk' },
        action: 'listTopics',
      }).success,
      true,
    )
  })

  it('只提供 accessKey 时失败', () => {
    const r = schema.safeParse({
      connection: { ...rocketConn, accessKey: 'ak' },
      action: 'listTopics',
    })
    assert.equal(r.success, false)
    assert.equal(r.error?.issues[0].path.join('.'), 'connection.accessKey')
  })

  it('只提供 secretKey 时失败', () => {
    assert.equal(
      schema.safeParse({
        connection: { ...rocketConn, secretKey: 'sk' },
        action: 'listTopics',
      }).success,
      false,
    )
  })
})

describe('admin action 白名单按 mqType 区分', () => {
  it('kafka 支持 topicPartitions，rabbitmq 不支持', () => {
    assert.equal(
      mqAdminRequestSchema('kafka').safeParse({ connection: kafkaConn, action: 'topicPartitions', params: { topic: 't' } })
        .success,
      true,
    )
    assert.equal(
      mqAdminRequestSchema('rabbitmq').safeParse({ connection: rabbitConn, action: 'topicPartitions' }).success,
      false,
    )
  })

  it('rabbitmq 支持 listExchanges，kafka 不支持', () => {
    assert.equal(
      mqAdminRequestSchema('rabbitmq').safeParse({ connection: rabbitConn, action: 'listExchanges' }).success,
      true,
    )
    assert.equal(
      mqAdminRequestSchema('kafka').safeParse({ connection: kafkaConn, action: 'listExchanges' }).success,
      false,
    )
  })

  it('rocketmq 支持 topicRoute', () => {
    assert.equal(
      mqAdminRequestSchema('rocketmq').safeParse({
        connection: rocketConn,
        action: 'topicRoute',
        params: { topic: 't' },
      }).success,
      true,
    )
  })

  it('三种 MQ 均支持通用 action', () => {
    for (const [type, conn] of [
      ['kafka', kafkaConn],
      ['rabbitmq', rabbitConn],
      ['rocketmq', rocketConn],
    ] as const) {
      assert.equal(
        mqAdminRequestSchema(type).safeParse({ connection: conn, action: 'clusterInfo' }).success,
        true,
        `${type} 应支持 clusterInfo`,
      )
    }
  })
})

describe('message action 白名单按 mqType 区分', () => {
  it('rabbitmq 只支持 send 与 peek', () => {
    const schema = mqMessageRequestSchema('rabbitmq')
    assert.equal(schema.safeParse({ connection: rabbitConn, action: 'peek', params: { topic: 'q' } }).success, true)
    assert.equal(
      schema.safeParse({ connection: rabbitConn, action: 'queryByKey', params: { topic: 'q', key: 'k' } }).success,
      false,
    )
  })

  it('rocketmq 支持 queryById 与 queryByKey', () => {
    const schema = mqMessageRequestSchema('rocketmq')
    assert.equal(
      schema.safeParse({ connection: rocketConn, action: 'queryById', params: { msgId: 'abc' } }).success,
      true,
    )
    assert.equal(
      schema.safeParse({ connection: rocketConn, action: 'queryByKey', params: { topic: 't', key: 'k' } }).success,
      true,
    )
  })

  it('kafka 不支持 queryById', () => {
    assert.equal(
      mqMessageRequestSchema('kafka').safeParse({ connection: kafkaConn, action: 'queryById', params: { msgId: 'a' } })
        .success,
      false,
    )
  })

  it('kafka 支持 queryByTime', () => {
    assert.equal(
      mqMessageRequestSchema('kafka').safeParse({
        connection: kafkaConn,
        action: 'queryByTime',
        params: { topic: 't', begin: 1 },
      }).success,
      true,
    )
  })

  it('message 请求缺 params 失败', () => {
    assert.equal(mqMessageRequestSchema('kafka').safeParse({ connection: kafkaConn, action: 'send' }).success, false)
  })
})

describe('adminParamsSchema', () => {
  it('topicDetail 需要 topic', () => {
    assert.equal(adminParamsSchema('topicDetail').safeParse({ topic: 't' }).success, true)
    assert.equal(adminParamsSchema('topicDetail').safeParse({}).success, false)
  })

  it('consumerProgress 需要 group', () => {
    assert.equal(adminParamsSchema('consumerProgress').safeParse({ group: 'g' }).success, true)
    assert.equal(adminParamsSchema('consumerProgress').safeParse({ topic: 't' }).success, false)
  })

  it('resetOffset 需要 group 与 topic', () => {
    assert.equal(adminParamsSchema('resetOffset').safeParse({ group: 'g', topic: 't' }).success, true)
    assert.equal(adminParamsSchema('resetOffset').safeParse({ group: 'g' }).success, false)
  })

  it('resetOffset 的 position 受枚举约束', () => {
    assert.equal(
      adminParamsSchema('resetOffset').safeParse({ group: 'g', topic: 't', position: 'earliest' }).success,
      true,
    )
    assert.equal(
      adminParamsSchema('resetOffset').safeParse({ group: 'g', topic: 't', position: 'begin' }).success,
      false,
    )
  })

  it('createTopic 的 numPartitions 必须为正整数', () => {
    assert.equal(adminParamsSchema('createTopic').safeParse({ topic: 't', numPartitions: 4 }).success, true)
    assert.equal(adminParamsSchema('createTopic').safeParse({ topic: 't', numPartitions: 0 }).success, false)
  })

  it('createBinding 需要 exchange 与 queue', () => {
    assert.equal(adminParamsSchema('createBinding').safeParse({ exchange: 'e', queue: 'q' }).success, true)
    assert.equal(adminParamsSchema('createBinding').safeParse({ exchange: 'e' }).success, false)
  })

  it('无参数类 action 接受空对象', () => {
    assert.equal(adminParamsSchema('clusterInfo').safeParse({}).success, true)
    assert.equal(adminParamsSchema('listTopics').safeParse({}).success, true)
  })
})

describe('messageParamsSchema', () => {
  it('send 需要 topic 与 value', () => {
    assert.equal(messageParamsSchema('send').safeParse({ topic: 't', value: 'v' }).success, true)
    assert.equal(messageParamsSchema('send').safeParse({ topic: 't' }).success, false)
  })

  it('send 的 value 为空串失败', () => {
    assert.equal(messageParamsSchema('send').safeParse({ topic: 't', value: '' }).success, false)
  })

  it('queryByOffset 需要 offset', () => {
    assert.equal(messageParamsSchema('queryByOffset').safeParse({ topic: 't', offset: 0 }).success, true)
    assert.equal(messageParamsSchema('queryByOffset').safeParse({ topic: 't' }).success, false)
  })

  it('queryByOffset 的 count 上限 100', () => {
    assert.equal(messageParamsSchema('queryByOffset').safeParse({ topic: 't', offset: 0, count: 100 }).success, true)
    assert.equal(messageParamsSchema('queryByOffset').safeParse({ topic: 't', offset: 0, count: 101 }).success, false)
  })

  it('queryByTime 需要 begin', () => {
    assert.equal(messageParamsSchema('queryByTime').safeParse({ topic: 't', begin: 1000 }).success, true)
    assert.equal(messageParamsSchema('queryByTime').safeParse({ topic: 't' }).success, false)
  })

  it('queryById 需要 msgId', () => {
    assert.equal(messageParamsSchema('queryById').safeParse({ msgId: 'abc' }).success, true)
    assert.equal(messageParamsSchema('queryById').safeParse({}).success, false)
  })

  it('peek 只需 topic', () => {
    assert.equal(messageParamsSchema('peek').safeParse({ topic: 't' }).success, true)
    assert.equal(messageParamsSchema('peek').safeParse({}).success, false)
  })

  it('负 offset 失败', () => {
    assert.equal(messageParamsSchema('queryByOffset').safeParse({ topic: 't', offset: -1 }).success, false)
  })
})

describe('timeout 约束', () => {
  it('MQ timeout 上限为 60000', () => {
    const schema = mqAdminRequestSchema('kafka')
    assert.equal(schema.safeParse({ connection: kafkaConn, action: 'listTopics', timeout: 60000 }).success, true)
    assert.equal(schema.safeParse({ connection: kafkaConn, action: 'listTopics', timeout: 60001 }).success, false)
  })

  it('MQ timeout 下限为 1000', () => {
    const schema = mqAdminRequestSchema('kafka')
    assert.equal(schema.safeParse({ connection: kafkaConn, action: 'listTopics', timeout: 999 }).success, false)
  })
})
