/**
 * 鉴权中间件单测
 * 中间件在模块加载时读取 DBX_TOKEN，因此必须先设置环境变量再动态导入
 */

import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'

const TOKEN = 'unit-test-token'

let app: Hono

before(async () => {
  process.env.DBX_TOKEN = TOKEN
  const { authMiddleware } = await import('../../src/middleware/auth.js')

  app = new Hono()
  app.use('/api/*', authMiddleware)
  app.get('/api/health', (c) => c.json({ ok: true }))
  app.post('/api/sql/sqlite', (c) => c.json({ ok: true, data: 'reached' }))
})

/** 用指定 Authorization 头发请求 */
function request(path: string, auth?: string, method = 'POST') {
  const headers: Record<string, string> = {}
  if (auth !== undefined) headers['Authorization'] = auth
  return app.request(path, { method, headers })
}

describe('白名单', () => {
  it('GET /api/health 无需 Token', async () => {
    const res = await request('/api/health', undefined, 'GET')
    assert.equal(res.status, 200)
  })
})

describe('Token 校验', () => {
  it('正确 Token 放行', async () => {
    const res = await request('/api/sql/sqlite', `Bearer ${TOKEN}`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true, data: 'reached' })
  })

  it('缺 Authorization 头返回 401', async () => {
    const res = await request('/api/sql/sqlite')
    assert.equal(res.status, 401)
    const body = (await res.json()) as { ok: boolean; error: { code: string } }
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'UNAUTHORIZED')
  })

  it('错误 Token 返回 401', async () => {
    const res = await request('/api/sql/sqlite', 'Bearer wrong-token')
    assert.equal(res.status, 401)
  })

  it('缺 Bearer 前缀返回 401', async () => {
    const res = await request('/api/sql/sqlite', TOKEN)
    assert.equal(res.status, 401)
  })

  it('Basic 认证方式返回 401', async () => {
    const res = await request('/api/sql/sqlite', `Basic ${TOKEN}`)
    assert.equal(res.status, 401)
  })

  it('Token 为空返回 401', async () => {
    const res = await request('/api/sql/sqlite', 'Bearer ')
    assert.equal(res.status, 401)
  })

  it('Token 长度不同也返回 401', async () => {
    const res = await request('/api/sql/sqlite', `Bearer ${TOKEN}extra`)
    assert.equal(res.status, 401)
  })

  it('Token 前缀匹配但不完整返回 401', async () => {
    const res = await request('/api/sql/sqlite', `Bearer ${TOKEN.slice(0, -1)}`)
    assert.equal(res.status, 401)
  })

  it('大小写不一致返回 401', async () => {
    const res = await request('/api/sql/sqlite', `Bearer ${TOKEN.toUpperCase()}`)
    assert.equal(res.status, 401)
  })
})
