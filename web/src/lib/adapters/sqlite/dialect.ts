/**
 * SQLite SQL 方言实现
 */

import type { SqlDialect } from '../types'

export const sqliteDialect: SqlDialect = {
  quoteIdentifier(name: string): string {
    return `"${name.replace(/"/g, '""')}"`
  },

  buildLimit(sql: string, limit: number, offset: number): string {
    const trimmed = sql.replace(/;\s*$/, '')
    if (offset > 0) {
      return `${trimmed} LIMIT ${limit} OFFSET ${offset}`
    }
    return `${trimmed} LIMIT ${limit}`
  },

  hasLimitClause(sql: string): boolean {
    const cleaned = stripLiteralsAndComments(sql)
    return /\bLIMIT\s+\d+/i.test(cleaned)
  },

  buildCastToText(column: string): string {
    return `CAST(${column} AS TEXT)`
  },

  buildLike(expression: string, pattern: string): string {
    // SQLite 的 LIKE 默认区分大小写（除非编译时开启了 SQLITE_CASE_SENSITIVE_LIKE）
    return `${expression} LIKE ${pattern}`
  },

  testSql: 'SELECT 1',

  formatterDialect: 'sqlite',
  editorDialect: 'SQLite',
  statementSeparator: ';',
}

function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}
