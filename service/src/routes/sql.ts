/**
 * 关系型数据库统一路由
 * POST /api/sql/{dbType}
 * POST /api/ping
 */

import { Hono, type Context } from 'hono'
import { getDriver, QueryError } from '../drivers/sql/index.js'
import { ok, fail } from '../lib/response.js'
import { parseBody } from '../lib/validate.js'
import { sqlRequestSchema, pingRequestSchema, dbTypeSchema } from '../schemas/sql.js'
import {
  normalizeSql,
  executeStatements,
  pingSession,
  wantsNdjson,
  encodeNdjson,
} from '../lib/sql-exec.js'
import type { SqlSession } from '../drivers/sql/types.js'
import { classifyError } from '../lib/error-class.js'

/** NDJSON 模式下的行数上限，与 maxRows 的上限一致 */
const NDJSON_MAX_ROWS = 10000

export const sqlRoutes = new Hono()

/** 连接测试：POST /api/ping */
sqlRoutes.post('/ping', async (c) => {
  const parsed = await parseBody(() => c.req.json(), pingRequestSchema)
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { dbType, connection, timeout } = parsed.data
  const driver = getDriver(dbType)
  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的数据库类型: ${dbType}` })
  }

  let session: SqlSession | null = null
  try {
    session = await driver.openSession(connection as Record<string, unknown>, timeout ?? 30000)
    const result = await pingSession(session, driver)
    return ok(c, result)
  } catch (err) {
    return failFromError(c, err)
  } finally {
    await session?.close()
  }
})

/** 执行 SQL：POST /api/sql/{dbType} */
sqlRoutes.post('/sql/:dbType', (c) => handleSql(c))

/** 兼容旧路由：POST /api/{dbType}/sql（过渡期保留） */
sqlRoutes.post('/:dbType/sql', (c) => handleSql(c))

/** 两条路由共用的处理逻辑 */
async function handleSql(c: Context) {
  const rawDbType = c.req.param('dbType')
  const dbTypeParsed = dbTypeSchema.safeParse(rawDbType)
  if (!dbTypeParsed.success) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的数据库类型: ${rawDbType}` })
  }
  const dbType = dbTypeParsed.data

  const driver = getDriver(dbType)
  if (!driver) {
    return fail(c, { code: 'UNSUPPORTED_TYPE', message: `不支持的数据库类型: ${dbType}` })
  }

  const parsed = await parseBody(() => c.req.json(), sqlRequestSchema(dbType))
  if (!parsed.success) {
    return fail(c, { code: 'VALIDATION_ERROR', message: parsed.message, details: parsed.details })
  }

  const { connection, sql, timeout, maxRows, transaction } = parsed.data
  const statements = normalizeSql(sql)
  const streaming = wantsNdjson(c.req.header('Accept'))
  const effectiveMaxRows = streaming ? NDJSON_MAX_ROWS : (maxRows ?? 500)

  let session: SqlSession | null = null
  try {
    session = await driver.openSession(connection as Record<string, unknown>, timeout ?? 30000)
    const batch = await executeStatements(
      session,
      driver,
      statements,
      effectiveMaxRows,
      transaction === true,
    )

    // NDJSON 流式：逐条结果逐行输出
    if (streaming) {
      const payload = batch.results.map(encodeNdjson).join('')
      return c.body(payload, 200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        // 当前为一次性获取后分行输出，未做游标级流式，明确标注避免误解
        'X-Dbx-Streaming': 'buffered',
      })
    }

    // 单条语句保持原有契约：data 直接是结果对象
    if (!Array.isArray(sql)) {
      return ok(c, batch.results[0])
    }

    return ok(c, {
      results: batch.results,
      transaction: batch.transaction,
      duration: batch.duration,
    })
  } catch (err) {
    return failFromError(c, err)
  } finally {
    await session?.close()
  }
}

/** 把驱动错误映射为统一错误响应 */
function failFromError(c: Context, err: unknown) {
  if (err instanceof QueryError) {
    // 连接阶段的错误统一归类为 CONNECTION_ERROR，客户端据此核对地址与凭据；
    // 语句执行阶段再按错误信息区分超时与查询错误
    const code = err.phase === 'connect' ? 'CONNECTION_ERROR' : classifyError(err.message)
    return fail(c, { code, message: err.message, duration: err.duration })
  }
  const message = err instanceof Error ? err.message : String(err)
  return fail(c, { code: 'INTERNAL_ERROR', message })
}
