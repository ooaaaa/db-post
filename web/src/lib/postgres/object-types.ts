/**
 * PostgreSQL 数据库对象类型定义与配置
 * 对象类型清单、图标、颜色、分组等静态元信息集中在此
 */

// 对象类型
export type ObjectType =
  | 'table'
  | 'view'
  | 'materialized_view'
  | 'foreign_table'
  | 'function'
  | 'procedure'
  | 'trigger'
  | 'sequence'
  | 'type'
  | 'extension'

// 视图模式
export type ViewMode = 'layered' | 'grouped' | 'flat'

// 排序方式
export type SortBy =
  | 'name-asc'
  | 'name-desc'
  | 'type'
  | 'modified'
  | 'rows-desc'
  | 'rows-asc'

// 数据库对象
export interface DbObject {
  type: ObjectType
  schema: string
  name: string
  comment?: string
  rowCount?: number
  modifiedAt?: string
  // 函数特有
  arguments?: string
  returnType?: string
  language?: string
  // 触发器特有
  tableName?: string
  event?: string
  // 序列特有
  currentValue?: number
  // 类型特有
  typeCategory?: string
}

// 字段信息
export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isForeignKey: boolean
  foreignKeyRef?: { table: string; column: string }
  isUnique: boolean
  hasIndex: boolean
  comment: string | null
  ordinalPosition: number
}

// 索引信息
export interface IndexInfo {
  name: string
  type: 'PRIMARY KEY' | 'UNIQUE' | 'btree' | 'hash' | 'gin' | 'gist' | 'brin'
  columns: string[]
  definition: string
  isUnique: boolean
}

// 约束信息
export interface ConstraintInfo {
  name: string
  type: 'PRIMARY KEY' | 'FOREIGN KEY' | 'UNIQUE' | 'CHECK' | 'EXCLUDE'
  columns: string[]
  definition?: string
  foreignTable?: string
  foreignColumns?: string[]
}

// 触发器信息
export interface TriggerInfo {
  name: string
  tableName: string
  event: string  // INSERT, UPDATE, DELETE
  timing: string // BEFORE, AFTER, INSTEAD OF
  definition: string
}

// 侧边栏状态
export interface SidebarState {
  searchKeyword: string
  filterTypes: ObjectType[]
  sortBy: SortBy
  viewMode: ViewMode
  expandedPaths: Set<string>
  autoRefresh: boolean
  refreshInterval: number
}

// 默认侧边栏状态
export const DEFAULT_SIDEBAR_STATE: Omit<SidebarState, 'expandedPaths'> & { expandedPaths: string[] } = {
  searchKeyword: '',
  filterTypes: [],
  sortBy: 'name-asc',
  viewMode: 'layered',
  expandedPaths: [],
  autoRefresh: true,
  refreshInterval: 30,
}

// 对象类型配置
export interface ObjectTypeConfig {
  type: ObjectType
  label: string
  labelPlural: string
  icon: string
  color: string
  priority: number  // 排序优先级
}

// 对象类型配置表
export const OBJECT_TYPE_CONFIGS: Record<ObjectType, ObjectTypeConfig> = {
  table: {
    type: 'table',
    label: '表',
    labelPlural: '表',
    icon: 'Table2',
    color: 'text-emerald-500',
    priority: 1,
  },
  view: {
    type: 'view',
    label: '视图',
    labelPlural: '视图',
    icon: 'Eye',
    color: 'text-teal-500',
    priority: 2,
  },
  materialized_view: {
    type: 'materialized_view',
    label: '物化视图',
    labelPlural: '物化视图',
    icon: 'BarChart3',
    color: 'text-teal-600',
    priority: 3,
  },
  foreign_table: {
    type: 'foreign_table',
    label: '外部表',
    labelPlural: '外部表',
    icon: 'Link',
    color: 'text-emerald-400',
    priority: 4,
  },
  function: {
    type: 'function',
    label: '函数',
    labelPlural: '函数',
    icon: 'Zap',
    color: 'text-lime-600',
    priority: 5,
  },
  procedure: {
    type: 'procedure',
    label: '存储过程',
    labelPlural: '存储过程',
    icon: 'ScrollText',
    color: 'text-lime-500',
    priority: 6,
  },
  trigger: {
    type: 'trigger',
    label: '触发器',
    labelPlural: '触发器',
    icon: 'Cog',
    color: 'text-amber-500',
    priority: 7,
  },
  sequence: {
    type: 'sequence',
    label: '序列',
    labelPlural: '序列',
    icon: 'Hash',
    color: 'text-green-600',
    priority: 8,
  },
  type: {
    type: 'type',
    label: '类型',
    labelPlural: '类型',
    icon: 'Tag',
    color: 'text-emerald-700',
    priority: 9,
  },
  extension: {
    type: 'extension',
    label: '扩展',
    labelPlural: '扩展',
    icon: 'Puzzle',
    color: 'text-muted-foreground',
    priority: 10,
  },
}

// 分层模式的分组
export const LAYERED_GROUPS = {
  common: ['table', 'view', 'function'] as ObjectType[],
  more: ['materialized_view', 'sequence', 'trigger', 'procedure', 'type', 'extension', 'foreign_table'] as ObjectType[],
}

// 分组模式的分组
export const GROUPED_CATEGORIES = {
  data: {
    label: '数据对象',
    types: ['table', 'view', 'materialized_view', 'foreign_table'] as ObjectType[],
  },
  code: {
    label: '代码对象',
    types: ['function', 'procedure', 'trigger'] as ObjectType[],
  },
  auxiliary: {
    label: '辅助对象',
    types: ['sequence', 'type', 'extension'] as ObjectType[],
  },
}
