/**
 * 路由级测试辅助
 * 用 Hono 的 app.request() 直接发请求，不启真实端口
 */

import { Hono } from 'hono'
import type { Hono as HonoApp } from 'hono'

/** 测试用固定 Token，与 setup.ts 中设置的 DBX_TOKEN 一致 */
export const TEST_TOKEN = 'test-token'

/** 统一响应结构 */
export interface ApiResponse<T = unknown> {
  status: number
  body: {
    ok: boolean
    data?: T
    error?: {
      code: string
      message: string
      duration?: number
      details?: { field: string; message: string }[]
      detail?: unknown
      statusCode?: number
    }
  }
}

/** 把一个子路由挂到指定前缀，返回可发请求的 app */
export function mountRoute(basePath: string, routes: HonoApp): Hono {
  const app = new Hono()
  app.route(basePath, routes)
  return app
}

/** 向 app 发送带鉴权头的 POST JSON 请求 */
export async function postJson<T = unknown>(
  app: Hono,
  path: string,
  body: unknown,
  options: { token?: string | null } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = options.token === undefined ? TEST_TOKEN : options.token
  if (token !== null) headers['Authorization'] = `Bearer ${token}`

  const res = await app.request(path, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

  return { status: res.status, body: (await res.json()) as ApiResponse<T>['body'] }
}

/** 向 app 发送 GET 请求 */
export async function getJson<T = unknown>(app: Hono, path: string): Promise<ApiResponse<T>> {
  const res = await app.request(path, { method: 'GET' })
  return { status: res.status, body: (await res.json()) as ApiResponse<T>['body'] }
}
