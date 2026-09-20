/**
 * PostgreSQL 驱动
 */

import pg from 'pg'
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

const dialect: SqlDialect = {
  pingSql: 'SELECT version() AS server_version',
  beginSql: 'BEGIN',
  commitSql: 'COMMIT',
  rollbackSql: 'ROLLBACK',
  supportsTransaction: true,
}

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
      throw new QueryError(formatError(err), Date.now() - start)
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[PG] ${target} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)
        try {
          const result = await client.query(sql)
          const duration = Date.now() - qStart

          const columns = result.fields?.map((f) => ({
            name: f.name,
            dataType: postgresTypeName(f.dataTypeID),
          })) ?? []
          const totalFetched = result.rows?.length ?? 0
          const truncated = totalFetched > maxRows
          const rows = truncated ? result.rows.slice(0, maxRows) : (result.rows ?? [])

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
          throw new QueryError(message, duration)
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
