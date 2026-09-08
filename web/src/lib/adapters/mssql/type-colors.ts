/**
 * SQL Server 数据类型颜色方案
 * 映射具体类型到统一的 7 大语义分类
 */

const TYPE_COLOR_MAP: Record<string, string> = {
  // 整数 — cell-int
  tinyint: 'text-cell-int',
  smallint: 'text-cell-int',
  int: 'text-cell-int',
  bigint: 'text-cell-int',

  // 浮点 — cell-float
  float: 'text-cell-float',
  real: 'text-cell-float',
  decimal: 'text-cell-float',
  numeric: 'text-cell-float',
  money: 'text-cell-float',
  smallmoney: 'text-cell-float',

  // 字符串 — cell-string
  char: 'text-cell-string',
  varchar: 'text-cell-string',
  nchar: 'text-cell-string',
  nvarchar: 'text-cell-string',
  text: 'text-cell-string',
  ntext: 'text-cell-string',

  // 布尔 — cell-boolean
  bit: 'text-cell-boolean',

  // 日期时间 — cell-datetime
  date: 'text-cell-datetime',
  time: 'text-cell-datetime',
  datetime: 'text-cell-datetime',
  datetime2: 'text-cell-datetime',
  datetimeoffset: 'text-cell-datetime',
  smalldatetime: 'text-cell-datetime',

  // 二进制 — muted
  binary: 'text-muted-foreground',
  varbinary: 'text-muted-foreground',
  image: 'text-muted-foreground',

  // UUID — cell-uuid
  uniqueidentifier: 'text-cell-uuid',

  // XML — cell-json
  xml: 'text-cell-json',

  // 空间 — cell-string
  geography: 'text-cell-string',
  geometry: 'text-cell-string',
}

export function getTypeColor(type: string): string {
  const lower = type.toLowerCase()
  if (TYPE_COLOR_MAP[lower]) return TYPE_COLOR_MAP[lower]

  const baseType = lower.replace(/\(.+\)/, '').trim()
  if (TYPE_COLOR_MAP[baseType]) return TYPE_COLOR_MAP[baseType]

  return 'text-cell-string'
}
