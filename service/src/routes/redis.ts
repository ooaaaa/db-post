/**
 * Redis 路由
 * POST /api/redis/command
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'

interface RedisConnectionParams {
  host: string
  port?: number
  password?: string
  db?: number
  tls?: boolean
  username?: string
}

export const redisRoutes = new Hono()

redisRoutes.post('/command', async (c) => {
  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, command, args, timeout } = body as {
    connection?: RedisConnectionParams
    command?: string
    args?: (string | number)[]
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  if (!command || typeof command !== 'string') details.push({ field: 'command', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const cmdTimeout = Math.min(Math.max(timeout ?? 5000, 500), 30000)
  const conn = connection!
  const cmdArgs = args ?? []

  const start = Date.now()
  console.log(`[Redis] ${conn.host}:${conn.port ?? 6379}/${conn.db ?? 0} -> ${command} ${cmdArgs.slice(0, 3).join(' ')}${cmdArgs.length > 3 ? '...' : ''}`)

  let redis: import('ioredis').default | null = null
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

    await redis.connect()

    // 执行命令
    const result = await redis.call(command!.toUpperCase(), ...cmdArgs.map(String))
    const duration = Date.now() - start

    // 判断返回值类型
    const type = getRedisType(result)
    console.log(`[Redis] OK type=${type}, ${duration}ms`)

    return ok(c, { type, result, duration })
  } catch (err: unknown) {
    const duration = Date.now() - start
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[Redis] ERR ${duration}ms: ${message}`)

    // 区分连接错误和命令错误
    if (message.includes('ECONNREFUSED') || message.includes('ETIMEDOUT') || message.includes('ENOTFOUND') || message.includes('connect')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  } finally {
    await redis?.quit().catch(() => {})
  }
})

/** 推断 Redis 返回值的 RESP 类型 */
function getRedisType(result: unknown): string {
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
