/**
 * Adapter 注册表
 * 根据 dbType 获取对应的 DatabaseAdapter 实例
 */

import type { DbType, DatabaseAdapter } from './types'

const adapters = new Map<DbType, DatabaseAdapter>()

/** 注册 adapter */
export function registerAdapter(adapter: DatabaseAdapter): void {
  adapters.set(adapter.dbType, adapter)
}

/** 获取指定 dbType 的 adapter */
export function getAdapter(dbType: DbType): DatabaseAdapter {
  const adapter = adapters.get(dbType)
  if (!adapter) {
    throw new Error(`不支持的数据库类型: ${dbType}`)
  }
  return adapter
}

/** 获取所有已注册的 dbType */
export function getRegisteredDbTypes(): DbType[] {
  return Array.from(adapters.keys())
}
