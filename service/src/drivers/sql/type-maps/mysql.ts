/**
 * MySQL 字段类型枚举到可读类型名的映射
 * 取值对应 MySQL 协议的 column type 常量
 */

const TYPE_TO_NAME: Record<number, string> = {
  0: 'decimal',
  1: 'tinyint',
  2: 'smallint',
  3: 'int',
  4: 'float',
  5: 'double',
  6: 'null',
  7: 'timestamp',
  8: 'bigint',
  9: 'mediumint',
  10: 'date',
  11: 'time',
  12: 'datetime',
  13: 'year',
  14: 'newdate',
  15: 'varchar',
  16: 'bit',
  17: 'timestamp2',
  18: 'datetime2',
  19: 'time2',
  245: 'json',
  246: 'decimal',
  247: 'enum',
  248: 'set',
  249: 'tinyblob',
  250: 'mediumblob',
  251: 'longblob',
  252: 'blob',
  253: 'varchar',
  254: 'char',
  255: 'geometry',
}

/** 把 MySQL 字段类型枚举转为可读类型名，未命中返回原始值字符串 */
export function mysqlTypeName(type: number | undefined | null): string {
  if (type === undefined || type === null) return 'unknown'
  return TYPE_TO_NAME[type] ?? String(type)
}
