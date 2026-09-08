/**
 * MySQL SQL 方言实现
 */

import type { SqlDialect } from '../types'

export const mysqlDialect: SqlDialect = {
  quoteIdentifier(name: string): string {
    return `\`${name.replace(/`/g, '``')}\``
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
    return `CAST(${column} AS CHAR)`
  },

  buildLike(expression: string, pattern: string): string {
    // MySQL 的 LIKE 默认不区分大小写（取决于 collation），不需要 ILIKE
    return `${expression} LIKE ${pattern}`
  },

  testSql: 'SELECT 1',

  formatterDialect: 'mysql',
  editorDialect: 'MySQL',
  statementSeparator: ';',
}

function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}
