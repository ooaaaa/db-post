/**
 * Oracle dbType 常量到原生类型名的映射
 * Oracle 类型名按惯例保持大写
 */

const DBTYPE_TO_NAME: Record<number, string> = {
  2001: 'VARCHAR2',
  2002: 'NUMBER',
  2003: 'LONG',
  2004: 'DATE',
  2005: 'RAW',
  2006: 'LONG RAW',
  2007: 'ROWID',
  2008: 'CHAR',
  2009: 'BINARY_FLOAT',
  2010: 'BINARY_DOUBLE',
  2011: 'CLOB',
  2012: 'BLOB',
  2013: 'BFILE',
  2014: 'TIMESTAMP',
  2015: 'TIMESTAMP WITH TIME ZONE',
  2016: 'TIMESTAMP WITH LOCAL TIME ZONE',
  2017: 'INTERVAL YEAR TO MONTH',
  2018: 'INTERVAL DAY TO SECOND',
  2019: 'UROWID',
  2020: 'CURSOR',
  2021: 'NCHAR',
  2022: 'NVARCHAR2',
  2023: 'NCLOB',
  2024: 'BOOLEAN',
  2025: 'OBJECT',
  2026: 'JSON',
  2027: 'XMLTYPE',
  2028: 'VECTOR',
}

/** 把 Oracle dbType 常量转为原生类型名，未命中返回原始值字符串 */
export function oracleTypeName(dbType: number | undefined | null): string {
  if (dbType === undefined || dbType === null) return 'UNKNOWN'
  return DBTYPE_TO_NAME[dbType] ?? String(dbType)
}
