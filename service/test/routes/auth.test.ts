/**
 * 鉴权校验接口单测
 * GET /api/auth/verify
 */

import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { createAuthMiddleware } from '../../src/middleware/auth.js'
import { authRoutes } from '../../src/routes/auth.js'

const TOKEN = 'verify-test-token'

let app: Hono

before(() => {
  // 静默拒绝日志，避免测试输出噪音
  console.warn = () => {}
  app = new Hono()
  app.use('/api/*', createAuthMiddleware(TOKEN))
  app.route('/api/auth', authRoutes)
})

function verify(auth?: string) {
  const headers: Record<string, string> = {}
  if (auth !== undefined) headers['Authorization'] = auth
  return app.request('/api/auth/verify', { method: 'GET', headers })
}

describe('GET /api/auth/verify', () => {
  it('有效 Token 返回 valid 且禁止缓存', async () => {
    const res = await verify(`Bearer ${TOKEN}`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await res.json(), { ok: true, data: { valid: true } })
  })

  it('无效 Token 返回 401', async () => {
    const res = await verify('Bearer wrong-token')
    assert.equal(res.status, 401)
    const body = (await res.json()) as { ok: boolean; error: { code: string } }
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'UNAUTHORIZED')
  })

  it('缺失 Token 返回 401', async () => {
    const res = await verify()
    assert.equal(res.status, 401)
  })

  it('空 Token 返回 401', async () => {
    const res = await verify('Bearer ')
    assert.equal(res.status, 401)
  })
})
