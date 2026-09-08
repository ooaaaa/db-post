/**
 * 轻量 SQL 改写工具
 * 用于在已有 SELECT 语句基础上替换/追加 ORDER BY 子句和 WHERE 过滤
 * 支持多列排序和多列模糊搜索
 *
 * 通过 SqlDialect 参数适配不同数据库方言
 */

import type { SqlDialect } from './adapters/types'

export interface OrderByClause {
  column: string
  direction: 'asc' | 'desc'
}

/** 过滤条件 */
export interface WhereClause {
  column: string
  value: string
}

// 占位符号（Unicode 私有区字符，正常 SQL 中不会出现）
const PH_START = '\uE000'
const PH_END = '\uE001'

/** 替换字符串字面量为占位符 */
function hideLiterals(sql: string): { placeheld: string; literals: string[] } {
  const literals: string[] = []
  const placeheld = sql.replace(/'(?:[^']|'')*'/g, (m) => {
    literals.push(m)
    return `${PH_START}${literals.length - 1}${PH_END}`
  })
  return { placeheld, literals }
}

/** 还原占位符为字符串字面量 */
function restoreLiterals(s: string, literals: string[]): string {
  const re = new RegExp(`${PH_START}(\\d+)${PH_END}`, 'g')
  return s.replace(re, (_, i) => literals[Number(i)])
}

/**
 * 设置或替换 SQL 的 ORDER BY 子句（支持多列）
 * @param dialect - SQL 方言，用于标识符引号
 */
export function setOrderBy(sql: string, orders: OrderByClause[] | null, dialect: SqlDialect): string {
  const { placeheld, literals } = hideLiterals(sql)

  // 拆出尾部的 LIMIT / OFFSET / FETCH 段
  const limitMatch = placeheld.match(/\s+(?:LIMIT\s+\d+(?:\s+OFFSET\s+\d+)?|OFFSET\s+\d+\s+ROWS\s+FETCH\s+NEXT\s+\d+\s+ROWS\s+ONLY)\s*;?\s*$/i)
  let head = placeheld
  let tail = ''
  if (limitMatch) {
    head = placeheld.slice(0, limitMatch.index)
    tail = limitMatch[0]
  }

  // 去掉 head 末尾的分号
  head = head.replace(/;?\s*$/, '')

  // 移除原有 ORDER BY
  head = head.replace(/\s+ORDER\s+BY\s+[\s\S]+$/i, '')

  // 追加新的 ORDER BY
  if (orders && orders.length > 0) {
    const clause = orders
      .map((o) => `${dialect.quoteIdentifier(o.column)} ${o.direction.toUpperCase()}`)
      .join(', ')
    head = `${head.trimEnd()} ORDER BY ${clause}`
  }

  return restoreLiterals(head + tail, literals)
}


/**
 * 提取 SQL 中现有的 ORDER BY（支持多列）
 */
export function parseOrderBy(sql: string): OrderByClause[] {
  // 去掉字符串字面量
  const cleaned = sql.replace(/'(?:[^']|'')*'/g, '')
  // 匹配 ORDER BY ... 直到 LIMIT/OFFSET/FETCH/分号/结尾
  const match = cleaned.match(
    /\bORDER\s+BY\s+([\s\S]+?)(?=\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|;|$)/i
  )
  if (!match) return []

  const clauseStr = match[1].trim()
  const parts = clauseStr.split(',')
  const result: OrderByClause[] = []

  for (const part of parts) {
    // 支持各种引号：双引号、反引号、方括号
    const colMatch = part.trim().match(/^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|(\w+))(?:\s+(ASC|DESC))?$/i)
    if (colMatch) {
      const column = colMatch[1] || colMatch[2] || colMatch[3] || colMatch[4]
      const direction = (colMatch[5]?.toLowerCase() === 'desc' ? 'desc' : 'asc') as 'asc' | 'desc'
      result.push({ column, direction })
    }
  }

  return result
}


/**
 * 设置或替换 SQL 的 WHERE 过滤条件（模糊搜索）
 * @param dialect - SQL 方言，用于 LIKE/ILIKE 和类型转换
 */
export function setFilter(sql: string, filters: WhereClause[] | null, dialect: SqlDialect): string {
  // 移除旧的自动过滤条件（兼容各种 cast 格式和错误的双引号格式）
  let cleaned = sql.replace(
    /\s+AND\s+(?:"?\w+"?::text\s+ILIKE|CAST\s*\([^)]+\)\s+LIKE|TO_CHAR\s*\([^)]+\)\s+LIKE)\s+'[^']*'/gi,
    ''
  )
  cleaned = cleaned.replace(
    /\s+AND\s+(?:"?\w+"?::text\s+ILIKE|CAST\s*\([^)]+\)\s+LIKE|TO_CHAR\s*\([^)]+\)\s+LIKE)\s+''[^']*''/gi,
    ''
  )
  cleaned = cleaned.replace(
    /\s+WHERE\s+(?:"?\w+"?::text\s+ILIKE|CAST\s*\([^)]+\)\s+LIKE|TO_CHAR\s*\([^)]+\)\s+LIKE)\s+'[^']*'/gi,
    ''
  )
  cleaned = cleaned.replace(
    /\s+WHERE\s+(?:"?\w+"?::text\s+ILIKE|CAST\s*\([^)]+\)\s+LIKE|TO_CHAR\s*\([^)]+\)\s+LIKE)\s+''[^']*''/gi,
    ''
  )
  // 清理可能遗留的空 WHERE（WHERE 后直接跟 ORDER BY/LIMIT/结尾等）
  cleaned = cleaned.replace(/\s+WHERE\s+(?=ORDER\s+BY|GROUP\s+BY|HAVING|LIMIT|OFFSET|FETCH|;|\s*$)/i, ' ')
  // 清理 "where" 后只剩空白的情况
  cleaned = cleaned.replace(/\s+WHERE\s*$/i, '')

  if (!filters || filters.length === 0) {
    return cleaned
  }

  // 构建过滤条件
  const filterParts = filters.map((f) => {
    const escaped = f.value.replace(/'/g, "''")
    const castExpr = dialect.buildCastToText(dialect.quoteIdentifier(f.column))
    return dialect.buildLike(castExpr, `'%${escaped}%'`)
  })

  // 找到插入位置：在 ORDER BY / LIMIT / GROUP BY / HAVING / FETCH 之前
  const { placeheld, literals } = hideLiterals(cleaned)

  const insertBeforeMatch = placeheld.match(
    /\s+(?:ORDER\s+BY|GROUP\s+BY|HAVING|LIMIT|OFFSET|FETCH)\b/i
  )

  // 判断是否已有 WHERE
  const beforePart = insertBeforeMatch
    ? placeheld.slice(0, insertBeforeMatch.index)
    : placeheld.replace(/;\s*$/, '')
  const hasWhere = /\bWHERE\b/i.test(beforePart)
  const connector = hasWhere ? ' AND ' : ' WHERE '
  const filterStr = connector + filterParts.join(' AND ')

  let result: string
  if (insertBeforeMatch) {
    const pos = insertBeforeMatch.index!
    result = placeheld.slice(0, pos) + filterStr + placeheld.slice(pos)
  } else {
    const noSemicolon = placeheld.replace(/;\s*$/, '')
    result = noSemicolon + filterStr
  }

  return restoreLiterals(result, literals)
}


/**
 * 解析 SQL 中的模糊搜索过滤条件
 * 兼容各种方言：::text ILIKE / CAST(...) LIKE / TO_CHAR(...) LIKE
 */
export function parseFilter(sql: string): WhereClause[] {
  const results: WhereClause[] = []

  // PG 格式："col"::text ILIKE '%value%'
  const pgRegex = /"(\w+)"::text\s+ILIKE\s+'%([^']*)%'/gi
  let match: RegExpExecArray | null
  while ((match = pgRegex.exec(sql)) !== null) {
    results.push({ column: match[1], value: match[2].replace(/''/g, "'") })
  }
  if (results.length > 0) return results

  // MySQL 格式：CAST(`col` AS CHAR) LIKE '%value%'
  const mysqlRegex = /CAST\s*\(\s*`(\w+)`\s+AS\s+CHAR\)\s+LIKE\s+'%([^']*)%'/gi
  while ((match = mysqlRegex.exec(sql)) !== null) {
    results.push({ column: match[1], value: match[2].replace(/''/g, "'") })
  }
  if (results.length > 0) return results

  // MSSQL 格式：CAST([col] AS NVARCHAR(MAX)) LIKE '%value%'
  const mssqlRegex = /CAST\s*\(\s*\[(\w+)\]\s+AS\s+NVARCHAR\(MAX\)\)\s+LIKE\s+'%([^']*)%'/gi
  while ((match = mssqlRegex.exec(sql)) !== null) {
    results.push({ column: match[1], value: match[2].replace(/''/g, "'") })
  }

  return results
}
