/**
 * 鉴权中间件
 * 统一拦截 /api/* 路径，白名单放行
 */

import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import type { Context, MiddlewareHandler } from 'hono'
import { AuthFailureLimiter } from '../lib/auth-rate-limit.js'
import { fail } from '../lib/response.js'

/** 白名单：不需要认证的路径 */
export const AUTH_WHITELIST = [
  { method: 'GET', path: '/api/health' },
]

/** 认证失败原因，仅用于日志，不返回给调用方 */
type DeniedReason = 'missing_header' | 'bad_scheme' | 'invalid_token'

export interface AuthMiddlewareOptions {
  /**
   * 是否始终信任反代/隧道透传的来源 IP 头
   * 默认 false：直接暴露时转发头可由客户端伪造，只使用 socket 地址
   */
  trustProxy?: boolean
  /**
   * 仅当直连对端是回环地址时信任转发头
   * 用于 cloudflared 隧道：隧道进程从 127.0.0.1 接入，LAN 直连不会被信任
   */
  trustProxyLoopback?: boolean
  /** 失败限流器，默认每个中间件实例一个（1 小时 5 次） */
  rateLimiter?: AuthFailureLimiter
}

function isWhitelisted(method: string, path: string): boolean {
  return AUTH_WHITELIST.some(r => r.method === method && r.path === path)
}

/** 恒定时间比较，长度不等时也保持恒定时间 */
function verifyToken(input: string, expected: Buffer): boolean {
  const inputBuffer = Buffer.from(input)
  if (inputBuffer.length !== expected.length) {
    // 对自身比较，保持恒定时间，防止通过响应时间推断 Token 长度
    timingSafeEqual(expected, expected)
    return false
  }
  return timingSafeEqual(inputBuffer, expected)
}

/**
 * 校验并归一化 IP
 * 非法值返回 null，避免伪造内容污染日志
 */
function sanitizeIp(value: string | null | undefined): string | null {
  if (!value) return null
  // 去掉 IPv6 的 zone id（fe80::1%en0）和方括号（[::1]）
  const candidate = value.trim().split('%')[0]!.replace(/^\[/, '').replace(/\]$/, '')
  if (!candidate || candidate.length > 64 || isIP(candidate) === 0) return null
  // Node 在双栈监听时返回 IPv4 映射地址（::ffff:1.2.3.4），日志里去掉前缀
  return candidate.replace(/^::ffff:/, '')
}

/** 从转发头中取第一个合法 IP */
function forwardedIp(c: Context): string | null {
  const candidates = [
    c.req.header('cf-connecting-ip'),
    c.req.header('x-forwarded-for')?.split(',')[0],
    c.req.header('x-real-ip'),
  ]
  for (const candidate of candidates) {
    const ip = sanitizeIp(candidate)
    if (ip) return ip
  }
  return null
}

/** 取直连对端的 socket 地址 */
function socketIp(c: Context): string | null {
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming
  return sanitizeIp(incoming?.socket?.remoteAddress)
}

function isLoopback(ip: string | null): boolean {
  return ip === '127.0.0.1' || ip === '::1'
}

/** 取请求来源 IP，按信任策略决定是否读取转发头 */
function clientIp(c: Context, trustProxy: boolean, trustProxyLoopback: boolean): string {
  const socket = socketIp(c)
  const trust = trustProxy || (trustProxyLoopback && isLoopback(socket))
  if (trust) {
    const forwarded = forwardedIp(c)
    if (forwarded) return forwarded
  }
  return socket ?? '-'
}

/** 记录认证失败，不记录 Token 值 */
function logDenied(c: Context, ip: string, reason: DeniedReason): void {
  console.warn(`[AUTH] DENIED ${ip} ${c.req.method} ${c.req.path} reason=${reason}`)
}

/** 认证失败响应：不区分缺失与错误，避免信息泄露 */
function unauthorized(c: Context) {
  return c.json(
    { ok: false, error: { code: 'UNAUTHORIZED', message: '认证失败' } },
    401,
    { 'WWW-Authenticate': 'Bearer realm="db-post"' },
  )
}

/**
 * 用指定 Token 构造鉴权中间件
 * 便于测试与多实例场景，不依赖模块加载时的环境变量
 */
export function createAuthMiddleware(
  token: string,
  options: AuthMiddlewareOptions = {},
): MiddlewareHandler {
  const expected = Buffer.from(token)
  const trustProxy = options.trustProxy === true
  const trustProxyLoopback = options.trustProxyLoopback === true
  const limiter = options.rateLimiter ?? new AuthFailureLimiter()

  function handleFailure(c: Context, ip: string, reason: DeniedReason): void {
    const state = limiter.recordFailure(ip)
    logDenied(c, ip, reason)
    if (!state.allowed) {
      // 只在刚触发限流时打一行；限流期间的请求不再逐条记录，避免日志刷屏
      console.warn(`[AUTH] BLOCKED ${ip} retry_after=${state.retryAfterSeconds}s`)
    }
  }

  return async (c, next) => {
    if (isWhitelisted(c.req.method, c.req.path)) {
      await next()
      return
    }

    const ip = clientIp(c, trustProxy, trustProxyLoopback)
    const limit = limiter.check(ip)
    if (!limit.allowed) {
      return fail(c, {
        code: 'RATE_LIMITED',
        message: '认证失败次数过多，请稍后再试',
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }

    const authHeader = c.req.header('Authorization')
    if (!authHeader) {
      handleFailure(c, ip, 'missing_header')
      return unauthorized(c)
    }

    if (!authHeader.startsWith('Bearer ')) {
      handleFailure(c, ip, 'bad_scheme')
      return unauthorized(c)
    }

    if (!verifyToken(authHeader.slice(7), expected)) {
      handleFailure(c, ip, 'invalid_token')
      return unauthorized(c)
    }

    // 认证成功清零失败计数，正常用户偶尔输错不会持续累积
    limiter.reset(ip)
    await next()
  }
}
