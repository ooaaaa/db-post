/**
 * DataGrid - 通用结果表格
 */

'use client'

import { useState, useCallback, useRef, useMemo } from 'react'
import { Key, Link2, ArrowUpNarrowWide, ArrowDownWideNarrow, ArrowUpDown, Filter, X, Check, Loader2, Copy } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { CellValue } from './cell-value'
import { copyCellValue } from '@/lib/export'
import type { DataGridProps, SortState, SortItem, FilterState, ColumnMeta, HeaderDisplayConfig } from './types'

export function DataGrid({
  columns,
  rows,
  columnMeta,
  metaLoading,
  headerDisplayConfig,
  showConstraints = true,
  editable = false,
  onCellEdit,
  onSortChange,
  sort: externalSort,
  onFilterChange,
  filters: externalFilters,
}: DataGridProps) {
  // 表头显示配置（默认全部显示）
  const displayConfig: HeaderDisplayConfig = useMemo(
    () => headerDisplayConfig ?? { name: true, type: true, comment: true },
    [headerDisplayConfig]
  )

  // 内部排序（无外部控制时使用）
  const [internalSort, setInternalSort] = useState<SortState>([])
  const sort: SortState = useMemo(
    () => externalSort !== undefined ? (externalSort ?? []) : internalSort,
    [externalSort, internalSort]
  )

  // 内部过滤（无外部控制时使用）
  const [internalFilters, setInternalFilters] = useState<FilterState>([])
  const filters: FilterState = useMemo(
    () => externalFilters !== undefined ? (externalFilters ?? []) : internalFilters,
    [externalFilters, internalFilters]
  )

  // 当前打开的过滤输入列
  const [filteringCol, setFilteringCol] = useState<string | null>(null)
  const [filterDraft, setFilterDraft] = useState('')
  const filterInputRef = useRef<HTMLInputElement>(null)

  // 编辑状态
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; column: string } | null>(null)
  const [editDraft, setEditDraft] = useState('')

  // 构建列元数据映射
  const metaMap = useMemo(() => {
    const map = new Map<string, ColumnMeta>()
    if (columnMeta) {
      for (const m of columnMeta) map.set(m.name, m)
    }
    return map
  }, [columnMeta])

  // 获取列的排序信息
  const getSortInfo = useCallback((colName: string): { item: SortItem; index: number } | null => {
    const idx = sort.findIndex((s) => s.column === colName)
    if (idx === -1) return null
    return { item: sort[idx], index: idx }
  }, [sort])

  // 排序切换：每次点击追加排序列，再点切换方向，三次移除
  const toggleSort = useCallback((colName: string) => {
    const existing = sort.findIndex((s) => s.column === colName)
    let nextSort: SortState

    if (existing === -1) {
      nextSort = [...sort, { column: colName, direction: 'asc' }]
    } else if (sort[existing].direction === 'asc') {
      nextSort = sort.map((s, i) => i === existing ? { ...s, direction: 'desc' as const } : s)
    } else {
      nextSort = sort.filter((_, i) => i !== existing)
    }

    if (onSortChange) {
      onSortChange(nextSort.length > 0 ? nextSort : null)
    } else {
      setInternalSort(nextSort)
    }
  }, [sort, onSortChange])

  // === 过滤 ===
  const getFilterValue = useCallback((colName: string): string | null => {
    const f = filters.find((item) => item.column === colName)
    return f ? f.value : null
  }, [filters])

  const openFilter = useCallback((colName: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const existing = getFilterValue(colName)
    setFilterDraft(existing ?? '')
    setFilteringCol(colName)
    setTimeout(() => filterInputRef.current?.focus(), 0)
  }, [getFilterValue])

  const applyFilter = useCallback(() => {
    if (!filteringCol) return
    let nextFilters: FilterState

    if (filterDraft.trim()) {
      const existing = filters.findIndex((f) => f.column === filteringCol)
      if (existing !== -1) {
        nextFilters = filters.map((f, i) => i === existing ? { ...f, value: filterDraft.trim() } : f)
      } else {
        nextFilters = [...filters, { column: filteringCol, value: filterDraft.trim() }]
      }
    } else {
      nextFilters = filters.filter((f) => f.column !== filteringCol)
    }

    if (onFilterChange) {
      onFilterChange(nextFilters.length > 0 ? nextFilters : null)
    } else {
      setInternalFilters(nextFilters)
    }
    setFilteringCol(null)
  }, [filteringCol, filterDraft, filters, onFilterChange])

  const cancelFilter = useCallback(() => {
    setFilteringCol(null)
  }, [])

  // 前端排序（useMemo 避免每次渲染重算）
  const sortedRows = useMemo(() => {
    if (sort.length === 0 || onSortChange) return rows
    const sorted = [...rows]
    sorted.sort((a, b) => {
      for (const s of sort) {
        const va = a[s.column]
        const vb = b[s.column]
        if (va === vb) continue
        if (va === null) return 1
        if (vb === null) return -1
        let cmp = 0
        if (typeof va === 'number' && typeof vb === 'number') {
          cmp = va - vb
        } else {
          cmp = String(va).localeCompare(String(vb))
        }
        if (cmp !== 0) return s.direction === 'asc' ? cmp : -cmp
      }
      return 0
    })
    return sorted
  }, [rows, sort, onSortChange])

  // === 编辑（仅支持单个单元格） ===
  const startEdit = useCallback((rowIdx: number, column: string, currentValue: unknown) => {
    if (!editable) return
    setEditingCell({ rowIdx, column })
    setEditDraft(currentValue === null ? '' : String(currentValue))
  }, [editable])

  const confirmEdit = useCallback(() => {
    if (!editingCell || !onCellEdit) return
    const { rowIdx, column } = editingCell
    const oldValue = rows[rowIdx]?.[column]
    const newValue = editDraft === '' ? null : editDraft
    if (String(oldValue ?? '') !== String(newValue ?? '')) {
      onCellEdit({ rowIdx, column, oldValue, newValue })
    }
    setEditingCell(null)
  }, [editingCell, editDraft, rows, onCellEdit])

  const cancelEdit = useCallback(() => setEditingCell(null), [])

  // === 取消排序 ===
  const removeSort = useCallback((colName: string) => {
    const nextSort = sort.filter((s) => s.column !== colName)
    if (onSortChange) {
      onSortChange(nextSort.length > 0 ? nextSort : null)
    } else {
      setInternalSort(nextSort)
    }
  }, [sort, onSortChange])

  // === 取消筛选 ===
  const removeFilter = useCallback((colName: string) => {
    const nextFilters = filters.filter((f) => f.column !== colName)
    if (onFilterChange) {
      onFilterChange(nextFilters.length > 0 ? nextFilters : null)
    } else {
      setInternalFilters(nextFilters)
    }
  }, [filters, onFilterChange])

  // === 表头单元格渲染 ===
  const renderHeaderCell = useCallback((col: { name: string; dataTypeID?: number }) => {
    const meta = metaMap.get(col.name)
    const sortInfo = getSortInfo(col.name)
    const filterValue = getFilterValue(col.name)
    const isFiltering = filteringCol === col.name
    const commentText = meta?.comment ?? null
    const typeText = meta?.type ?? null

    return (
      <th
        key={col.name}
        className="px-3 py-1.5 font-medium border-b border-r border-border last:border-r-0 align-top min-w-[100px] group/th relative"
      >
        {/* 第一行：字段名 + 操作图标 */}
        <div className="flex items-center gap-1">
          {showConstraints && meta && <ConstraintIcon meta={meta} />}
          {displayConfig.name && (
            <span className={`font-mono text-xs ${meta?.isPrimaryKey ? 'font-bold' : ''} truncate`}>
              {col.name}
            </span>
          )}
          {displayConfig.name && (
            <button
              className="opacity-0 group-hover/th:opacity-100 shrink-0 p-0.5 rounded hover:bg-accent text-muted-foreground/50 hover:text-foreground transition-all"
              onClick={() => navigator.clipboard.writeText(col.name)}
              title="复制字段名"
            >
              <Copy className="h-2.5 w-2.5" />
            </button>
          )}
          {/* 仅显示注释时，把注释提上来当主标题 */}
          {!displayConfig.name && displayConfig.comment && commentText && (
            <span className="text-xs text-foreground truncate">{commentText}</span>
          )}
          {!displayConfig.name && !displayConfig.comment && (
            <span className="font-mono text-xs truncate">{col.name}</span>
          )}
          <div className="ml-auto flex items-center gap-0.5 shrink-0">
            {/* 筛选图标 */}
            {filterValue ? (
              <button
                className="inline-flex items-center p-0.5 rounded text-primary bg-primary/10 hover:bg-primary/20 transition-colors"
                onClick={(e) => { e.stopPropagation(); removeFilter(col.name) }}
                title={`已筛选: "${filterValue}"，点击取消`}
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
            <button
              className={`inline-flex items-center p-0.5 rounded transition-colors hover:bg-accent ${filterValue ? 'text-primary' : 'text-muted-foreground/30 hover:text-muted-foreground/60'}`}
              onClick={(e) => { e.stopPropagation(); openFilter(col.name, e) }}
              title={filterValue ? `已筛选: "${filterValue}"，点击修改` : '点击筛选'}
            >
              <Filter className="h-3 w-3" />
            </button>
            {/* 排序图标 */}
            {sortInfo ? (
              <button
                className="inline-flex items-center p-0.5 rounded text-primary hover:bg-primary/10 transition-colors"
                onClick={() => removeSort(col.name)}
                title="点击取消排序"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
            <SortIcon sortInfo={sortInfo} totalSorts={sort.length} onClick={() => toggleSort(col.name)} />
          </div>
        </div>
        {/* 第二行：字段类型 */}
        {displayConfig.type && typeText && (
          <div className="text-[11px] text-muted-foreground/65 font-mono mt-0.5 truncate">
            {typeText}
          </div>
        )}
        {/* 第三行：字段注释（仅在字段名显示时作为副标题展示） */}
        {displayConfig.comment && displayConfig.name && commentText && (
          <div className="flex items-center gap-0.5 mt-0.5">
            <span className="text-[11px] text-muted-foreground/70 leading-tight line-clamp-1 truncate">
              {commentText}
            </span>
            <button
              className="opacity-0 group-hover/th:opacity-100 shrink-0 p-0.5 rounded hover:bg-accent text-muted-foreground/50 hover:text-foreground transition-all"
              onClick={() => navigator.clipboard.writeText(commentText)}
              title="复制注释"
            >
              <Copy className="h-2 w-2" />
            </button>
          </div>
        )}
        {/* 筛选输入框（浮动） */}
        {isFiltering && (
          <div
            className="absolute left-0 right-0 bottom-full z-20 px-1.5 py-1 bg-popover border border-border rounded-t shadow-md flex items-center gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              ref={filterInputRef}
              type="text"
              value={filterDraft}
              onChange={(e) => setFilterDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyFilter()
                if (e.key === 'Escape') cancelFilter()
              }}
              placeholder="筛选..."
              className="flex-1 h-5 px-1.5 text-[10px] font-normal bg-background border border-border rounded outline-none focus:ring-1 focus:ring-primary/30 min-w-0"
            />
            <button
              onClick={applyFilter}
              className="h-5 w-5 inline-flex items-center justify-center rounded text-primary hover:bg-primary/10 transition-colors shrink-0"
              title="确认"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              onClick={cancelFilter}
              className="h-5 w-5 inline-flex items-center justify-center rounded text-muted-foreground hover:bg-accent transition-colors shrink-0"
              title="取消"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </th>
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaMap, getSortInfo, getFilterValue, filteringCol, filterDraft, sort.length, showConstraints, displayConfig, toggleSort, openFilter, applyFilter, cancelFilter, removeSort, removeFilter])

  // 空数据时展示表头
  if (rows.length === 0) {
    return (
      <ScrollArea className="flex-1 bg-card">
        <table className="w-full bg-card text-xs">
          <thead className="sticky top-0 z-10 bg-[var(--grid-header)]">
            <tr className="text-left text-muted-foreground">
              <th className="w-10 border-b border-r border-border bg-[var(--grid-header)] px-3 py-2 text-center font-medium">#</th>
              {columns.map(renderHeaderCell)}
            </tr>
          </thead>
        </table>
      </ScrollArea>
    )
  }

  return (
    <ScrollArea className="flex-1 bg-card">
      <table className="w-full bg-card text-xs">
        <thead className="sticky top-0 z-10 bg-[var(--grid-header)]">
          <tr className="text-left text-muted-foreground">
            <th className="w-10 border-b border-r border-border bg-[var(--grid-header)] px-3 py-2 text-center font-medium">
              #
              {metaLoading && (
                <Loader2 className="ml-1 inline h-2.5 w-2.5 animate-spin text-primary" />
              )}
            </th>
            {columns.map(renderHeaderCell)}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row, rowIdx) => (
            <tr key={rowIdx} className="group transition-colors duration-100 hover:bg-[var(--grid-hover)]">
              <td className="border-b border-r border-border bg-[var(--grid-header)] px-3 py-1.5 text-center text-muted-foreground/55 tabular-nums transition-colors group-hover:bg-[var(--grid-hover)]">
                {rowIdx + 1}
              </td>
              {columns.map((col) => {
                const v = row[col.name]
                const meta = metaMap.get(col.name)
                const isEditing = editingCell?.rowIdx === rowIdx && editingCell.column === col.name

                if (isEditing) {
                  return (
                    <td key={col.name} className="relative border-b border-r border-border p-0 last:border-r-0">
                      <input
                        autoFocus
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { e.preventDefault(); confirmEdit() }
                          if (e.key === 'Escape') cancelEdit()
                          if (e.key === 'Tab') { e.preventDefault(); confirmEdit() }
                        }}
                        onBlur={confirmEdit}
                        className="absolute inset-0 z-10 h-full w-full bg-card px-3 py-1.5 font-mono text-[11px] outline-none ring-2 ring-primary ring-inset"
                      />
                      <span className="invisible block px-3 py-1.5 font-mono text-[11px]">
                        {editDraft || '\u00A0'}
                      </span>
                    </td>
                  )
                }

                return (
                  <td
                    key={col.name}
                    className={`cursor-pointer border-b border-r border-border px-3 py-1.5 font-mono transition-colors duration-100 last:border-r-0 hover:bg-[var(--grid-cell-hover)] ${meta?.isPrimaryKey ? 'font-bold' : ''}`}
                    onClick={() => copyCellValue(v)}
                    onDoubleClick={() => startEdit(rowIdx, col.name, v)}
                    title={editable ? '双击编辑，单击复制' : '点击复制'}
                  >
                    <CellValue value={v} columnType={meta?.type} />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollArea>
  )
}


// === 排序图标 ===

function SortIcon({ sortInfo, totalSorts, onClick }: { sortInfo: { item: SortItem; index: number } | null; totalSorts: number; onClick: () => void }) {
  if (!sortInfo) {
    return (
      <TooltipProvider delay={300}>
        <Tooltip>
          <TooltipTrigger className="inline-flex cursor-pointer rounded p-0.5 hover:bg-accent transition-colors" onClick={onClick}>
            <ArrowUpDown className="h-3 w-3 shrink-0 text-muted-foreground/30" />
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[11px]">
            点击排序（可多列叠加）
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
  }

  const { item, index } = sortInfo
  const isAsc = item.direction === 'asc'
  const tooltip = isAsc ? '正序 (ASC)' : '倒序 (DESC)'
  const fullTooltip = totalSorts > 1
    ? `${tooltip} · 排序优先级 ${index + 1}`
    : tooltip

  return (
    <TooltipProvider delay={300}>
      <Tooltip>
        <TooltipTrigger className="relative inline-flex items-center shrink-0 cursor-pointer rounded p-0.5 hover:bg-accent transition-colors" onClick={onClick}>
          {isAsc ? (
            <ArrowUpNarrowWide className="h-3.5 w-3.5 text-primary" />
          ) : (
            <ArrowDownWideNarrow className="h-3.5 w-3.5 text-primary" />
          )}
          {totalSorts > 1 && (
            <span className="absolute -top-1 -right-1.5 text-[8px] font-bold text-primary leading-none">
              {index + 1}
            </span>
          )}
        </TooltipTrigger>
        <TooltipContent side="top" className="text-[11px]">
          {fullTooltip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

// === 约束图标 ===

function ConstraintIcon({ meta }: { meta: ColumnMeta }) {
  if (meta.isPrimaryKey) {
    return (
      <TooltipProvider delay={200}>
        <Tooltip>
          <TooltipTrigger>
            <Key className="h-3 w-3 shrink-0 text-primary" />
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[11px]">主键 (PRIMARY KEY)</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
  }
  if (meta.isForeignKey) {
    return (
      <TooltipProvider delay={200}>
        <Tooltip>
          <TooltipTrigger>
            <Link2 className="h-3 w-3 shrink-0 text-cell-json" />
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[11px]">外键 (FOREIGN KEY)</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
  }
  return null
}
