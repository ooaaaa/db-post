/**
 * 历史面板 - 左侧面板的历史视图
 * 展示查询历史列表，支持搜索、筛选、回看结果
 */

'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  Search, X, CheckCircle, AlertCircle, Loader2, Clock, Trash2,
} from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ConfirmPopover } from '@/components/ui/confirm-popover'
import {
  getQueryHistory,
  clearQueryHistory,
  deleteQueryRecord,
  type QueryRecord,
} from '@/lib/storage/history-db'
import type { Connection } from '@/lib/store'

interface HistoryPanelProps {
  connections: Connection[]
  /** 选中一条历史时回调，将 SQL 填入编辑器 */
  onSelect: (sql: string) => void
  /** 查看结果（如果有 resultId） */
  onViewResult?: (record: QueryRecord) => void
}

export function HistoryPanel({ connections, onSelect, onViewResult }: HistoryPanelProps) {
  const [records, setRecords] = useState<QueryRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')
  const [filterConnId, setFilterConnId] = useState('')

  const loadRecords = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getQueryHistory({
        connId: filterConnId || undefined,
        keyword: keyword || undefined,
        limit: 200,
      })
      setRecords(data)
    } finally {
      setLoading(false)
    }
  }, [keyword, filterConnId])

  useEffect(() => { loadRecords() }, [loadRecords])

  const handleClear = async () => {
    await clearQueryHistory()
    setRecords([])
  }

  const handleDelete = async (id: string) => {
    await deleteQueryRecord(id)
    setRecords((prev) => prev.filter((r) => r.id !== id))
  }

  const formatTime = (ts: number) => {
    const d = new Date(ts)
    const now = new Date()
    const isToday = d.toDateString() === now.toDateString()
    if (isToday) return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  const getConnName = (connId: string) => {
    return connections.find((c) => c.id === connId)?.name || '未知连接'
  }

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="px-3 py-2 border-b border-border shrink-0">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-medium text-muted-foreground">查询历史</span>
          <ConfirmPopover message="确定清空所有查询历史？" onConfirm={handleClear} destructive>
            <button className="text-[10px] text-muted-foreground hover:text-destructive transition-colors">
              清空
            </button>
          </ConfirmPopover>
        </div>

        {/* 搜索 */}
        <div className="relative mb-1.5">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索 SQL..."
            className="w-full h-6 pl-7 pr-6 text-[11px] bg-background border border-border rounded focus:border-primary focus:outline-none"
          />
          {keyword && (
            <button
              onClick={() => setKeyword('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* 连接筛选 */}
        {connections.length > 1 && (
          <select
            value={filterConnId}
            onChange={(e) => setFilterConnId(e.target.value)}
            className="w-full h-6 border border-border rounded px-1.5 text-[10px] bg-background outline-none"
          >
            <option value="">全部连接</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* 列表 */}
      <ScrollArea className="flex-1">
        {loading && (
          <div className="flex items-center justify-center py-8 text-muted-foreground text-xs gap-1.5">
            <Loader2 className="h-3 w-3 animate-spin" /> 加载中...
          </div>
        )}

        {!loading && records.length === 0 && (
          <div className="flex items-center justify-center py-8 text-muted-foreground/50 text-xs">
            暂无记录
          </div>
        )}

        {!loading && records.map((record) => (
          <div
            key={record.id}
            className="group px-3 py-2 border-b border-border/50 hover:bg-accent/50 cursor-pointer transition-colors"
            onClick={() => onSelect(record.sql)}
            onDoubleClick={() => onViewResult?.(record)}
          >
            <div className="flex items-start gap-1.5">
              {record.status === 'success' ? (
                <CheckCircle className="h-3 w-3 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-3 w-3 text-destructive shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-mono text-foreground truncate leading-tight">
                  {record.sql.slice(0, 80)}
                </p>
                <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground/70">
                  <span className="flex items-center gap-0.5">
                    <Clock className="h-2.5 w-2.5" />
                    {formatTime(record.timestamp)}
                  </span>
                  <span>{record.duration}ms</span>
                  {record.status === 'success' && <span>{record.rowCount} 行</span>}
                  <span className="truncate max-w-[80px]">{getConnName(record.connId)}</span>
                </div>
                {record.error && (
                  <p className="text-[10px] text-destructive/70 truncate mt-0.5">{record.error}</p>
                )}
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); handleDelete(record.id); }}
                className="p-0.5 rounded hover:bg-accent text-muted-foreground/30 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        ))}
      </ScrollArea>
    </div>
  )
}
