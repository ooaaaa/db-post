/**
 * SQLite 驱动
 * 使用 Node.js 22+ 内置 node:sqlite 模块，无需原生编译
 */

import { DatabaseSync } from 'node:sqlite'
import type { DbDriver, QueryResult, SqlSession, SqlDialect } from './types.js'
import { QueryError } from './types.js'

interface SQLiteConnectionParams {
  path: string
  mode?: 'readonly' | 'readwrite' | 'memory'
}

const dialect: SqlDialect = {
  pingSql: 'SELECT sqlite_version() AS server_version',
  beginSql: 'BEGIN',
  commitSql: 'COMMIT',
  rollbackSql: 'ROLLBACK',
  supportsTransaction: true,
}

/**
 * 判断语句是否返回结果集。
 * node:sqlite 无 stmt.reader 属性，改用 stmt.columns() 的列数判断，
 * 这样 INSERT/UPDATE/DELETE ... RETURNING 也能正确识别为返回结果集。
 */
function hasResultColumns(stmt: { columns: () => unknown[] }): boolean {
  return stmt.columns().length > 0
}

/** 将 BigInt 与二进制列转成可 JSON 序列化的值 */
function normalizeValue(value: unknown): unknown {
  if (typeof value === 'bigint') {
    // 超出安全整数范围时保留精度，用字符串表达
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value.toString()
  }
  if (value instanceof Uint8Array) {
    return { type: 'Buffer', encoding: 'base64', data: Buffer.from(value).toString('base64') }
  }
  return value
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    out[key] = normalizeValue(value)
  }
  return out
}

export const sqliteDriver: DbDriver = {
  dialect,

  async openSession(connection: Record<string, unknown>): Promise<SqlSession> {
    const params = connection as unknown as SQLiteConnectionParams
    const dbPath = params.mode === 'memory' ? ':memory:' : params.path

    const start = Date.now()
    let db: DatabaseSync
    try {
      db = new DatabaseSync(dbPath, { readOnly: params.mode === 'readonly' })
    } catch (err: unknown) {
      throw new QueryError(err instanceof Error ? err.message : String(err), Date.now() - start)
    }

    return {
      async query(sql: string, maxRows: number): Promise<QueryResult> {
        const qStart = Date.now()
        console.log(`[SQLite] ${dbPath} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)
        try {
          const stmt = db.prepare(sql)
          // 大整数读为 BigInt，避免超出 JS 安全范围时 stmt.all() 直接抛错
          stmt.setReadBigInts(true)

          if (hasResultColumns(stmt)) {
            const rows = (stmt.all() as Record<string, unknown>[]).map(normalizeRow)
            const duration = Date.now() - qStart
            const columns = stmt.columns().map((col) => ({ name: col.name, dataType: col.type || 'TEXT' }))

            const totalFetched = rows.length
            const truncated = totalFetched > maxRows
            const resultRows = truncated ? rows.slice(0, maxRows) : rows

            console.log(
              `[SQLite] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${duration}ms`,
            )

            return {
              columns,
              rows: resultRows,
              rowCount: resultRows.length,
              totalFetched,
              truncated,
              duration,
              message: truncated ? `结果已截断，仅显示前 ${maxRows} 条，共查询到 ${totalFetched} 条` : undefined,
            }
          }

          const info = stmt.run()
          const duration = Date.now() - qStart
          const changes = Number(info.changes)
          console.log(`[SQLite] OK affected ${changes} rows, ${duration}ms`)
          return {
            columns: [],
            rows: [],
            rowCount: changes,
            totalFetched: 0,
            truncated: false,
            duration,
            message: `影响 ${changes} 行`,
          }
        } catch (err: unknown) {
          const duration = Date.now() - qStart
          const message = err instanceof Error ? err.message : String(err)
          console.log(`[SQLite] ERR ${duration}ms: ${message}`)
          throw new QueryError(message, duration)
        }
      },

      async exec(sql: string): Promise<void> {
        db.exec(sql)
      },

      async close(): Promise<void> {
        try {
          db.close()
        } catch {
          // 已关闭时忽略
        }
      },
    }
  },
}
