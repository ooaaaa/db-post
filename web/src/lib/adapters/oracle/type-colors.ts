/**
 * Oracle 数据类型颜色方案
 * 映射具体类型到统一的 7 大语义分类
 */

const TYPE_COLOR_MAP: Record<string, string> = {
  // 数值（Oracle 用 NUMBER 包打天下）— cell-int
  number: 'text-cell-int',
  integer: 'text-cell-int',

  // 浮点 — cell-float
  float: 'text-cell-float',
  'binary_float': 'text-cell-float',
  'binary_double': 'text-cell-float',

  // 字符串 — cell-string
  varchar2: 'text-cell-string',
  nvarchar2: 'text-cell-string',
  char: 'text-cell-string',
  nchar: 'text-cell-string',
  clob: 'text-cell-string',
  nclob: 'text-cell-string',
  long: 'text-cell-string',

  // 日期时间 — cell-datetime
  date: 'text-cell-datetime',
  timestamp: 'text-cell-datetime',
  'timestamp with time zone': 'text-cell-datetime',
  'timestamp with local time zone': 'text-cell-datetime',
  'interval year to month': 'text-cell-datetime',
  'interval day to second': 'text-cell-datetime',

  // 二进制 — muted
  blob: 'text-muted-foreground',
  raw: 'text-muted-foreground',
  'long raw': 'text-muted-foreground',
  bfile: 'text-muted-foreground',

  // JSON/XML — cell-json
  json: 'text-cell-json',
  xmltype: 'text-cell-json',

  // 空间 — cell-string
  'sdo_geometry': 'text-cell-string',

  // ROWID — cell-uuid
  rowid: 'text-cell-uuid',
  urowid: 'text-cell-uuid',
}

export function getTypeColor(type: string): string {
  const lower = type.toLowerCase()
  if (TYPE_COLOR_MAP[lower]) return TYPE_COLOR_MAP[lower]

  const baseType = lower.replace(/\(.+\)/, '').trim()
  if (TYPE_COLOR_MAP[baseType]) return TYPE_COLOR_MAP[baseType]

  // NUMBER 的各种变体
  if (lower.startsWith('number')) return 'text-cell-int'
  if (lower.startsWith('timestamp')) return 'text-cell-datetime'

  return 'text-cell-string'
}
