/**
 * 收藏面板 - 左侧面板的收藏视图
 * 展示收藏的 SQL 片段
 */

'use client'

import { useState } from 'react'
import { Star, Trash2, Copy, Pencil, Check, X } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ConfirmPopover } from '@/components/ui/confirm-popover'
import { getFavorites, deleteFavorite, updateFavorite, type FavoriteSql } from '@/lib/store'
import type { Connection } from '@/lib/store'

interface FavoritesPanelProps {
  connections: Connection[]
  /** 选中一条收藏时回调，将 SQL 填入编辑器 */
  onSelect: (sql: string) => void
}

export function FavoritesPanel({ connections, onSelect }: FavoritesPanelProps) {
  const [favorites, setFavorites] = useState<FavoriteSql[]>(() => getFavorites())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')

  const handleDelete = (id: string) => {
    deleteFavorite(id)
    setFavorites((prev) => prev.filter((f) => f.id !== id))
  }

  const handleRename = (id: string) => {
    if (!editName.trim()) return
    updateFavorite(id, { name: editName.trim() })
    setFavorites((prev) => prev.map((f) => f.id === id ? { ...f, name: editName.trim() } : f))
    setEditingId(null)
  }

  const handleCopy = (sql: string) => {
    navigator.clipboard.writeText(sql)
  }

  const getConnName = (connId?: string) => {
    if (!connId) return ''
    return connections.find((c) => c.id === connId)?.name || ''
  }

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="px-3 py-2 border-b border-border shrink-0">
        <span className="text-[11px] font-medium text-muted-foreground">收藏 SQL</span>
      </div>

      {/* 列表 */}
      <ScrollArea className="flex-1">
        {favorites.length === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground/50 text-xs gap-2">
            <Star className="h-5 w-5" />
            <span>暂无收藏</span>
            <span className="text-[10px]">在查询编辑器中点击「收藏」</span>
          </div>
        )}

        {favorites.map((fav) => (
          <div
            key={fav.id}
            className="group px-3 py-2 border-b border-border/50 hover:bg-accent/50 cursor-pointer transition-colors"
            onDoubleClick={() => onSelect(fav.sql)}
          >
            <div className="flex items-start gap-1.5">
              <Star className="h-3 w-3 text-amber-500 shrink-0 mt-0.5 fill-amber-500" />
              <div className="flex-1 min-w-0">
                {editingId === fav.id ? (
                  <div className="flex items-center gap-1">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleRename(fav.id); if (e.key === 'Escape') setEditingId(null); }}
                      className="h-5 flex-1 border border-border rounded px-1.5 text-[11px] bg-background outline-none focus:border-primary"
                      autoFocus
                    />
                    <button onClick={() => handleRename(fav.id)} className="p-0.5 text-emerald-600"><Check className="h-3 w-3" /></button>
                    <button onClick={() => setEditingId(null)} className="p-0.5 text-muted-foreground"><X className="h-3 w-3" /></button>
                  </div>
                ) : (
                  <p className="text-[11px] font-medium text-foreground truncate">{fav.name}</p>
                )}
                <p className="text-[10px] font-mono text-muted-foreground/70 truncate mt-0.5 leading-tight">
                  {fav.sql.slice(0, 60)}
                </p>
                <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground/50">
                  {fav.connId && <span>{getConnName(fav.connId)}</span>}
                  <span>{new Date(fav.createdAt).toLocaleDateString('zh-CN')}</span>
                </div>
              </div>
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                <button
                  onClick={(e) => { e.stopPropagation(); handleCopy(fav.sql); }}
                  className="p-1 rounded hover:bg-accent text-muted-foreground/50 hover:text-foreground"
                  title="复制 SQL"
                >
                  <Copy className="h-3 w-3" />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setEditingId(fav.id); setEditName(fav.name); }}
                  className="p-1 rounded hover:bg-accent text-muted-foreground/50 hover:text-foreground"
                  title="重命名"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <ConfirmPopover message={`删除收藏「${fav.name}」？`} onConfirm={() => handleDelete(fav.id)} destructive>
                  <button
                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground/50 hover:text-destructive"
                    title="删除"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </ConfirmPopover>
              </div>
            </div>
          </div>
        ))}
      </ScrollArea>
    </div>
  )
}
