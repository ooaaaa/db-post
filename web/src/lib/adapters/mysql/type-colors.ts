/**
 * MySQL 数据类型颜色方案
 * 映射具体类型到统一的 7 大语义分类
 */

const TYPE_COLOR_MAP: Record<string, string> = {
  // 整数 — cell-int
  tinyint: 'text-cell-int',
  smallint: 'text-cell-int',
  mediumint: 'text-cell-int',
  int: 'text-cell-int',
  integer: 'text-cell-int',
  bigint: 'text-cell-int',

  // 浮点/精确数值 — cell-float
  float: 'text-cell-float',
  double: 'text-cell-float',
  decimal: 'text-cell-float',
  numeric: 'text-cell-float',

  // 字符串 — cell-string
  char: 'text-cell-string',
  varchar: 'text-cell-string',
  tinytext: 'text-cell-string',
  text: 'text-cell-string',
  mediumtext: 'text-cell-string',
  longtext: 'text-cell-string',

  // 布尔（MySQL 用 BIT）— cell-boolean
  bit: 'text-cell-boolean',

  // 日期时间 — cell-datetime
  date: 'text-cell-datetime',
  datetime: 'text-cell-datetime',
  timestamp: 'text-cell-datetime',
  time: 'text-cell-datetime',
  year: 'text-cell-datetime',

  // JSON — cell-json
  json: 'text-cell-json',

  // 二进制 — muted
  binary: 'text-muted-foreground',
  varbinary: 'text-muted-foreground',
  tinyblob: 'text-muted-foreground',
  blob: 'text-muted-foreground',
  mediumblob: 'text-muted-foreground',
  longblob: 'text-muted-foreground',

  // 枚举/集合 — cell-string
  enum: 'text-cell-string',
  set: 'text-cell-string',

  // 空间 — cell-string
  geometry: 'text-cell-string',
  point: 'text-cell-string',
  linestring: 'text-cell-string',
  polygon: 'text-cell-string',
}

export function getTypeColor(type: string): string {
  const lower = type.toLowerCase()
  if (TYPE_COLOR_MAP[lower]) return TYPE_COLOR_MAP[lower]

  // 去掉括号部分
  const baseType = lower.replace(/\(.+\)/, '').trim()
  if (TYPE_COLOR_MAP[baseType]) return TYPE_COLOR_MAP[baseType]

  // unsigned 变体
  const unsigned = baseType.replace(/\s+unsigned/, '').trim()
  if (TYPE_COLOR_MAP[unsigned]) return TYPE_COLOR_MAP[unsigned]

  return 'text-cell-string'
}
