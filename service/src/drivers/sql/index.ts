/**
 * 驱动注册表
 * 所有驱动均为纯 JS 实现，无原生编译依赖
 */

import type { DbType, DbDriver } from './types'
export type { DbType, DbDriver, QueryResult } from './types'
export { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types'

import { postgresDriver } from './postgres'
import { mysqlDriver } from './mysql'
import { mssqlDriver } from './mssql'
import { sqliteDriver } from './sqlite'
import { oracleDriver } from './oracle'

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
