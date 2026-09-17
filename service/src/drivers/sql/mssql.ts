/**
 * SQL Server 驱动
 */

import type { DbDriver, QueryResult } from './types.js'
import { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types.js'

interface MSSQLConnectionParams {
  host: string
  port: number
  database: string
  user: string
  password?: string
  encrypt?: boolean
  trustServerCertificate?: boolean
  instanceName?: string
}

export const mssqlDriver: DbDriver = {
  async execute(
    connection: Record<string, unknown>,
    sql: string,
    timeout = DEFAULT_TIMEOUT,
    maxRows = DEFAULT_MAX_ROWS,
  ): Promise<QueryResult> {
    const mssql = await import('mssql')
    const params = connection as unknown as MSSQLConnectionParams

    const start = Date.now()
    console.log(
      `[MSSQL] ${params.user}@${params.host}:${params.port ?? 1433}/${params.database} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`,
    )

    let pool: InstanceType<typeof mssql.default.ConnectionPool> | null = null
    try {
      pool = new mssql.default.ConnectionPool({
        server: params.host,
        port: params.port ?? 1433,
        database: params.database,
        user: params.user,
        password: params.password,
        options: {
          encrypt: params.encrypt ?? false,
          trustServerCertificate: params.trustServerCertificate ?? true,
          instanceName: params.instanceName,
          connectTimeout: 5000,
          requestTimeout: timeout,
        },
      })

      await pool.connect()
      const result = await pool.request().query(sql)
      const duration = Date.now() - start

      // recordset 可能为 undefined（DDL 语句）
      const recordset = result.recordset ?? []
      const columns = result.recordset?.columns
        ? Object.entries(result.recordset.columns).map(([name, col]) => ({
            name,
            dataType: String((col as Record<string, unknown>).type ?? 'unknown'),
          }))
        : []

      const totalFetched = recordset.length
      const truncated = totalFetched > maxRows
      const rows = truncated ? recordset.slice(0, maxRows) : recordset

      console.log(`[MSSQL] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${duration}ms`)

      return {
        columns,
        rows: rows as Record<string, unknown>[],
        rowCount: result.rowsAffected?.[0] ?? rows.length,
        totalFetched,
        truncated,
        duration,
        message: truncated ? `结果已截断，仅显示前 ${maxRows} 条，共查询到 ${totalFetched} 条` : undefined,
      }
    } catch (err: unknown) {
      const duration = Date.now() - start
      const mssqlErr = err as { message?: string; code?: string; originalError?: { message?: string } }
      const message = mssqlErr.originalError?.message || mssqlErr.message || String(err)
      console.log(`[MSSQL] ERR ${duration}ms: ${message}`)
      throw new QueryError(message, duration)
    } finally {
      await pool?.close().catch(() => {})
    }
  },
}
