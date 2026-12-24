/**
 * 鉴权中间件单测
 * 使用工厂构造中间件，不依赖模块加载时的环境变量
 */

import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { createAuthMiddleware } from '../../src/middleware/auth.js'
import { AuthFailureLimiter } from '../../src/lib/auth-rate-limit.js'

const TOKEN = 'unit-test-token'
/** 常规用例不受限流影响 */
const permissiveLimiter = () => new AuthFailureLimiter({ maxFailures: 1000 })

function buildApp(
  options: Parameters<typeof createAuthMiddleware>[1] = {},
): Hono {
  const target = new Hono()
  target.use('/api/*', createAuthMiddleware(TOKEN, { rateLimiter: permissiveLimiter(), ...options }))
  target.get('/api/health', (c) => c.json({ ok: true }))
  target.post('/api/sql/sqlite', (c) => c.json({ ok: true, data: 'reached' }))
  return target
}

let app: Hono
/** 信任反代转发头的实例，用于验证 IP 解析 */
let trustedApp: Hono

before(() => {
  // 默认静默拒绝日志，日志断言用例内部会临时接管 console.warn
  console.warn = () => {}

  app = buildApp()
  trustedApp = buildApp({ trustProxy: true })
})

/** 用指定 Authorization 头发请求 */
function request(
  path: string,
  auth?: string,
  method = 'POST',
  headers: Record<string, string> = {},
  target: Hono = app,
) {
  const allHeaders: Record<string, string> = { ...headers }
  if (auth !== undefined) allHeaders['Authorization'] = auth
  return target.request(path, { method, headers: allHeaders })
}

describe('白名单', () => {
  it('GET /api/health 无需 Token', async () => {
    const res = await request('/api/health', undefined, 'GET')
    assert.equal(res.status, 200)
  })

  it('白名单只匹配指定方法', async () => {
    const res = await request('/api/health', undefined, 'POST')
    assert.equal(res.status, 401)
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
    assert.equal(res.headers.get('www-authenticate'), 'Bearer realm="db-post"')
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

describe('拒绝日志', () => {
  /** 捕获执行期间的 console.warn */
  async function captureWarn(fn: () => Promise<unknown> | unknown): Promise<string[]> {
    const warnings: string[] = []
    const original = console.warn
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '))
    }
    try {
      await fn()
    } finally {
      console.warn = original
    }
    return warnings
  }

  it('信任反代时记录 x-forwarded-for 首个 IP', async () => {
    const warnings = await captureWarn(() =>
      request('/api/sql/sqlite', 'Bearer wrong-token', 'POST', {
        'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      }, trustedApp),
    )
    assert.deepEqual(warnings, [
      '[AUTH] DENIED 203.0.113.7 POST /api/sql/sqlite reason=invalid_token',
    ])
    assert.ok(warnings.every((line) => !line.includes('wrong-token')))
  })

  it('信任反代时优先使用 cf-connecting-ip', async () => {
    const warnings = await captureWarn(() =>
      request('/api/sql/sqlite', undefined, 'POST', {
        'cf-connecting-ip': '198.51.100.9',
        'x-forwarded-for': '203.0.113.7',
      }, trustedApp),
    )
    assert.deepEqual(warnings, [
      '[AUTH] DENIED 198.51.100.9 POST /api/sql/sqlite reason=missing_header',
    ])
  })

  it('默认不信任转发头，避免伪造 IP 污染日志', async () => {
    const warnings = await captureWarn(() =>
      request('/api/sql/sqlite', undefined, 'POST', {
        'cf-connecting-ip': '198.51.100.9',
        'x-forwarded-for': '203.0.113.7',
      }),
    )
    assert.deepEqual(warnings, [
      '[AUTH] DENIED - POST /api/sql/sqlite reason=missing_header',
    ])
  })

  it('隧道模式下非回环对端也不信任转发头', async () => {
    const loopbackApp = buildApp({ trustProxyLoopback: true })
    const warnings = await captureWarn(() =>
      request('/api/sql/sqlite', undefined, 'POST', {
        'cf-connecting-ip': '198.51.100.9',
      }, loopbackApp),
    )
    assert.deepEqual(warnings, [
      '[AUTH] DENIED - POST /api/sql/sqlite reason=missing_header',
    ])
  })

  it('转发头不是合法 IP 时回退 socket 地址', async () => {
    const warnings = await captureWarn(() =>
      request('/api/sql/sqlite', undefined, 'POST', {
        'x-forwarded-for': 'not-an-ip',
      }, trustedApp),
    )
    assert.deepEqual(warnings, [
      '[AUTH] DENIED - POST /api/sql/sqlite reason=missing_header',
    ])
  })

  it('认证成功不输出拒绝日志', async () => {
    const warnings = await captureWarn(() => request('/api/sql/sqlite', `Bearer ${TOKEN}`))
    assert.deepEqual(warnings, [])
  })
})

describe('失败限流', () => {
  it('5 次失败后返回 429 并带 Retry-After', async () => {
    const limitedApp = buildApp({
      rateLimiter: new AuthFailureLimiter({ maxFailures: 5, windowMs: 60 * 60 * 1000 }),
    })

    for (let i = 0; i < 5; i++) {
      const res = await request('/api/sql/sqlite', 'Bearer wrong-token', 'POST', {}, limitedApp)
      assert.equal(res.status, 401)
    }

    const blocked = await request('/api/sql/sqlite', 'Bearer wrong-token', 'POST', {}, limitedApp)
    assert.equal(blocked.status, 429)
    const body = (await blocked.json()) as { ok: boolean; error: { code: string } }
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'RATE_LIMITED')
    const retryAfter = Number(blocked.headers.get('retry-after'))
    assert.ok(retryAfter > 0 && retryAfter <= 3600)
  })

  it('限流期间正确 Token 也拒绝', async () => {
    const limitedApp = buildApp({
      rateLimiter: new AuthFailureLimiter({ maxFailures: 1, windowMs: 60 * 60 * 1000 }),
    })

    assert.equal((await request('/api/sql/sqlite', 'Bearer wrong-token', 'POST', {}, limitedApp)).status, 401)
    assert.equal((await request('/api/sql/sqlite', `Bearer ${TOKEN}`, 'POST', {}, limitedApp)).status, 429)
  })

  it('认证成功清零失败计数', async () => {
    const limitedApp = buildApp({
      rateLimiter: new AuthFailureLimiter({ maxFailures: 2, windowMs: 60 * 60 * 1000 }),
    })

    const statuses = []
    for (const auth of ['Bearer wrong-1', `Bearer ${TOKEN}`, 'Bearer wrong-2', 'Bearer wrong-3', 'Bearer wrong-4']) {
      statuses.push((await request('/api/sql/sqlite', auth, 'POST', {}, limitedApp)).status)
    }

    assert.deepEqual(statuses, [401, 200, 401, 401, 429])
  })

  it('窗口结束后恢复尝试', async () => {
    let clock = 0
    const limitedApp = buildApp({
      rateLimiter: new AuthFailureLimiter({
        maxFailures: 2,
        windowMs: 1000,
        now: () => clock,
      }),
    })

    assert.equal((await request('/api/sql/sqlite', 'Bearer wrong-1', 'POST', {}, limitedApp)).status, 401)
    assert.equal((await request('/api/sql/sqlite', 'Bearer wrong-2', 'POST', {}, limitedApp)).status, 401)
    assert.equal((await request('/api/sql/sqlite', 'Bearer wrong-3', 'POST', {}, limitedApp)).status, 429)

    clock += 1001
    assert.equal((await request('/api/sql/sqlite', 'Bearer wrong-4', 'POST', {}, limitedApp)).status, 401)
  })
})
