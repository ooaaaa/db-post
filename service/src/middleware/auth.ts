/**
 * 鉴权中间件
 * 统一拦截 /api/* 路径，白名单放行
 */

import { timingSafeEqual } from 'node:crypto'
import type { Context, Next } from 'hono'

const TOKEN = process.env.DBX_TOKEN || 'dbx'
const TOKEN_BUFFER = Buffer.from(TOKEN)

/** 白名单：不需要认证的路径 */
const AUTH_WHITELIST = [
  { method: 'GET', path: '/api/health' },
]

function isWhitelisted(method: string, path: string): boolean {
  return AUTH_WHITELIST.some(r => r.method === method && r.path === path)
}

/** 恒定时间比较，长度不等时也保持恒定时间 */
function verifyToken(input: string): boolean {
  const inputBuffer = Buffer.from(input)
  if (inputBuffer.length !== TOKEN_BUFFER.length) {
    // 对自身比较，保持恒定时间，防止通过响应时间推断 Token 长度
    timingSafeEqual(TOKEN_BUFFER, TOKEN_BUFFER)
    return false
  }
  return timingSafeEqual(inputBuffer, TOKEN_BUFFER)
}

export async function authMiddleware(c: Context, next: Next) {
  if (isWhitelisted(c.req.method, c.req.path)) {
    await next()
    return
  }

  const authHeader = c.req.header('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ ok: false, error: { code: 'UNAUTHORIZED', message: '认证失败' } }, 401)
  }

  const token = authHeader.slice(7)
  if (!verifyToken(token)) {
    return c.json({ ok: false, error: { code: 'UNAUTHORIZED', message: '认证失败' } }, 401)
  }

  await next()
}
