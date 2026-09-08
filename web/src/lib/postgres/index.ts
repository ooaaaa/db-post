/**
 * PostgreSQL 数据访问层统一出口
 */

// 底层客户端
export { postgres } from './client'

// 高层查询函数
export {
  executeSql,
  testConnection,
  fetchSchemas,
  fetchColumns,
  fetchIndexes,
  fetchDDL,
} from './query'
export type { SqlResult, ColumnInfo, IndexInfo } from './query'

// 元数据查询
export {
  fetchAllObjects,
  fetchTables,
  fetchViews,
  fetchMaterializedViews,
  fetchFunctions,
  fetchProcedures,
  fetchTriggers,
  fetchSequences,
  fetchTypes,
  fetchExtensions,
  fetchTableColumns,
  fetchTableIndexes,
  fetchTriggerDetails,
} from './metadata'

// 对象类型配置与类型定义
export type {
  ObjectType,
  ViewMode,
  SortBy,
  DbObject,
  ColumnInfo as ObjectColumnInfo,
  IndexInfo as ObjectIndexInfo,
  ConstraintInfo,
  TriggerInfo,
  SidebarState,
  ObjectTypeConfig,
} from './object-types'
export {
  DEFAULT_SIDEBAR_STATE,
  OBJECT_TYPE_CONFIGS,
  LAYERED_GROUPS,
  GROUPED_CATEGORIES,
} from './object-types'

// 数据类型配色
export { getTypeColor, getCellColor } from './type-colors'

// 连接能力检测
export { detectCapabilities } from './capabilities'
export type { PostgresCapabilities } from './capabilities'
