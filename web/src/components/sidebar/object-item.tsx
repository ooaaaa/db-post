/**
 * 单个数据库对象项组件
 * 支持展开（表/视图展开显示字段）
 */

'use client'

import { useEffect, useRef } from 'react'
import { ChevronRight, ChevronDown } from 'lucide-react'
import { ObjectIcon } from './icons'
import { ColumnList } from './column-list'
import type { DbObject } from '@/lib/postgres/object-types'
import type { Connection } from '@/lib/store'

interface ObjectItemProps {
  object: DbObject
  connection: Connection
  expanded: boolean
  onToggle: () => void
  onDoubleClick?: () => void
  onViewStructure?: () => void
  searchKeyword?: string
  selected?: boolean
}

// 可展开的对象类型（有字段的）
const EXPANDABLE_TYPES = new Set(['table', 'view', 'materialized_view', 'foreign_table'])

export function ObjectItem({
  object,
  connection,
  expanded,
  onToggle,
  onDoubleClick,
  onViewStructure,
  searchKeyword,
  selected = false,
}: ObjectItemProps) {
  const rowRef = useRef<HTMLDivElement>(null)
  const isExpandable = EXPANDABLE_TYPES.has(object.type)

  useEffect(() => {
    if (!selected) return
    rowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!onViewStructure) return
    e.preventDefault()
    onViewStructure()
  }

  return (
    <div>
      {/* 对象行 */}
      <div
        ref={rowRef}
        aria-current={selected ? 'location' : undefined}
        className={`group flex items-center gap-1 px-2 py-1 cursor-pointer rounded-sm mx-1 transition-colors ${
          selected
            ? 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/20'
            : 'hover:bg-accent'
        }`}
        onClick={() => isExpandable && onToggle()}
        onDoubleClick={onDoubleClick}
        onContextMenu={handleContextMenu}
      >
        {/* 展开箭头 */}
        <div className="w-3 flex items-center justify-center shrink-0">
          {isExpandable && (
            expanded
              ? <ChevronDown className="h-3 w-3 text-muted-foreground" />
              : <ChevronRight className="h-3 w-3 text-muted-foreground" />
          )}
        </div>

        {/* 类型图标 */}
        <ObjectIcon type={object.type} />

        {/* 名称 */}
        <span className="truncate flex-1 text-[11px]">
          <HighlightText text={object.name} keyword={searchKeyword} />
        </span>

        {/* 附加信息 */}
        <span className="text-[10px] text-muted-foreground shrink-0">
          {object.type === 'table' && object.rowCount !== undefined && (
            formatRowCount(object.rowCount)
          )}
          {object.type === 'function' && object.language && (
            <span className="opacity-60">{object.language}</span>
          )}
          {object.type === 'trigger' && object.event && (
            <span className="opacity-60 text-[9px]">{object.event}</span>
          )}
        </span>
      </div>

      {/* 展开内容：字段列表 */}
      {expanded && isExpandable && (
        <div className="pl-5">
          <ColumnList
            connection={connection}
            tableName={object.name}
            schema={object.schema}
            searchKeyword={searchKeyword}
          />
        </div>
      )}
    </div>
  )
}

// 格式化行数
function formatRowCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`
  return String(count)
}

// 搜索高亮
function HighlightText({ text, keyword }: { text: string; keyword?: string }) {
  if (!keyword) return <>{text}</>

  const lower = text.toLowerCase()
  const kw = keyword.toLowerCase()
  const idx = lower.indexOf(kw)

  if (idx === -1) return <>{text}</>

  return (
    <>
      {text.slice(0, idx)}
      <span className="bg-primary/15 text-primary rounded-sm px-0.5">
        {text.slice(idx, idx + keyword.length)}
      </span>
      {text.slice(idx + keyword.length)}
    </>
  )
}
