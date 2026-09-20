/**
 * MongoDB 路由
 * POST /api/mongodb/command
 */

import { Hono } from 'hono'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { mongodbRequestSchema } from '../schemas/mongodb.js'

export const mongodbRoutes = new Hono()

mongodbRoutes.post('/command', async (c) => {
  const parsed = await parseBody(() => c.req.json(), mongodbRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { connection: conn, command, timeout } = parsed.data
  const cmdTimeout = timeout ?? 30000

  const start = Date.now()
  const cmdName = Object.keys(command)[0] ?? 'unknown'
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
    const result = await db.command(command)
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
