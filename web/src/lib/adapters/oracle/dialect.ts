/**
 * Oracle SQL 方言实现
 */

import type { SqlDialect } from '../types'

export const oracleDialect: SqlDialect = {
  quoteIdentifier(name: string): string {
    return `"${name.replace(/"/g, '""')}"`
  },

  buildLimit(sql: string, limit: number, offset: number): string {
    const trimmed = sql.replace(/;\s*$/, '')
    // Oracle 12c+ 支持 FETCH FIRST
    if (offset > 0) {
      return `${trimmed} OFFSET ${offset} ROWS FETCH FIRST ${limit} ROWS ONLY`
    }
    return `${trimmed} FETCH FIRST ${limit} ROWS ONLY`
  },

  hasLimitClause(sql: string): boolean {
    const cleaned = stripLiteralsAndComments(sql)
    return /\bFETCH\s+FIRST/i.test(cleaned) || /\bROWNUM\b/i.test(cleaned)
  },

  buildCastToText(column: string): string {
    return `TO_CHAR(${column})`
  },

  buildLike(expression: string, pattern: string): string {
    // Oracle LIKE 区分大小写，用 UPPER 包裹实现不区分
    return `UPPER(${expression}) LIKE UPPER(${pattern})`
  },

  testSql: 'SELECT 1 FROM DUAL',

  formatterDialect: 'plsql',
  editorDialect: 'PLSQL',
  statementSeparator: ';',
}

function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}
