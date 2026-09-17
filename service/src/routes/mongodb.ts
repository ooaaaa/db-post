/**
 * MongoDB 路由
 * POST /api/mongodb/command
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'

interface MongoConnectionParams {
  url: string
  database: string
  username?: string
  password?: string
  authSource?: string
}

export const mongodbRoutes = new Hono()

mongodbRoutes.post('/command', async (c) => {
  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, command, timeout } = body as {
    connection?: MongoConnectionParams
    command?: Record<string, unknown>
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  else {
    if (!connection.url) details.push({ field: 'connection.url', message: '必填字段' })
    if (!connection.database) details.push({ field: 'connection.database', message: '必填字段' })
  }
  if (!command || typeof command !== 'object') details.push({ field: 'command', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const cmdTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const conn = connection!

  const start = Date.now()
  const cmdName = Object.keys(command!)[0] ?? 'unknown'
  console.log(`[MongoDB] ${conn.url}/${conn.database} -> ${cmdName}`)

  let client: import('mongodb').MongoClient | null = null
  try {
    const { MongoClient } = await import('mongodb')

    // 构建连接选项
    const options: import('mongodb').MongoClientOptions = {
      connectTimeoutMS: 5000,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: cmdTimeout,
    }
    if (conn.username && conn.password) {
      options.auth = { username: conn.username, password: conn.password }
      options.authSource = conn.authSource ?? 'admin'
    }

    client = new MongoClient(conn.url, options)
    await client.connect()

    const db = client.db(conn.database)
    const result = await db.command(command!)
    const duration = Date.now() - start

    // 检查 MongoDB 命令是否返回错误
    if (result.ok === 0) {
      console.log(`[MongoDB] CMD_ERR ${duration}ms: ${result.errmsg}`)
      return fail(c, {
        code: 'QUERY_ERROR',
        message: result.errmsg || 'MongoDB 命令执行失败',
        detail: result,
        duration,
      })
    }

    console.log(`[MongoDB] OK ${duration}ms`)
    return ok(c, { result, duration })
  } catch (err: unknown) {
    const duration = Date.now() - start
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[MongoDB] ERR ${duration}ms: ${message}`)

    if (message.includes('ECONNREFUSED') || message.includes('ETIMEDOUT') || message.includes('ENOTFOUND') ||
        message.includes('Server selection timed out') || message.includes('connect')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  } finally {
    await client?.close().catch(() => {})
  }
})
