/**
 * SQL Server 列类型到可读类型名的映射
 * mssql 的 recordset.columns[].type 是类型构造函数，需要取其名称并归一化
 */

/** 构造函数名到标准类型名的修正表，未列出的按小写处理 */
const NAME_FIXES: Record<string, string> = {
  varchar: 'varchar',
  nvarchar: 'nvarchar',
  char: 'char',
  nchar: 'nchar',
  text: 'text',
  ntext: 'ntext',
  int: 'int',
  bigint: 'bigint',
  smallint: 'smallint',
  tinyint: 'tinyint',
  bit: 'bit',
  decimal: 'decimal',
  numeric: 'numeric',
  float: 'float',
  real: 'real',
  money: 'money',
  smallmoney: 'smallmoney',
  datetime: 'datetime',
  datetime2: 'datetime2',
  smalldatetime: 'smalldatetime',
  datetimeoffset: 'datetimeoffset',
  date: 'date',
  time: 'time',
  uniqueidentifier: 'uniqueidentifier',
  binary: 'binary',
  varbinary: 'varbinary',
  image: 'image',
  xml: 'xml',
  udt: 'udt',
  geography: 'geography',
  geometry: 'geometry',
  variant: 'sql_variant',
  tvp: 'tvp',
}

/**
 * 从 mssql 列类型中提取可读类型名
 * 输入可能是构造函数、字符串或 undefined
 */
export function mssqlTypeName(type: unknown): string {
  if (type === undefined || type === null) return 'unknown'

  let raw: string
  if (typeof type === 'function') {
    raw = (type as { name?: string }).name ?? String(type)
  } else if (typeof type === 'string') {
    raw = type
  } else if (typeof type === 'object' && typeof (type as { name?: unknown }).name === 'string') {
    raw = (type as { name: string }).name
  } else {
    raw = String(type)
  }

  // 兼容 "[Function: VarChar]" 这类被字符串化的形式
  const fnMatch = /^\[Function:\s*(\w+)\]$/.exec(raw)
  if (fnMatch) raw = fnMatch[1]

  const key = raw.toLowerCase()
  return NAME_FIXES[key] ?? key
}
