/**
 * PostgreSQL 驱动
 */

import pg from 'pg'
import type { DbDriver, QueryResult } from './types.js'
import { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types.js'

interface PostgresConnectionParams {
  host: string
  port: number
  database: string
  user: string
  password?: string
  ssl?: boolean
}

export const postgresDriver: DbDriver = {
  async execute(
    connection: Record<string, unknown>,
    sql: string,
    timeout = DEFAULT_TIMEOUT,
    maxRows = DEFAULT_MAX_ROWS,
  ): Promise<QueryResult> {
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

    const start = Date.now()
    console.log(
      `[PG] ${params.user}@${params.host}:${params.port ?? 5432}/${params.database} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`,
    )

    try {
      await client.connect()
      const result = await client.query(sql)
      const duration = Date.now() - start

      const columns = result.fields?.map((f) => ({ name: f.name, dataType: String(f.dataTypeID) })) ?? []
      const totalFetched = result.rows?.length ?? 0
      const truncated = totalFetched > maxRows
      const rows = truncated ? result.rows.slice(0, maxRows) : result.rows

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
      const duration = Date.now() - start
      let message: string
      if (err instanceof AggregateError && err.errors?.length) {
        message = err.errors.map((e: Error) => e.message).join('; ')
      } else {
        const pgErr = err as { message?: string; detail?: string; hint?: string }
        message = pgErr.message || String(err)
        const detail = [pgErr.detail, pgErr.hint].filter(Boolean).join(' ')
        if (detail) message = `${message} (${detail})`
      }
      console.log(`[PG] ERR ${duration}ms: ${message}`)
      throw new QueryError(message, duration)
    } finally {
      await client.end().catch(() => {})
    }
  },
}
