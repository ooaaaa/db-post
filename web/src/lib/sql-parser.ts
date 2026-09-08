/**
 * 轻量级 SQL 解析
 * 前端判定查询是否可回溯到单表，提取表名/schema
 */

/** 解析结果：可回溯到单表 */
export interface SingleTableInfo {
  /** 是否可回溯到单表 */
  resolvable: true
  /** schema 名，默认 public */
  schema: string
  /** 表名 */
  table: string
}

/** 解析结果：不可回溯 */
export interface UnresolvableInfo {
  resolvable: false
}

export type TableResolution = SingleTableInfo | UnresolvableInfo

/**
 * 解析 SQL，判定是否为单表查询
 * 支持：SELECT ... FROM [schema.]table [WHERE ...] [ORDER BY ...] [LIMIT ...]
 * 不支持：JOIN / 子查询 / UNION / 聚合函数 / 多表
 */
export function resolveTableFromSQL(sql: string): TableResolution {
  // 去掉注释和多余空白
  const cleaned = sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim()

  // 必须是 SELECT 语句
  if (!/^SELECT\b/i.test(cleaned)) {
    return { resolvable: false }
  }

  // 排除含 JOIN 的
  if (/\bJOIN\b/i.test(cleaned)) {
    return { resolvable: false }
  }

  // 排除 UNION
  if (/\bUNION\b/i.test(cleaned)) {
    return { resolvable: false }
  }

  // 提取 FROM 子句中的表名
  // 匹配: FROM ["]schema["].["]table["] 或 FROM ["]table["]
  const fromMatch = cleaned.match(
    /\bFROM\s+("?(\w+)"?\s*\.\s*)?("?(\w+)"?)(?:\s+(?:AS\s+)?(\w+))?\s*(?:WHERE|ORDER|GROUP|HAVING|LIMIT|OFFSET|;|$)/i
  )

  if (!fromMatch) {
    // 尝试更宽松的匹配（FROM 后面直接跟表名，后面没有其他关键字）
    const simpleMatch = cleaned.match(
      /\bFROM\s+("?(\w+)"?\s*\.\s*)?("?(\w+)"?)(?:\s+(?:AS\s+)?(\w+))?\s*/i
    )
    if (!simpleMatch) {
      return { resolvable: false }
    }

    // 检查是否有多个逗号分隔的表（多表查询）
    const afterFrom = cleaned.slice(cleaned.search(/\bFROM\b/i) + 4).trim()
    if (/,/.test(afterFrom.split(/\bWHERE\b|\bORDER\b|\bGROUP\b|\bLIMIT\b/i)[0])) {
      return { resolvable: false }
    }

    const schema = simpleMatch[2] || 'public'
    const table = simpleMatch[4]
    if (!table) return { resolvable: false }

    return { resolvable: true, schema, table }
  }

  // 检查是否有多个逗号分隔的表
  const afterFrom = cleaned.slice(cleaned.search(/\bFROM\b/i) + 4).trim()
  if (/,/.test(afterFrom.split(/\bWHERE\b|\bORDER\b|\bGROUP\b|\bLIMIT\b/i)[0])) {
    return { resolvable: false }
  }

  const schema = fromMatch[2] || 'public'
  const table = fromMatch[4]
  if (!table) return { resolvable: false }

  // 排除含聚合函数的（如果 SELECT 列中有 COUNT/SUM/AVG/MAX/MIN）
  const selectPart = cleaned.slice(6, cleaned.search(/\bFROM\b/i))
  if (/\b(COUNT|SUM|AVG|MAX|MIN|GROUP_CONCAT|ARRAY_AGG|STRING_AGG)\s*\(/i.test(selectPart)) {
    return { resolvable: false }
  }

  // 排除子查询
  if (/\(\s*SELECT\b/i.test(cleaned)) {
    return { resolvable: false }
  }

  return { resolvable: true, schema, table }
}
