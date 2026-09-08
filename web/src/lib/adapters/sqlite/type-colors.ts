/**
 * SQLite 数据类型颜色方案
 * 映射具体类型到统一的 7 大语义分类
 * SQLite 只有 5 种存储类型：NULL, INTEGER, REAL, TEXT, BLOB
 */

const TYPE_COLOR_MAP: Record<string, string> = {
  // 整数 — cell-int
  integer: 'text-cell-int',
  int: 'text-cell-int',
  tinyint: 'text-cell-int',
  smallint: 'text-cell-int',
  mediumint: 'text-cell-int',
  bigint: 'text-cell-int',

  // 浮点 — cell-float
  real: 'text-cell-float',
  double: 'text-cell-float',
  float: 'text-cell-float',
  numeric: 'text-cell-float',
  decimal: 'text-cell-float',

  // 文本 — cell-string
  text: 'text-cell-string',
  varchar: 'text-cell-string',
  char: 'text-cell-string',
  clob: 'text-cell-string',

  // 二进制 — muted
  blob: 'text-muted-foreground',

  // 日期时间（SQLite 用 TEXT/REAL/INTEGER 存储）— cell-datetime
  date: 'text-cell-datetime',
  datetime: 'text-cell-datetime',
  timestamp: 'text-cell-datetime',

  // 布尔 — cell-boolean
  boolean: 'text-cell-boolean',
}

export function getTypeColor(type: string): string {
  const lower = type.toLowerCase()
  if (TYPE_COLOR_MAP[lower]) return TYPE_COLOR_MAP[lower]

  const baseType = lower.replace(/\(.+\)/, '').trim()
  if (TYPE_COLOR_MAP[baseType]) return TYPE_COLOR_MAP[baseType]

  return 'text-cell-string'
}
