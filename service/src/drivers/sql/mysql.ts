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
        ssl: params.ssl ? { rejectUnauthorized: false } : undefined,
        connectTimeout: 5000,
      })
      // 会话级查询超时：MySQL 与 MariaDB 语法不同，逐个尝试
      await applySessionTimeout(conn, timeout)
    } catch (err: unknown) {
      throw new QueryError(formatError(err), Date.now() - start)
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[MySQL] ${target} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)
        try {
          // 除服务端会话超时外，再加客户端超时兜底
          const [rows, fields] = await conn.query({ sql, timeout })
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

/**
 * 会话级超时语句，按 MySQL、MariaDB 顺序尝试
 * MySQL 用 MAX_EXECUTION_TIME（毫秒），MariaDB 用 max_statement_time（秒）
 */
export function sessionTimeoutStatements(timeout: number): string[] {
  return [
    `SET SESSION MAX_EXECUTION_TIME = ${timeout}`,
    `SET SESSION max_statement_time = ${(timeout / 1000).toFixed(3)}`,
  ]
}

interface SessionQueryable {
  query(sql: string): Promise<unknown>
}

/**
 * 设置会话级查询超时
 * 两种语法都失败时不阻断连接：旧版本 MySQL 由客户端 query timeout 兜底
 */
export async function applySessionTimeout(conn: SessionQueryable, timeout: number): Promise<void> {
  for (const sql of sessionTimeoutStatements(timeout)) {
    try {
      await conn.query(sql)
      return
    } catch {
      // 当前方言不支持，继续尝试下一种
    }
  }
}
