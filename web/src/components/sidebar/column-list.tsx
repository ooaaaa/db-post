/**
 * 字段列表组件
 * 展示表/视图的字段信息，包含主键、外键、索引等图标
 */

'use client'

import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { PrimaryKeyIcon, ForeignKeyIcon, UniqueIcon, IndexIcon } from './icons'
import { fetchTableColumns } from '@/lib/postgres'
import type { Connection } from '@/lib/store'
import type { ColumnInfo } from '@/lib/postgres/object-types'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface ColumnListProps {
  connection: Connection
  tableName: string
  schema: string
  searchKeyword?: string
}

export function ColumnList({ connection, tableName, schema, searchKeyword }: ColumnListProps) {
  const [columns, setColumns] = useState<ColumnInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    fetchTableColumns(connection, tableName, schema)
      .then((cols) => {
        if (!cancelled) {
          setColumns(cols)
          setLoading(false)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || '加载失败')
          setLoading(false)
        }
      })

    return () => { cancelled = true }
  }, [connection, tableName, schema])

  if (loading) {
    return (
      <div className="flex items-center gap-1.5 px-2 py-1 text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        <span>加载字段...</span>
      </div>
    )
  }

  if (error) {
    return <div className="px-2 py-1 text-destructive text-[10px]">{error}</div>
  }

  if (columns.length === 0) {
    return <div className="px-2 py-1 text-muted-foreground">(无字段)</div>
  }

  // 搜索过滤
  const filtered = searchKeyword
    ? columns.filter((c) => c.name.toLowerCase().includes(searchKeyword.toLowerCase()))
    : columns

  return (
    <TooltipProvider delay={300}>
      <div className="py-0.5">
        {filtered.map((col) => (
          <div
            key={col.name}
            className="flex items-center gap-1 px-2 py-0.5 hover:bg-accent/50 rounded-sm mx-1 group"
          >
            {/* 字段属性图标 */}
            <div className="w-4 flex items-center justify-center shrink-0">
              {col.isPrimaryKey && <PrimaryKeyIcon />}
              {col.isForeignKey && !col.isPrimaryKey && <ForeignKeyIcon />}
              {col.isUnique && !col.isPrimaryKey && !col.isForeignKey && <UniqueIcon />}
              {col.hasIndex && !col.isPrimaryKey && !col.isForeignKey && !col.isUnique && <IndexIcon />}
            </div>

            {/* 字段名 */}
            <Tooltip>
              <TooltipTrigger
                className="truncate flex-1 text-[11px] text-left"
              >
                <HighlightText text={col.name} keyword={searchKeyword} />
              </TooltipTrigger>
              <TooltipContent side="right" className="text-xs max-w-64">
                <div className="space-y-1">
                  <div className="font-medium">{col.name}</div>
                  <div className="text-muted-foreground">{col.type}{col.nullable ? '' : ' NOT NULL'}</div>
                  {col.defaultValue && <div>默认: {col.defaultValue}</div>}
                  {col.isPrimaryKey && <div className="text-amber-600">主键</div>}
                  {col.isForeignKey && col.foreignKeyRef && (
                    <div className="text-teal-600">外键 → {col.foreignKeyRef.table}.{col.foreignKeyRef.column}</div>
                  )}
                  {col.comment && <div className="text-muted-foreground italic">{col.comment}</div>}
                </div>
              </TooltipContent>
            </Tooltip>

            {/* 类型 */}
            <span className="text-[10px] text-muted-foreground shrink-0 hidden group-hover:inline">
              {col.type}
            </span>
          </div>
        ))}
      </div>
    </TooltipProvider>
  )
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
