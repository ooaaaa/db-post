/**
 * SQLite 驱动
 * 注意：better-sqlite3 是同步 API，这里包装为 async 保持接口统一
 */

import type { DbDriver, QueryResult } from './types'
import { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types'

interface SQLiteConnectionParams {
  path: string
  mode?: 'readonly' | 'readwrite' | 'memory'
}

export const sqliteDriver: DbDriver = {
  async execute(
    connection: Record<string, unknown>,
    sql: string,
    _timeout = DEFAULT_TIMEOUT,
    maxRows = DEFAULT_MAX_ROWS,
  ): Promise<QueryResult> {
    const Database = (await import('better-sqlite3')).default
    const params = connection as unknown as SQLiteConnectionParams

    const start = Date.now()
    const dbPath = params.mode === 'memory' ? ':memory:' : params.path
    console.log(`[SQLite] ${dbPath} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)

    let db: InstanceType<typeof Database> | null = null
    try {
      db = new Database(dbPath, {
        readonly: params.mode === 'readonly',
        timeout: 5000,
      })

      const stmt = db.prepare(sql)

      // 判断是否为返回数据的语句
      if (stmt.reader) {
        const rows = stmt.all() as Record<string, unknown>[]
        const elapsed = Date.now() - start
        const columns = stmt.columns().map((c) => ({ name: c.name, dataType: c.type || 'TEXT' }))

        const totalFetched = rows.length
        const truncated = totalFetched > maxRows
        const resultRows = truncated ? rows.slice(0, maxRows) : rows

        console.log(`[SQLite] OK ${totalFetched} rows${truncated ? ` (truncated to ${maxRows})` : ''}, ${elapsed}ms`)

        return {
          columns,
          rows: resultRows,
          rowCount: resultRows.length,
          totalFetched,
          truncated,
          duration: elapsed,
          message: truncated ? `结果已截断，仅显示前 ${maxRows} 条，共查询到 ${totalFetched} 条` : undefined,
        }
      } else {
        // DML 语句
        const info = stmt.run()
        const elapsed = Date.now() - start
        console.log(`[SQLite] OK affected ${info.changes} rows, ${elapsed}ms`)
        return {
          columns: [],
          rows: [],
          rowCount: info.changes,
          totalFetched: 0,
          truncated: false,
          duration: elapsed,
          message: `影响 ${info.changes} 行`,
        }
      }
    } catch (err: unknown) {
      const elapsed = Date.now() - start
      const message = err instanceof Error ? err.message : String(err)
      console.log(`[SQLite] ERR ${elapsed}ms: ${message}`)
      throw new QueryError(message, elapsed)
    } finally {
      db?.close()
    }
  },
}
