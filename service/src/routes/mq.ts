/**
 * 消息队列统一路由
 * POST /api/mq/{mqType}/admin
 * POST /api/mq/{mqType}/message
 */

import { Hono, type Context } from 'hono'
import { getMqDriver, MqError } from '../drivers/mq/index.js'
import { ok, fail } from '../lib/response.js'
import { parseBody, validate } from '../lib/validate.js'
import {
  mqTypeSchema,
  mqAdminRequestSchema,
  mqMessageRequestSchema,
  adminParamsSchema,
  messageParamsSchema,
} from '../schemas/mq.js'

export const mqRoutes = new Hono()

/** 管理操作 */
mqRoutes.post('/:mqType/admin', (c) => handle(c, 'admin'))

/** 消息操作 */
mqRoutes.post('/:mqType/message', (c) => handle(c, 'message'))

async function handle(c: Context, kind: 'admin' | 'message') {
  const rawType = c.req.param('mqType')
  const typeParsed = mqTypeSchema.safeParse(rawType)
  if (!typeParsed.success) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的消息队列类型: ${rawType}` })
  }
  const mqType = typeParsed.data

  const driver = getMqDriver(mqType)
  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的消息队列类型: ${mqType}` })
  }

  const parsed =
    kind === 'admin'
      ? await parseBody(() => c.req.json(), mqAdminRequestSchema(mqType))
      : await parseBody(() => c.req.json(), mqMessageRequestSchema(mqType))
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { connection, action, params, timeout } = parsed.data
  const actionParams: Record<string, unknown> = params ?? {}

  // 按 action 二次校验 params 的必填项
  const paramsSchema = kind === 'admin' ? adminParamsSchema(action) : messageParamsSchema(action)
  const paramsResult = validate(paramsSchema, actionParams)
  if (!paramsResult.success) {
    return fail(c, {
      code: 'VALIDATION_ERROR',
      message: '请求参数校验失败',
      details: paramsResult.details.map((d) => ({
        field: d.field === '(root)' ? 'params' : `params.${d.field}`,
        message: d.message,
      })),
    })
  }

  const reqTimeout = timeout ?? 10000
  const start = Date.now()
  console.log(`[MQ:${mqType}] ${kind} -> ${action}`)

  try {
    const result =
      kind === 'admin'
        ? await driver.admin(connection as Record<string, unknown>, action, actionParams, reqTimeout)
        : await driver.message(connection as Record<string, unknown>, action, actionParams, reqTimeout)
    const duration = Date.now() - start
    console.log(`[MQ:${mqType}] ${kind} OK ${duration}ms`)
    return ok(c, { result, duration })
  } catch (err) {
    const duration = Date.now() - start
    const message = err instanceof MqError ? err.message : err instanceof Error ? err.message : String(err)
    const errDuration = err instanceof MqError && err.duration > 0 ? err.duration : duration
    console.log(`[MQ:${mqType}] ${kind} ERR ${errDuration}ms: ${message}`)

    if (isConnectionError(message)) {
      return fail(c, { code: 'CONNECTION_ERROR', message, duration: errDuration })
    }
    if (isTimeoutError(message)) {
      return fail(c, { code: 'QUERY_TIMEOUT', message, duration: errDuration })
    }
    return fail(c, { code: 'QUERY_ERROR', message, duration: errDuration })
  }
}

/** 连接类错误特征 */
export function isConnectionError(message: string): boolean {
  return (
    message.includes('ECONNREFUSED') ||
    message.includes('ENOTFOUND') ||
    message.includes('EHOSTUNREACH') ||
    message.includes('连接失败') ||
    message.includes('没有可用的 NameServer') ||
    message.includes('fetch failed') ||
    message.includes('Connection error')
  )
}

/** 超时类错误特征 */
export function isTimeoutError(message: string): boolean {
  return (
    message.includes('请求超时') ||
    message.includes('ETIMEDOUT') ||
    message.includes('timed out') ||
    message.includes('Timeout')
  )
}
