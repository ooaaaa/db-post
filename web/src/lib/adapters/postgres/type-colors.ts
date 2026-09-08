/**
 * PostgreSQL 数据类型颜色方案
 * 映射具体类型到统一的 7 大语义分类
 */

// 类型到语义色 class 的映射
const TYPE_COLOR_MAP: Record<string, string> = {
  // 整数 — cell-int
  serial: 'text-cell-int',
  bigserial: 'text-cell-int',
  smallserial: 'text-cell-int',
  integer: 'text-cell-int',
  bigint: 'text-cell-int',
  smallint: 'text-cell-int',
  int: 'text-cell-int',
  int4: 'text-cell-int',
  int8: 'text-cell-int',
  int2: 'text-cell-int',

  // 浮点/精确数值 — cell-float
  decimal: 'text-cell-float',
  numeric: 'text-cell-float',
  real: 'text-cell-float',
  'double precision': 'text-cell-float',
  float4: 'text-cell-float',
  float8: 'text-cell-float',
  money: 'text-cell-float',

  // 字符串 — cell-string
  varchar: 'text-cell-string',
  'character varying': 'text-cell-string',
  text: 'text-cell-string',
  char: 'text-cell-string',
  character: 'text-cell-string',
  name: 'text-cell-string',

  // 布尔 — cell-boolean
  boolean: 'text-cell-boolean',
  bool: 'text-cell-boolean',

  // 日期时间 — cell-datetime
  timestamp: 'text-cell-datetime',
  'timestamp without time zone': 'text-cell-datetime',
  'timestamp with time zone': 'text-cell-datetime',
  timestamptz: 'text-cell-datetime',
  date: 'text-cell-datetime',
  time: 'text-cell-datetime',
  'time without time zone': 'text-cell-datetime',
  'time with time zone': 'text-cell-datetime',
  timetz: 'text-cell-datetime',
  interval: 'text-cell-datetime',

  // JSON/结构化 — cell-json
  json: 'text-cell-json',
  jsonb: 'text-cell-json',

  // 标识符 — cell-uuid
  uuid: 'text-cell-uuid',

  // 数组 — cell-json（结构化数据）
  array: 'text-cell-json',
  'ARRAY': 'text-cell-json',

  // 二进制 — 使用 muted
  bytea: 'text-muted-foreground',

  // 网络类型 — cell-string
  inet: 'text-cell-string',
  cidr: 'text-cell-string',
  macaddr: 'text-cell-string',

  // 枚举/用户自定义 — cell-string
  'USER-DEFINED': 'text-cell-string',
}

/**
 * 获取 PostgreSQL 数据类型对应的 CSS 颜色 class
 * 自动处理带括号的类型（如 varchar(50)）
 */
export function getTypeColor(type: string): string {
  const lower = type.toLowerCase()
  if (TYPE_COLOR_MAP[lower]) return TYPE_COLOR_MAP[lower]

  // 去掉括号部分再匹配
  const baseType = lower.replace(/\(.+\)/, '').trim()
  if (TYPE_COLOR_MAP[baseType]) return TYPE_COLOR_MAP[baseType]

  // 数组后缀
  if (lower.includes('[]') || lower.includes('array')) return TYPE_COLOR_MAP['array']

  return 'text-cell-string'
}

/**
 * 获取单元格值的颜色 class（基于列类型）
 */
export function getCellColor(type: string): string {
  return getTypeColor(type)
}
