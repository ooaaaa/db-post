/**
 * 驱动注册表
 * 所有驱动均为纯 JS 实现，无原生编译依赖
 */

import type { DbType, DbDriver } from './types.js'
export type { DbType, DbDriver, QueryResult } from './types.js'
export { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types.js'

import { postgresDriver } from './postgres.js'
import { mysqlDriver } from './mysql.js'
import { mssqlDriver } from './mssql.js'
import { sqliteDriver } from './sqlite.js'
import { oracleDriver } from './oracle.js'

const drivers: Record<string, DbDriver> = {
  postgres: postgresDriver,
  mysql: mysqlDriver,
  mssql: mssqlDriver,
  sqlite: sqliteDriver,
  oracle: oracleDriver,
}

/** 获取驱动，不存在则返回 null */
export function getDriver(dbType: string): DbDriver | null {
  return drivers[dbType] ?? null
}

/** 所有已加载的 dbType */
export function getLoadedDbTypes(): string[] {
  return Object.keys(drivers)
}

/** 所有支持的 dbType */
export const ALL_DB_TYPES: DbType[] = ['postgres', 'mysql', 'sqlite', 'mssql', 'oracle']
