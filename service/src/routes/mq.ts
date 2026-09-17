/**
 * 消息队列统一路由
 * POST /api/mq/{mqType}/admin
 * POST /api/mq/{mqType}/message
 */

import { Hono } from 'hono'
import { getMqDriver, MqError } from '../drivers/mq/index.js'
import { ok, fail } from '../lib/response.js'

export const mqRoutes = new Hono()

// 管理操作
mqRoutes.post('/:mqType/admin', async (c) => {
  const mqType = c.req.param('mqType')
  const driver = getMqDriver(mqType)

  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的消息队列类型: ${mqType}` })
  }

  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, action, params, timeout } = body as {
    connection?: Record<string, unknown>
    action?: string
    params?: Record<string, unknown>
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  if (!action || typeof action !== 'string') details.push({ field: 'action', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const reqTimeout = Math.min(Math.max(timeout ?? 10000, 1000), 60000)
  const actionParams = params ?? {}

  const start = Date.now()
  console.log(`[MQ:${mqType}] admin -> ${action}`)

  try {
    const result = await driver.admin(connection!, action!, actionParams, reqTimeout)
    const duration = Date.now() - start
    console.log(`[MQ:${mqType}] admin OK ${duration}ms`)
    return ok(c, { result, duration })
  } catch (err) {
    const duration = Date.now() - start
    if (err instanceof MqError) {
      return fail(c, { code: 'QUERY_ERROR', message: err.message, duration: err.duration })
    }
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[MQ:${mqType}] admin ERR ${duration}ms: ${message}`)

    if (message.includes('ECONNREFUSED') || message.includes('ETIMEDOUT') || message.includes('ENOTFOUND') || message.includes('connect')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  }
})

// 消息操作
mqRoutes.post('/:mqType/message', async (c) => {
  const mqType = c.req.param('mqType')
  const driver = getMqDriver(mqType)

  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的消息队列类型: ${mqType}` })
  }

  let body: Record<string, unknown>
  try {
    body = await c.req.json()
  } catch {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求体必须是合法的 JSON' })
  }

  const { connection, action, params, timeout } = body as {
    connection?: Record<string, unknown>
    action?: string
    params?: Record<string, unknown>
    timeout?: number
  }

  // 参数校验
  const details: { field: string; message: string }[] = []
  if (!connection || typeof connection !== 'object') details.push({ field: 'connection', message: '必填字段' })
  if (!action || typeof action !== 'string') details.push({ field: 'action', message: '必填字段' })
  if (!params || typeof params !== 'object') details.push({ field: 'params', message: '必填字段' })
  if (details.length > 0) {
    return fail(c, { code: 'VALIDATION_ERROR', message: '请求参数校验失败', details })
  }

  const reqTimeout = Math.min(Math.max(timeout ?? 10000, 1000), 60000)

  const start = Date.now()
  console.log(`[MQ:${mqType}] message -> ${action}`)

  try {
    const result = await driver.message(connection!, action!, params!, reqTimeout)
    const duration = Date.now() - start
    console.log(`[MQ:${mqType}] message OK ${duration}ms`)
    return ok(c, { result, duration })
  } catch (err) {
    const duration = Date.now() - start
    if (err instanceof MqError) {
      return fail(c, { code: 'QUERY_ERROR', message: err.message, duration: err.duration })
    }
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[MQ:${mqType}] message ERR ${duration}ms: ${message}`)

    if (message.includes('ECONNREFUSED') || message.includes('ETIMEDOUT') || message.includes('ENOTFOUND') || message.includes('connect')) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration })
  }
})
