/**
 * SQLite 驱动
 * 使用 Node.js 22+ 内置 node:sqlite 模块，无需原生编译
 */

import { DatabaseSync } from 'node:sqlite'
import type { DbDriver, QueryResult } from './types.js'
import { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types.js'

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
    const params = connection as unknown as SQLiteConnectionParams

    const start = Date.now()
    const dbPath = params.mode === 'memory' ? ':memory:' : params.path
    console.log(`[SQLite] ${dbPath} -> ${sql.slice(0, 100)}${sql.length > 100 ? '...' : ''}`)

    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(dbPath, {
        readOnly: params.mode === 'readonly',
      })

      const stmt = db.prepare(sql)

      // 尝试作为查询语句执行；node:sqlite 没有 stmt.reader 属性，
      // 通过 stmt.get() 的行为或 SQL 前缀判断语句类型
      const sqlTrimmed = sql.trimStart().toUpperCase()
      const isQuery = sqlTrimmed.startsWith('SELECT')
        || sqlTrimmed.startsWith('WITH')
        || sqlTrimmed.startsWith('PRAGMA')
        || sqlTrimmed.startsWith('EXPLAIN')

      if (isQuery) {
        const rows = stmt.all() as Record<string, unknown>[]
        const elapsed = Date.now() - start
        const columnsMeta = stmt.columns()
        const columns = columnsMeta.map((c) => ({ name: c.name, dataType: c.type || 'TEXT' }))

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
        const changes = Number(info.changes)
        console.log(`[SQLite] OK affected ${changes} rows, ${elapsed}ms`)
        return {
          columns: [],
          rows: [],
          rowCount: changes,
          totalFetched: 0,
          truncated: false,
          duration: elapsed,
          message: `影响 ${changes} 行`,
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
