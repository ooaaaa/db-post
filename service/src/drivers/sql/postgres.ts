/**
 * PostgreSQL 驱动
 */

import pg from 'pg'
import type { QueryConfig } from 'pg'
import type { DbDriver, QueryResult, SqlSession, SqlDialect } from './types.js'
import { QueryError } from './types.js'
import { postgresTypeName } from './type-maps/postgres.js'

interface PostgresConnectionParams {
  host: string
  port: number
  database: string
  user: string
  password?: string
  ssl?: boolean
}

/**
 * date 与 timestamp 不带时区，保留数据库返回的原文
 * 交给驱动按本地时区解析会整体偏移，例如 '2024-01-02' 被序列化成前一天 16:00Z
 * timestamptz 保留 Date 解析，序列化为带时区的 ISO 字符串
 */
pg.types.setTypeParser(1082, (value: string) => value)
pg.types.setTypeParser(1114, (value: string) => value)

const dialect: SqlDialect = {
  pingSql: 'SELECT version() AS server_version',
  beginSql: 'BEGIN',
  commitSql: 'COMMIT',
  rollbackSql: 'ROLLBACK',
  supportsTransaction: true,
}

/** 默认只记录语句类型与长度，避免 SQL 中的业务数据进入日志；DBX_LOG_SQL=1 时输出原文 */
const LOG_SQL_FULL = process.env.DBX_LOG_SQL === '1'

export const postgresDriver: DbDriver = {
  dialect,

  async openSession(connection: Record<string, unknown>, timeout: number): Promise<SqlSession> {
    const params = connection as unknown as PostgresConnectionParams
    const client = new pg.Client({
      host: params.host,
      port: params.port ?? 5432,
      database: params.database,
      user: params.user,
      password: params.password,
      ssl: params.ssl ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 5000,
      query_timeout: timeout,
    })

    const target = `${params.user}@${params.host}:${params.port ?? 5432}/${params.database}`
    const start = Date.now()
    try {
      await client.connect()
    } catch (err: unknown) {
      await client.end().catch(() => {})
      // 连接阶段的错误（认证、库不存在、SSL、连接数耗尽、连接超时）统一标记，
      // 由路由归类为 CONNECTION_ERROR，而不是按错误文案猜测
      throw new QueryError(formatError(err), Date.now() - start, 'connect')
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[PG] ${target} -> ${describeSql(sql)}`)
        try {
          // 强制 extended 协议：PostgreSQL 会拒绝一次提交多条语句，
          // 避免 simple 协议执行完成后只返回最后一段、甚至返回空结果
          const config: QueryConfig & { queryMode: 'extended' } = {
            text: sql,
            queryMode: 'extended',
          }
          const result = await client.query(config)
          const duration = Date.now() - qStart

          if (!result.command) {
            throw new QueryError('SQL 未执行任何语句（可能为空或仅包含注释）', duration)
          }

          const columns = result.fields?.map((f) => ({
            name: f.name,
            dataType: postgresTypeName(f.dataTypeID),
          })) ?? []
          const totalFetched = result.rows?.length ?? 0
          const truncated = totalFetched > maxRows
          const rows = normalizeRows(truncated ? result.rows.slice(0, maxRows) : (result.rows ?? []))

          console.log(`[PG] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${duration}ms`)

          return {
            columns,
            rows,
            rowCount: result.rowCount ?? totalFetched,
            command: result.command,
            totalFetched,
            truncated,
            duration,
            message: truncated ? `结果已截断，仅显示前 ${maxRows} 条，共查询到 ${totalFetched} 条` : undefined,
          }
        } catch (err: unknown) {
          const duration = Date.now() - qStart
          const message = formatError(err)
          console.log(`[PG] ERR ${duration}ms: ${message}`)
          throw new QueryError(hintMessage(message), duration)
        }
      },

      async exec(sql: string): Promise<void> {
        await client.query(sql)
      },

      async close(): Promise<void> {
        await client.end().catch(() => {})
      },
    }
  },
}

/** 空查询或仅注释的 SQL 在 PostgreSQL 中不产生 command，直接返回空结果会误导调用方 */
function describeSql(sql: string): string {
  if (LOG_SQL_FULL) return sql.replace(/\s+/g, ' ').slice(0, 500)
  const keyword = sql.trim().match(/^[A-Za-z]+/)?.[0]?.toUpperCase() ?? 'EMPTY'
  return `${keyword} (${sql.length} chars)`
}

/** 把驱动返回的特殊值转为稳定的 JSON 表示 */
function normalizeRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const normalized: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(row)) normalized[key] = normalizeValue(value)
    return normalized
  })
}

function normalizeValue(value: unknown): unknown {
  // JSON 没有 NaN / Infinity，直接序列化会变成 null，静默丢失特殊值语义
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NaN'
    if (value === Infinity) return 'Infinity'
    if (value === -Infinity) return '-Infinity'
    return value
  }
  // bytea 默认序列化为 { type: 'Buffer', data: [222, ...] }，与其他驱动的 base64 表示不一致
  if (Buffer.isBuffer(value)) {
    return { type: 'Buffer', encoding: 'base64', data: value.toString('base64') }
  }
  if (Array.isArray(value)) return value.map(normalizeValue)
  return value
}

/** 把常见误用的原始错误补充为可操作的提示 */
function hintMessage(message: string): string {
  if (/cannot insert multiple commands into a prepared statement/i.test(message)) {
    return '单条 sql 不支持多条语句，请把 sql 改为字符串数组逐条提交'
  }
  if (/there is no parameter/i.test(message)) {
    return `不支持参数占位符，请把值安全地拼接到 SQL 中并注意转义（原始错误：${message}）`
  }
  return message
}

/** 归一化 PostgreSQL 错误信息，聚合错误和 detail/hint 一并展开 */
function formatError(err: unknown): string {
  if (err instanceof AggregateError && err.errors?.length) {
    return err.errors.map((e: Error) => e.message).join('; ')
  }
  const pgErr = err as { message?: string; detail?: string; hint?: string }
  let message = pgErr.message || String(err)
  const detail = [pgErr.detail, pgErr.hint].filter(Boolean).join(' ')
  if (detail) message = `${message} (${detail})`
  return message
}
