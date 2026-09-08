/**
 * PostgreSQL SQL 方言实现
 */

import type { SqlDialect } from '../types'

export const postgresDialect: SqlDialect = {
  quoteIdentifier(name: string): string {
    return `"${name.replace(/"/g, '""')}"`
  },

  buildLimit(sql: string, limit: number, offset: number): string {
    // 去掉尾部分号
    const trimmed = sql.replace(/;\s*$/, '')
    const parts = [`${trimmed} LIMIT ${limit}`]
    if (offset > 0) {
      parts.push(`OFFSET ${offset}`)
    }
    return parts.join(' ')
  },

  hasLimitClause(sql: string): boolean {
    // 去掉字符串字面量和注释后检测
    const cleaned = stripLiteralsAndComments(sql)
    return /\bLIMIT\s+\d+/i.test(cleaned)
  },

  buildCastToText(column: string): string {
    return `${column}::text`
  },

  buildLike(expression: string, pattern: string): string {
    return `${expression} ILIKE ${pattern}`
  },

  testSql: 'SELECT 1',

  formatterDialect: 'postgresql',
  editorDialect: 'PostgreSQL',
  statementSeparator: ';',
}

/** 去掉字符串字面量和注释（用于安全检测） */
function stripLiteralsAndComments(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")       // 字符串替换为空串
    .replace(/--[^\n]*/g, '')               // 单行注释
    .replace(/\/\*[\s\S]*?\*\//g, '')       // 多行注释
}
