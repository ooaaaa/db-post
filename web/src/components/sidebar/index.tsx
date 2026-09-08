/**
 * 侧边栏主组件
 * 连接列表 + 数据库对象浏览器（支持目录管理和拖拽排序）
 */

'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import {
  Plus,
  Loader2,
  FolderPlus,
  Database,
} from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Toolbar } from './toolbar'
import { ObjectTree } from './object-tree'
import { ConnectionTree } from './connection-tree'
import type { Connection, Folder } from '@/lib/store'
import {
  deleteConnection,
  getFolders,
  getSidebarPrefs,
  saveSidebarPrefs,
} from '@/lib/store'
import { fetchAllObjects, fetchSchemas, detectCapabilities, type PostgresCapabilities } from '@/lib/postgres'
import type { DbObject } from '@/lib/postgres/object-types'
import { GROUPED_CATEGORIES } from '@/lib/postgres/object-types'

interface SidebarProps {
  connections: Connection[]
  onOpenTable: (connId: string, tableName: string, schema: string) => void
  onOpenStructure: (connId: string, tableName: string, schema: string) => void
  onRefresh: () => void
  onAddConnection: (folderId?: string) => void
  onEditConnection: (conn: Connection) => void
  activeConnectionId?: string
  activeTableName?: string
  activeSchema?: string
  ddlExecuted?: number
}

interface ConnState {
  expanded: boolean
  schemas: string[]
  currentSchema: string
  objects: DbObject[]
  loading: boolean
  error: string | null
  lastRefresh: number
  capabilities: PostgresCapabilities | null
}

export function Sidebar({
  connections,
  onOpenTable,
  onOpenStructure,
  onRefresh,
  onAddConnection,
  onEditConnection,
  activeConnectionId,
  activeTableName,
  activeSchema,
  ddlExecuted,
}: SidebarProps) {
  const [connStates, setConnStates] = useState<Record<string, ConnState>>({})
  const [prefs, setPrefs] = useState(() => getSidebarPrefs())
  const [searchKeyword, setSearchKeyword] = useState('')
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(prefs.expandedPaths))
  const [refreshingConn, setRefreshingConn] = useState<string | null>(null)
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [folders, setFolders] = useState<Folder[]>(() => getFolders())
  // 触发新建目录（传递给 ConnectionTree）
  const [newFolderTrigger, setNewFolderTrigger] = useState<{ parentId?: string; ts: number } | null>(null)

  const savePrefs = useCallback((updates: Partial<typeof prefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...updates }
      saveSidebarPrefs(next)
      return next
    })
  }, [])

  const loadObjects = useCallback(async (conn: Connection, schema: string, silent = false) => {
    if (!silent) {
      setConnStates((s) => ({
        ...s,
        [conn.id]: { ...s[conn.id], loading: true, error: null },
      }))
    }

    try {
      const objects = await fetchAllObjects(conn, schema)
      setConnStates((s) => ({
        ...s,
        [conn.id]: {
          ...s[conn.id],
          objects,
          loading: false,
          error: null,
          lastRefresh: Date.now(),
        },
      }))
    } catch (err) {
      if (!silent) {
        setConnStates((s) => ({
          ...s,
          [conn.id]: {
            ...s[conn.id],
            loading: false,
            error: err instanceof Error ? err.message : '加载失败',
          },
        }))
      }
    }
  }, [])

  const expandConnection = useCallback(async (conn: Connection, schema: string) => {
    setConnStates((s) => ({
      ...s,
      [conn.id]: {
        expanded: true,
        schemas: [],
        currentSchema: schema,
        objects: [],
        loading: true,
        error: null,
        lastRefresh: 0,
        capabilities: null,
      },
    }))

    try {
      const [objects, schemas, capabilities] = await Promise.all([
        fetchAllObjects(conn, schema),
        fetchSchemas(conn),
        detectCapabilities(conn),
      ])
      setConnStates((s) => ({
        ...s,
        [conn.id]: {
          expanded: true,
          schemas,
          currentSchema: schema,
          objects,
          loading: false,
          error: null,
          lastRefresh: Date.now(),
          capabilities,
        },
      }))
    } catch (err) {
      setConnStates((s) => ({
        ...s,
        [conn.id]: {
          expanded: true,
          schemas: [],
          currentSchema: schema,
          objects: [],
          loading: false,
          error: err instanceof Error ? err.message : '连接失败',
          lastRefresh: 0,
          capabilities: null,
        },
      }))
    }
  }, [])

  useEffect(() => {
    saveSidebarPrefs({ expandedPaths: Array.from(expandedPaths) })
  }, [expandedPaths])

  useEffect(() => {
    if (!prefs.autoRefresh) {
      if (refreshTimerRef.current) clearInterval(refreshTimerRef.current)
      return
    }

    refreshTimerRef.current = setInterval(() => {
      Object.entries(connStates).forEach(([connId, state]) => {
        if (state.expanded && !state.loading) {
          const conn = connections.find((c) => c.id === connId)
          if (conn) void loadObjects(conn, state.currentSchema, true)
        }
      })
    }, prefs.refreshInterval * 1000)

    return () => {
      if (refreshTimerRef.current) clearInterval(refreshTimerRef.current)
    }
  }, [prefs.autoRefresh, prefs.refreshInterval, connStates, connections, loadObjects])

  useEffect(() => {
    if (ddlExecuted) {
      Object.entries(connStates).forEach(([connId, state]) => {
        if (state.expanded) {
          const conn = connections.find((c) => c.id === connId)
          if (conn) void loadObjects(conn, state.currentSchema, true)
        }
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ddlExecuted])

  // 刷新时同步加载 folders
  const handleRefresh = useCallback(() => {
    setFolders(getFolders())
    onRefresh()
  }, [onRefresh])

  const toggleConn = useCallback(async (conn: Connection) => {
    const current = connStates[conn.id]
    if (current?.expanded) {
      setConnStates((s) => ({ ...s, [conn.id]: { ...current, expanded: false } }))
      return
    }

    await expandConnection(conn, current?.currentSchema ?? 'public')
  }, [connStates, expandConnection])

  useEffect(() => {
    if (!activeConnectionId) return
    const connection = connections.find((item) => item.id === activeConnectionId)
    if (!connection) return

    const targetSchema = activeSchema ?? 'public'
    const state = connStates[activeConnectionId]
    if (state?.expanded && state.currentSchema === targetSchema) return

    void expandConnection(connection, targetSchema)
  }, [activeConnectionId, activeSchema, connections, connStates, expandConnection])

  useEffect(() => {
    if (!activeConnectionId || !activeTableName || !activeSchema) return
    const state = connStates[activeConnectionId]
    if (!state || state.loading || state.error || state.currentSchema !== activeSchema) return

    const table = state.objects.find((object) => (
      object.type === 'table'
      && object.name === activeTableName
      && object.schema === activeSchema
    ))
    if (!table || prefs.viewMode === 'flat') return

    const groupPath = prefs.viewMode === 'layered'
      ? 'type:table'
      : Object.entries(GROUPED_CATEGORIES).find(([, category]) => (
          category.types.includes(table.type)
        ))?.[0]
    if (!groupPath) return

    const fullPath = `${activeConnectionId}:${prefs.viewMode === 'grouped' ? `category:${groupPath}` : groupPath}`
    setExpandedPaths((current) => {
      if (current.has(fullPath)) return current
      const next = new Set(current)
      next.add(fullPath)
      return next
    })
  }, [activeConnectionId, activeTableName, activeSchema, connStates, prefs.viewMode])

  const switchSchema = async (conn: Connection, schema: string) => {
    const current = connStates[conn.id]
    if (!current) return
    setConnStates((s) => ({
      ...s,
      [conn.id]: { ...current, currentSchema: schema, loading: true },
    }))
    await loadObjects(conn, schema)
  }

  const refreshConn = async (conn: Connection) => {
    const state = connStates[conn.id]
    if (!state?.expanded) return
    setRefreshingConn(conn.id)
    await loadObjects(conn, state.currentSchema)
    setRefreshingConn(null)
  }

  const togglePath = useCallback((connId: string, path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev)
      const fullPath = `${connId}:${path}`
      if (next.has(fullPath)) {
        next.delete(fullPath)
      } else {
        next.add(fullPath)
      }
      return next
    })
  }, [])

  const handleDeleteConn = (conn: Connection) => {
    deleteConnection(conn.id)
    handleRefresh()
  }

  // 展开的连接 ID 集合
  const expandedConns = new Set(
    Object.entries(connStates)
      .filter(([, s]) => s.expanded)
      .map(([id]) => id)
  )

  // 渲染连接展开后的子内容
  const renderConnChildren = useCallback((conn: Connection) => {
    const state = connStates[conn.id]
    if (!state?.expanded) return null

    const connExpandedPaths = new Set(
      Array.from(expandedPaths)
        .filter((p) => p.startsWith(`${conn.id}:`))
        .map((p) => p.slice(conn.id.length + 1))
    )

    return (
      <div className="border-l-2 border-sidebar-border ml-[18px]">
        {state.schemas.length > 1 && (
          <div className="px-2 py-1">
            <select
              value={state.currentSchema}
              onChange={(e) => switchSchema(conn, e.target.value)}
              className="w-full h-6 bg-background border border-border rounded-md px-1.5 text-[10px] text-foreground focus:ring-1 focus:ring-primary/30 outline-none transition-colors"
            >
              {state.schemas.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        )}

        <Toolbar
          searchKeyword={searchKeyword}
          onSearchChange={setSearchKeyword}
          filterTypes={prefs.filterTypes}
          onFilterChange={(types) => savePrefs({ filterTypes: types })}
          sortBy={prefs.sortBy}
          onSortChange={(sort) => savePrefs({ sortBy: sort })}
          viewMode={prefs.viewMode}
          onViewModeChange={(mode) => savePrefs({ viewMode: mode })}
          refreshing={refreshingConn === conn.id}
          onRefresh={() => refreshConn(conn)}
        />

        {state.loading && (
          <div className="flex items-center gap-1.5 px-3 py-3 text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin text-primary" />
            <span className="text-[11px]">加载中...</span>
          </div>
        )}

        {state.error && (
          <div className="px-3 py-2 text-destructive text-[11px]">
            {state.error}
          </div>
        )}

        {!state.loading && !state.error && (
          <ObjectTree
            objects={state.objects}
            connection={conn}
            viewMode={prefs.viewMode}
            sortBy={prefs.sortBy}
            searchKeyword={searchKeyword}
            filterTypes={prefs.filterTypes}
            supportedTypes={state.capabilities?.supportedObjectTypes}
            expandedPaths={connExpandedPaths}
            onTogglePath={(path) => togglePath(conn.id, path)}
            activeObjectName={activeConnectionId === conn.id ? activeTableName : undefined}
            activeSchema={activeConnectionId === conn.id ? activeSchema : undefined}
            onOpenTable={(tableName, schema) => onOpenTable(conn.id, tableName, schema)}
            onViewStructure={(tableName, schema) => onOpenStructure(conn.id, tableName, schema)}
          />
        )}
      </div>
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connStates, expandedPaths, searchKeyword, prefs, refreshingConn, activeConnectionId, activeTableName, activeSchema, onOpenTable, onOpenStructure, togglePath, savePrefs])

  return (
    <div className="flex flex-col h-full">
      {/* 顶部标题栏 */}
      <div className="h-9 px-3 border-b border-sidebar-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="w-5 h-5 rounded-md bg-primary/10 flex items-center justify-center">
            <Database className="h-3 w-3 text-primary" />
          </div>
          <span className="font-semibold text-[13px] text-foreground tracking-tight">DBX</span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => setNewFolderTrigger({ ts: Date.now() })}
            className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
            title="新建目录"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onAddConnection()}
            className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
            title="添加连接"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 连接树 */}
      <ScrollArea className="flex-1">
        <ConnectionTree
          connections={connections}
          folders={folders}
          onToggleConn={toggleConn}
          onRefresh={handleRefresh}
          onAddConnection={onAddConnection}
          onStartEdit={() => {}}
          onEditConn={onEditConnection}
          onDeleteConn={handleDeleteConn}
          expandedConns={expandedConns}
          renderConnChildren={renderConnChildren}
          revealConnectionId={activeConnectionId}
          newFolderTrigger={newFolderTrigger}
        />
      </ScrollArea>

      {/* 底部 */}
      <div className="h-7 px-3 border-t border-sidebar-border text-[10px] text-muted-foreground/50 flex items-center justify-end">
        {prefs.autoRefresh && (
          <span className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full bg-emerald-500/50 animate-pulse" />
            自动刷新 {prefs.refreshInterval}s
          </span>
        )}
      </div>
    </div>
  )
}
