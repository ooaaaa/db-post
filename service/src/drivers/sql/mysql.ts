/**
 * MySQL 驱动
 */

import type { DbDriver, QueryResult } from './types.js'
import { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types.js'

interface MySQLConnectionParams {
  host: string
  port: number
  database: string
  user: string
  password?: string
  charset?: string
  ssl?: boolean
}

export const mysqlDriver: DbDriver = {
  async execute(
    connection: Record<string, unknown>,
    sql: string,
    timeout = DEFAULT_TIMEOUT,
    maxRows = DEFAULT_MAX_ROWS,
  ): Promise<QueryResult> {
    const mysql = await import('mysql2/promise')
    const params = connection as unknown as MySQLConnectionParams

    const start = Date.now()
    console.log(
      `[MySQL] ${params.user}@${params.host}:${params.port ?? 3306}/${params.database} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`,
    )

    let conn: Awaited<ReturnType<typeof mysql.createConnection>> | null = null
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

      // 设置查询超时
      await conn.query(`SET SESSION MAX_EXECUTION_TIME = ${timeout}`)

      const [rows, fields] = await conn.query(sql)
      const duration = Date.now() - start

      // mysql2 对于 SELECT 返回数组，对于 INSERT/UPDATE 返回 ResultSetHeader
      if (!Array.isArray(rows)) {
        const resultHeader = rows as { affectedRows?: number; insertId?: number }
        console.log(`[MySQL] OK affected ${resultHeader.affectedRows ?? 0} rows, ${duration}ms`)
        return {
          columns: [],
          rows: [],
          rowCount: resultHeader.affectedRows ?? 0,
          totalFetched: 0,
          truncated: false,
          duration,
          message: `影响 ${resultHeader.affectedRows ?? 0} 行`,
        }
      }

      const columns = (fields as Array<{ name: string; type: number }>)?.map((f) => ({
        name: f.name,
        dataType: String(f.type),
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
      const duration = Date.now() - start
      const mysqlErr = err as { message?: string; code?: string; sqlMessage?: string }
      const message = mysqlErr.sqlMessage || mysqlErr.message || String(err)
      console.log(`[MySQL] ERR ${duration}ms: ${message}`)
      throw new QueryError(message, duration)
    } finally {
      await conn?.end().catch(() => {})
    }
  },
}
