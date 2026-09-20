/**
 * MySQL 驱动
 */

import type { DbDriver, QueryResult, SqlSession, SqlDialect } from './types.js'
import { QueryError } from './types.js'
import { mysqlTypeName } from './type-maps/mysql.js'

interface MySQLConnectionParams {
  host: string
  port: number
  database: string
  user: string
  password?: string
  charset?: string
  ssl?: boolean
}

const dialect: SqlDialect = {
  pingSql: 'SELECT VERSION() AS server_version',
  beginSql: 'START TRANSACTION',
  commitSql: 'COMMIT',
  rollbackSql: 'ROLLBACK',
  supportsTransaction: true,
}

export const mysqlDriver: DbDriver = {
  dialect,

  async openSession(connection: Record<string, unknown>, timeout: number): Promise<SqlSession> {
    const mysql = await import('mysql2/promise')
    const params = connection as unknown as MySQLConnectionParams
    const target = `${params.user}@${params.host}:${params.port ?? 3306}/${params.database}`

    const start = Date.now()
    let conn: Awaited<ReturnType<typeof mysql.createConnection>>
    try {
      conn = await mysql.createConnection({
        host: params.host,
        port: params.port ?? 3306,
        database: params.database,
        user: params.user,
        password: params.password,
        charset: params.charset || 'utf8mb4',
        connectTimeout: 5000,
      })
      // 会话级查询超时，后续所有语句共用
      await conn.query(`SET SESSION MAX_EXECUTION_TIME = ${timeout}`)
    } catch (err: unknown) {
      throw new QueryError(formatError(err), Date.now() - start)
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[MySQL] ${target} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)
        try {
          const [rows, fields] = await conn.query(sql)
          const duration = Date.now() - qStart

          // mysql2 对 SELECT 返回数组，对 INSERT/UPDATE 返回 ResultSetHeader
          if (!Array.isArray(rows)) {
            const header = rows as { affectedRows?: number }
            const affected = header.affectedRows ?? 0
            console.log(`[MySQL] OK affected ${affected} rows, ${duration}ms`)
            return {
              columns: [],
              rows: [],
              rowCount: affected,
              totalFetched: 0,
              truncated: false,
              duration,
              message: `影响 ${affected} 行`,
            }
          }

          const columns =
            (fields as Array<{ name: string; type: number }> | undefined)?.map((f) => ({
              name: f.name,
              dataType: mysqlTypeName(f.type),
            })) ?? []

          const totalFetched = rows.length
          const truncated = totalFetched > maxRows
          const resultRows = truncated ? rows.slice(0, maxRows) : rows

          console.log(`[MySQL] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${duration}ms`)

          return {
            columns,
            rows: resultRows as Record<string, unknown>[],
            rowCount: resultRows.length,
            totalFetched,
            truncated,
            duration,
            message: truncated ? `结果已截断，仅显示前 ${maxRows} 条，共查询到 ${totalFetched} 条` : undefined,
          }
        } catch (err: unknown) {
          const duration = Date.now() - qStart
          const message = formatError(err)
          console.log(`[MySQL] ERR ${duration}ms: ${message}`)
          throw new QueryError(message, duration)
        }
      },

      async exec(sql: string): Promise<void> {
        await conn.query(sql)
      },

      async close(): Promise<void> {
        await conn.end().catch(() => {})
      },
    }
  },
}

function formatError(err: unknown): string {
  const mysqlErr = err as { message?: string; sqlMessage?: string }
  return mysqlErr.sqlMessage || mysqlErr.message || String(err)
}
