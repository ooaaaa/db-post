/**
 * lib/response.ts 单测
 * 校验统一响应结构与错误码到 HTTP 状态码的映射
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { ok, fail, type ErrorCode } from '../../src/lib/response.js'

/** 构造一个只返回指定响应的临时 app */
function appWith(handler: (c: Parameters<typeof ok>[0]) => Response): Hono {
  const app = new Hono()
  app.get('/t', (c) => handler(c) as never)
  return app
}

describe('ok()', () => {
  it('返回 { ok: true, data } 且默认状态码 200', async () => {
    const app = appWith((c) => ok(c, { n: 1 }) as unknown as Response)
    const res = await app.request('/t')
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true, data: { n: 1 } })
  })

  it('支持自定义状态码', async () => {
    const app = appWith((c) => ok(c, null, 201) as unknown as Response)
    const res = await app.request('/t')
    assert.equal(res.status, 201)
  })

  it('data 为数组时原样保留', async () => {
    const app = appWith((c) => ok(c, [1, 2, 3]) as unknown as Response)
    const res = await app.request('/t')
    assert.equal(res.status, 200)
    const body = (await res.json()) as { data: number[] }
    assert.deepEqual(body.data, [1, 2, 3])
  })
})

describe('fail()', () => {
  const cases: [ErrorCode, number][] = [
    ['VALIDATION_ERROR', 400],
    ['UNSUPPORTED_TYPE', 400],
    ['CONNECTION_ERROR', 400],
    ['QUERY_ERROR', 400],
    ['QUERY_TIMEOUT', 408],
    ['UNAUTHORIZED', 401],
    ['INTERNAL_ERROR', 500],
  ]

  for (const [code, status] of cases) {
    it(`${code} 映射到 HTTP ${status}`, async () => {
      const app = appWith((c) => fail(c, { code, message: 'x' }) as unknown as Response)
      const res = await app.request('/t')
      assert.equal(res.status, status, `错误码 ${code} 的状态码不符`)
      const body = (await res.json()) as { ok: boolean; error: { code: string } }
      assert.equal(body.ok, false)
      assert.equal(body.error.code, code)
    })
  }

  it('只包含 code 和 message 时不输出可选字段', async () => {
    const app = appWith((c) => fail(c, { code: 'QUERY_ERROR', message: 'boom' }) as unknown as Response)
    const body = (await (await app.request('/t')).json()) as { error: Record<string, unknown> }
    assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message'])
  })

  it('可选字段按需输出', async () => {
    const app = appWith(
      (c) =>
        fail(c, {
          code: 'VALIDATION_ERROR',
          message: '校验失败',
          duration: 12,
          details: [{ field: 'sql', message: '必填字段' }],
          detail: { raw: 1 },
          statusCode: 404,
        }) as unknown as Response,
    )
    const body = (await (await app.request('/t')).json()) as {
      error: {
        duration: number
        details: { field: string; message: string }[]
        detail: unknown
        statusCode: number
      }
    }
    assert.equal(body.error.duration, 12)
    assert.deepEqual(body.error.details, [{ field: 'sql', message: '必填字段' }])
    assert.deepEqual(body.error.detail, { raw: 1 })
    assert.equal(body.error.statusCode, 404)
  })

  it('duration 为 0 时仍然输出', async () => {
    const app = appWith((c) => fail(c, { code: 'QUERY_ERROR', message: 'x', duration: 0 }) as unknown as Response)
    const body = (await (await app.request('/t')).json()) as { error: Record<string, unknown> }
    assert.equal(body.error.duration, 0)
  })
})
