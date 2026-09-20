/**
 * Redis 路由单测
 * 不连真实 Redis，只验证类型推断与参数校验
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { redisRoutes, getRedisType } from '../../src/routes/redis.js'
import { mountRoute, postJson } from '../helpers/app.js'

const app = mountRoute('/api/redis', redisRoutes)

describe('getRedisType', () => {
  it('null 与 undefined 为 null 类型', () => {
    assert.equal(getRedisType(null), 'null')
    assert.equal(getRedisType(undefined), 'null')
  })

  it('数字为 integer', () => {
    assert.equal(getRedisType(1), 'integer')
    assert.equal(getRedisType(0), 'integer')
    assert.equal(getRedisType(-1), 'integer')
  })

  it('数组为 array', () => {
    assert.equal(getRedisType([]), 'array')
    assert.equal(getRedisType(['a', 'b']), 'array')
  })

  it('状态回复识别为 status', () => {
    assert.equal(getRedisType('OK'), 'status')
    assert.equal(getRedisType('PONG'), 'status')
    assert.equal(getRedisType('QUEUED'), 'status')
  })

  it('普通字符串为 string', () => {
    assert.equal(getRedisType('hello'), 'string')
    assert.equal(getRedisType(''), 'string')
  })

  it('小写 ok 不误判为状态回复', () => {
    assert.equal(getRedisType('ok'), 'string')
  })

  it('对象回退为 string', () => {
    assert.equal(getRedisType({ a: 1 }), 'string')
  })
})

describe('参数校验', () => {
  it('缺 command 返回字段级错误', async () => {
    const res = await postJson(app, '/api/redis/command', { connection: { host: '127.0.0.1' } })
    assert.equal(res.status, 400)
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
    assert.equal(res.body.error?.details?.[0].field, 'command')
  })

  it('缺 connection 返回字段级错误', async () => {
    const res = await postJson(app, '/api/redis/command', { command: 'PING' })
    assert.equal(res.body.error?.details?.[0].field, 'connection')
  })

  it('缺 host 返回字段级错误', async () => {
    const res = await postJson(app, '/api/redis/command', { connection: { port: 6379 }, command: 'PING' })
    assert.equal(res.body.error?.details?.[0].field, 'connection.host')
  })

  it('db 越界被拒绝', async () => {
    const res = await postJson(app, '/api/redis/command', {
      connection: { host: 'h', db: 99 },
      command: 'PING',
    })
    assert.equal(res.body.error?.details?.[0].field, 'connection.db')
  })

  it('args 含对象被拒绝', async () => {
    const res = await postJson(app, '/api/redis/command', {
      connection: { host: 'h' },
      command: 'SET',
      args: [{ k: 'v' }],
    })
    assert.equal(res.body.error?.code, 'VALIDATION_ERROR')
  })

  it('timeout 超限被拒绝', async () => {
    const res = await postJson(app, '/api/redis/command', {
      connection: { host: 'h' },
      command: 'PING',
      timeout: 60000,
    })
    assert.equal(res.body.error?.details?.[0].field, 'timeout')
  })

  it('非法 JSON 返回固定提示', async () => {
    const res = await postJson(app, '/api/redis/command', '{oops')
    assert.equal(res.body.error?.message, '请求体必须是合法的 JSON')
  })
})

describe('连接失败处理', () => {
  it('连不上时返回 CONNECTION_ERROR', async () => {
    const res = await postJson(app, '/api/redis/command', {
      // 使用一个几乎不可能有服务监听的端口
      connection: { host: '127.0.0.1', port: 6390 },
      command: 'PING',
      timeout: 1000,
    })
    assert.equal(res.body.ok, false)
    assert.equal(res.body.error?.code, 'CONNECTION_ERROR')
  })
})
