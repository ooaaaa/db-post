/**
 * DataGrid 类型定义
 */

/** 列元数据（可选注入，用于增强展示） */
export interface ColumnMeta {
  name: string
  type?: string
  nullable?: boolean
  isPrimaryKey?: boolean
  isForeignKey?: boolean
  comment?: string | null
  defaultValue?: string | null
}

/** 单列排序 */
export interface SortItem {
  column: string
  direction: 'asc' | 'desc'
}

/** 排序状态（支持多列） */
export type SortState = SortItem[]

/** 单列过滤 */
export interface FilterItem {
  column: string
  value: string
}

/** 过滤状态（支持多列） */
export type FilterState = FilterItem[]

/** 表头显示配置（多选） */
export interface HeaderDisplayConfig {
  name: boolean
  type: boolean
  comment: boolean
}

/** 表头显示模式（保留旧类型兼容） */
export type HeaderDisplay = 'both' | 'name' | 'comment'

/** 暂存修改 */
export interface PendingChange {
  rowIdx: number
  column: string
  oldValue: unknown
  newValue: unknown
}

/** DataGrid Props */
export interface DataGridProps {
  /** 列定义（至少要有 name） */
  columns: Array<{ name: string; dataTypeID?: number }>
  /** 行数据 */
  rows: Record<string, unknown>[]
  /** 列元数据（异步加载后注入，可选） */
  columnMeta?: ColumnMeta[]
  /** 元数据加载中 */
  metaLoading?: boolean
  /** 表头显示模式（已废弃，使用 headerDisplayConfig） */
  headerDisplay?: HeaderDisplay
  /** 表头显示配置（多选：字段名/类型/注释） */
  headerDisplayConfig?: HeaderDisplayConfig
  /** 是否显示约束图标 */
  showConstraints?: boolean
  /** 是否可编辑（需要 columnMeta 有主键信息） */
  editable?: boolean
  /** 编辑回调：暂存修改 */
  onCellEdit?: (change: PendingChange) => void
  /** 排序变更回调（如果提供则排序由外部控制） */
  onSortChange?: (sort: SortState | null) => void
  /** 外部控制的排序状态 */
  sort?: SortState | null
  /** 过滤变更回调（如果提供则过滤由外部控制） */
  onFilterChange?: (filters: FilterState | null) => void
  /** 外部控制的过滤状态 */
  filters?: FilterState | null
  /** 是否截断（保留 props 接口，未来供分页等使用） */
  truncated?: boolean
  /** 总获取数 */
  totalFetched?: number
}
