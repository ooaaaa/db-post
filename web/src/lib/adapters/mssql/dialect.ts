/**
 * SQL Server 方言实现
 */

import type { SqlDialect } from '../types'

export const mssqlDialect: SqlDialect = {
  quoteIdentifier(name: string): string {
    return `[${name.replace(/\]/g, ']]')}]`
  },

  buildLimit(sql: string, limit: number, offset: number): string {
    const trimmed = sql.replace(/;\s*$/, '')
    // SQL Server 2012+ 使用 OFFSET-FETCH（需要 ORDER BY）
    // 如果没有 ORDER BY，用 TOP
    if (/\bORDER\s+BY\b/i.test(trimmed)) {
      return `${trimmed} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`
    }
    // 没有 ORDER BY 时在 SELECT 后面插入 TOP
    return trimmed.replace(/^(\s*SELECT\s+)/i, `$1TOP ${limit} `)
  },

  hasLimitClause(sql: string): boolean {
    const cleaned = stripLiteralsAndComments(sql)
    return /\bTOP\s+\d+/i.test(cleaned) || /\bFETCH\s+NEXT/i.test(cleaned)
  },

  buildCastToText(column: string): string {
    return `CAST(${column} AS NVARCHAR(MAX))`
  },

  buildLike(expression: string, pattern: string): string {
    return `${expression} LIKE ${pattern}`
  },

  testSql: 'SELECT 1',

  formatterDialect: 'transactsql',
  editorDialect: 'MSSQL',
  statementSeparator: ';',
}

function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}
