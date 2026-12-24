/**
 * 鉴权相关路由
 * GET /api/auth/verify
 */

import { Hono } from 'hono'
import { ok } from '../lib/response.js'

export const authRoutes = new Hono()

/**
 * 校验当前请求携带的 Token 是否有效
 * 能进入这里说明鉴权中间件已放行，因此固定返回 valid
 */
authRoutes.get('/verify', (c) => {
  // 校验结果与 Token 相关，禁止被任何中间缓存复用
  c.header('Cache-Control', 'no-store')
  return ok(c, { valid: true })
})
