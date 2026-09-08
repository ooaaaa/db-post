/**
 * PostgreSQL 连接能力检测
 * 连接建立时探测版本和已装扩展，决定前端显示哪些对象类型
 */

import { executeSql } from './query'
import type { Connection } from '../store'
import type { ObjectType } from './object-types'

// 连接能力信息
export interface PostgresCapabilities {
  // 主版本号，如 16
  version: number
  // 完整版本字符串
  versionString: string
  // 已安装的扩展名列表
  installedExtensions: string[]
  // 当前连接支持展示的对象类型
  supportedObjectTypes: ObjectType[]
}

/**
 * 探测连接能力
 */
export async function detectCapabilities(connection: Connection): Promise<PostgresCapabilities> {
  // 版本 + 扩展并行查询
  const [versionResult, extResult] = await Promise.all([
    executeSql(connection, 'SHOW server_version_num'),
    executeSql(connection, 'SELECT extname FROM pg_extension ORDER BY extname'),
  ])

  // server_version_num 形如 160002，前两位/三位是主版本
  const versionNum = Number(versionResult.rows[0]?.server_version_num ?? 0)
  const version = Math.floor(versionNum / 10000)

  const installedExtensions = extResult.rows
    .map((r) => r.extname as string)
    .filter(Boolean)

  return {
    version,
    versionString: String(version),
    installedExtensions,
    supportedObjectTypes: resolveSupportedTypes(version),
  }
}

/**
 * 根据 PG 版本计算支持的对象类型
 */
function resolveSupportedTypes(version: number): ObjectType[] {
  const types: ObjectType[] = [
    'table',
    'view',
    'materialized_view', // 9.3+
    'foreign_table',
    'function',
    'trigger',
    'sequence',
    'type',
    'extension',
  ]
  // 存储过程 PROCEDURE 在 PG 11 引入
  if (version >= 11) {
    types.push('procedure')
  }
  return types
}
