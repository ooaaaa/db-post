/**
 * 关系型数据库统一路由
 * POST /api/sql/{dbType}
 */

import { Hono } from 'hono'
import { getDriver, QueryError } from '../drivers/sql/index.js'
import { ok, fail } from '../lib/response.js'

export const sqlRoutes = new Hono()

// 新路由：POST /sql/:dbType
sqlRoutes.post('/sql/:dbType', async (c) => {
  const dbType = c.req.param('dbType')
  const driver = getDriver(dbType)

  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的数据库类型: ${dbType}` })
  }

  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, sql, timeout, maxRows } = body as {
    connection?: Record<string, unknown>
    sql?: string
    timeout?: number
    maxRows?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  if (!sql || typeof sql !== 'string') details.push({ field: 'sql', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  // 超时和行数限制参数
  const queryTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const queryMaxRows = Math.min(Math.max(maxRows ?? 500, 1), 10000)

  try {
    const result = await driver.execute(connection!, sql!, queryTimeout, queryMaxRows)
    return ok(c, result)
  } catch (err) {
    if (err instanceof QueryError) {
      return fail(c, { code: 'QUERY_ERROR', message: err.message, duration: err.duration })
    }
    const message = err instanceof Error ? err.message : String(err)
    return fail(c, { code: 'INTERNAL_ERROR', message })
  }
})

// 兼容旧路由：POST /:dbType/sql（过渡期保留）
sqlRoutes.post('/:dbType/sql', async (c) => {
  const dbType = c.req.param('dbType')
  const driver = getDriver(dbType)

  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的数据库类型: ${dbType}` })
  }

  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, sql, timeout, maxRows } = body as {
    connection?: Record<string, unknown>
    sql?: string
    timeout?: number
    maxRows?: number
  }

  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  if (!sql || typeof sql !== 'string') details.push({ field: 'sql', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const queryTimeout = Math.min(Math.max(timeout ?? 30000, 1000), 300000)
  const queryMaxRows = Math.min(Math.max(maxRows ?? 500, 1), 10000)

  try {
    const result = await driver.execute(connection!, sql!, queryTimeout, queryMaxRows)
    return ok(c, result)
  } catch (err) {
    if (err instanceof QueryError) {
      return fail(c, { code: 'QUERY_ERROR', message: err.message, duration: err.duration })
    }
    const message = err instanceof Error ? err.message : String(err)
    return fail(c, { code: 'INTERNAL_ERROR', message })
  }
})
