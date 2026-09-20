/**
 * SQL Server 驱动
 */

import type { DbDriver, QueryResult, SqlSession, SqlDialect } from './types.js'
import { QueryError } from './types.js'
import { mssqlTypeName } from './type-maps/mssql.js'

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

const dialect: SqlDialect = {
  pingSql: 'SELECT @@VERSION AS server_version',
  beginSql: 'BEGIN TRANSACTION',
  commitSql: 'COMMIT TRANSACTION',
  rollbackSql: 'ROLLBACK TRANSACTION',
  supportsTransaction: true,
}

export const mssqlDriver: DbDriver = {
  dialect,

  async openSession(connection: Record<string, unknown>, timeout: number): Promise<SqlSession> {
    const mssql = await import('mssql')
    const params = connection as unknown as MSSQLConnectionParams
    const target = `${params.user}@${params.host}:${params.port ?? 1433}/${params.database}`

    const pool = new mssql.default.ConnectionPool({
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

    const start = Date.now()
    try {
      await pool.connect()
    } catch (err: unknown) {
      await pool.close().catch(() => {})
      throw new QueryError(formatError(err), Date.now() - start)
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[MSSQL] ${target} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)
        try {
          const result = await pool.request().query(sql)
          const duration = Date.now() - qStart

          // recordset 可能为 undefined（DDL 语句）
          const recordset = result.recordset ?? []
          const columns = result.recordset?.columns
            ? Object.entries(result.recordset.columns).map(([name, col]) => ({
                name,
                dataType: mssqlTypeName((col as Record<string, unknown>).type),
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
          const duration = Date.now() - qStart
          const message = formatError(err)
          console.log(`[MSSQL] ERR ${duration}ms: ${message}`)
          throw new QueryError(message, duration)
        }
      },

      async exec(sql: string): Promise<void> {
        await pool.request().query(sql)
      },

      async close(): Promise<void> {
        await pool.close().catch(() => {})
      },
    }
  },
}

function formatError(err: unknown): string {
  const mssqlErr = err as { message?: string; originalError?: { message?: string } }
  return mssqlErr.originalError?.message || mssqlErr.message || String(err)
}
