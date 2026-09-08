/**
 * 驱动注册表
 * SQLite 和 Oracle 为可选依赖，导入失败时跳过
 */

import type { DbType, DbDriver } from './types'
export type { DbType, DbDriver, QueryResult } from './types'
export { QueryError, DEFAULT_MAX_ROWS, DEFAULT_TIMEOUT } from './types'

import { postgresDriver } from './postgres'
import { mysqlDriver } from './mysql'
import { mssqlDriver } from './mssql'

const drivers: Record<string, DbDriver> = {
  postgres: postgresDriver,
  mysql: mysqlDriver,
  mssql: mssqlDriver,
}

// 可选驱动：SQLite（需要编译原生模块）
try {
  const { sqliteDriver } = await import('./sqlite')
  drivers.sqlite = sqliteDriver
} catch {
  console.log('[Driver] SQLite 驱动未加载（better-sqlite3 未安装或编译失败）')
}

// 可选驱动：Oracle（需要 oracledb）
try {
  const { oracleDriver } = await import('./oracle')
  drivers.oracle = oracleDriver
} catch {
  console.log('[Driver] Oracle 驱动未加载（oracledb 未安装）')
}

/** 获取驱动，不存在则返回 null */
export function getDriver(dbType: string): DbDriver | null {
  return drivers[dbType] ?? null
}

/** 所有已加载的 dbType */
export function getLoadedDbTypes(): string[] {
  return Object.keys(drivers)
}

/** 所有支持的 dbType（含可选） */
export const ALL_DB_TYPES: DbType[] = ['postgres', 'mysql', 'sqlite', 'mssql', 'oracle']
