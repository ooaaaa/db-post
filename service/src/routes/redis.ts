/**
 * Redis 路由
 * POST /api/redis/command
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { redisRequestSchema } from '../schemas/redis.js'
import { classifyError } from '../lib/error-class.js'

export const redisRoutes = new Hono()

redisRoutes.post('/command', async (c) => {
  const parsed = await parseBody(() => c.req.json(), redisRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { connection: conn, command, args, timeout } = parsed.data
  const cmdTimeout = timeout ?? 5000
  const cmdArgs = args ?? []

  const start = Date.now()
  console.log(`[Redis] ${conn.host}:${conn.port ?? 6379}/${conn.db ?? 0} -> ${command} ${cmdArgs.slice(0, 3).join(' ')}${cmdArgs.length > 3 ? '...' : ''}`)

  let redis: import('ioredis').default | null = null
  // ioredis 在连接失败时命令层只报 "Connection is closed."，
  // 真实原因在 error 事件里，需要单独捕获用于错误分类
  let socketError: string | null = null
  try {
    const Redis = (await import('ioredis')).default
    redis = new Redis({
      host: conn.host,
      port: conn.port ?? 6379,
      password: conn.password,
      db: conn.db ?? 0,
      username: conn.username ?? 'default',
      tls: conn.tls ? {} : undefined,
      connectTimeout: 3000,
      commandTimeout: cmdTimeout,
      lazyConnect: true,
      maxRetriesPerRequest: 0,
    })

    // 监听 error 事件，避免未处理错误并保留底层原因
    redis.on('error', (err: Error) => {
      socketError ??= err.message
    })

    await redis.connect()

    // 执行命令
    const result = await redis.call(command.toUpperCase(), ...cmdArgs.map(String))
    const duration = Date.now() - start

    // 判断返回值类型
    const type = getRedisType(result)
    console.log(`[Redis] OK type=${type}, ${duration}ms`)

    return ok(c, { type, result, duration })
  } catch (err: unknown) {
    const duration = Date.now() - start
    const raw = err instanceof Error ? err.message : String(err)
    // 底层 socket 错误更能说明原因，优先用它分类和展示
    const message = socketError ?? raw
    console.log(`[Redis] ERR ${duration}ms: ${message}`)
    return fail(c, { code: classifyError(message), message, duration })
  } finally {
    await redis?.quit().catch(() => {})
  }
})

/** 推断 Redis 返回值的 RESP 类型 */
export function getRedisType(result: unknown): string {
  if (result === null || result === undefined) return 'null'
  if (typeof result === 'number') return 'integer'
  if (Array.isArray(result)) return 'array'
  if (typeof result === 'string') {
    // Redis 状态响应通常是 OK、PONG 等短字符串
    if (result === 'OK' || result === 'PONG' || result === 'QUEUED') return 'status'
    return 'string'
  }
  return 'string'
}
