/**
 * 连接树组件
 * 支持目录（文件夹）、多级嵌套、拖拽排序和移动
 */

'use client'

import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  DragStartEvent,
  DragEndEvent,
  DragOverEvent,
  MeasuringStrategy,
} from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Database,
  ChevronRight,
  ChevronDown,
  FolderOpen,
  FolderClosed,
  Trash2,
  Pencil,
  Settings2,
  FolderPlus,
  Plus,
} from 'lucide-react'
import type { Connection, Folder } from '@/lib/store'
import {
  addFolder,
  updateFolder,
  deleteFolder,
  updateConnection,
  updateSortOrders,
  validateConnectionName,
  MAX_CONNECTION_NAME_LENGTH,
  MAX_FOLDER_NAME_LENGTH,
} from '@/lib/store'
import { ConfirmPopover } from '@/components/ui/confirm-popover'

// 树节点类型
export type TreeNodeType = 'folder' | 'connection'

export interface TreeNode {
  id: string
  type: TreeNodeType
  name: string
  parentId?: string
  sortOrder: number
  data: Connection | Folder
  children?: TreeNode[]
  depth: number
}

interface ConnectionTreeProps {
  connections: Connection[]
  folders: Folder[]
  onToggleConn: (conn: Connection) => void
  onRefresh: () => void
  onAddConnection: (folderId?: string) => void
  onStartEdit: (conn: Connection) => void
  onEditConn: (conn: Connection) => void
  onDeleteConn: (conn: Connection) => void
  expandedConns: Set<string>
  renderConnChildren: (conn: Connection) => React.ReactNode
  revealConnectionId?: string
  newFolderTrigger?: { parentId?: string; ts: number } | null
}

// 构建树结构
function buildTree(
  connections: Connection[],
  folders: Folder[],
  parentId?: string,
  depth = 0
): TreeNode[] {
  const childFolders = folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((f): TreeNode => ({
      id: `folder-${f.id}`,
      type: 'folder',
      name: f.name,
      parentId: f.parentId,
      sortOrder: f.sortOrder,
      data: f,
      depth,
      children: buildTree(connections, folders, f.id, depth + 1),
    }))

  const childConns = connections
    .filter((c) => (c.folderId ?? undefined) === parentId)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((c): TreeNode => ({
      id: `conn-${c.id}`,
      type: 'connection',
      name: c.name,
      parentId: c.folderId,
      sortOrder: c.sortOrder ?? 0,
      data: c,
      depth,
    }))

  // 目录在前，连接在后
  return [...childFolders, ...childConns]
}

// 收集所有可见节点的 ID（用于 SortableContext）
function collectNodeIds(nodes: TreeNode[], collapsedFolders: Set<string>): string[] {
  const ids: string[] = []
  for (const node of nodes) {
    ids.push(node.id)
    if (node.type === 'folder' && node.children && !collapsedFolders.has(node.id)) {
      ids.push(...collectNodeIds(node.children, collapsedFolders))
    }
  }
  return ids
}

// 扁平化树（用于渲染）
function flattenTree(nodes: TreeNode[], collapsedFolders: Set<string>): TreeNode[] {
  const result: TreeNode[] = []
  for (const node of nodes) {
    result.push(node)
    if (node.type === 'folder' && node.children && !collapsedFolders.has(node.id)) {
      result.push(...flattenTree(node.children, collapsedFolders))
    }
  }
  return result
}

// ===== 可排序的树节点 =====

interface SortableTreeItemProps {
  node: TreeNode
  isConnExpanded: boolean
  isEditing: boolean
  editValue: string
  editError: string | null
  isFolderCollapsed: boolean
  onToggleConn: (conn: Connection) => void
  onToggleFolder: (folderId: string) => void
  onStartEdit: (conn: Connection) => void
  onEditConn: (conn: Connection) => void
  onDeleteConn: (conn: Connection) => void
  onStartFolderEdit: (folderId: string, name: string) => void
  onDeleteFolder: (folderId: string) => void
  onAddSubFolder: (parentId: string) => void
  onAddConnInFolder: (folderId: string) => void
  onEditChange: (value: string) => void
  onEditKeyDown: (e: React.KeyboardEvent) => void
  onEditBlur: () => void
  inputRef: React.RefObject<HTMLInputElement | null>
  renderConnChildren: (conn: Connection) => React.ReactNode
  isOver?: boolean
  overType?: 'folder' | 'connection'
}

function SortableTreeItem({
  node,
  isConnExpanded,
  isEditing,
  editValue,
  editError,
  isFolderCollapsed,
  onToggleConn,
  onToggleFolder,
  onStartEdit,
  onEditConn,
  onDeleteConn,
  onStartFolderEdit,
  onDeleteFolder,
  onAddSubFolder,
  onAddConnInFolder,
  onEditChange,
  onEditKeyDown,
  onEditBlur,
  inputRef,
  renderConnChildren,
  isOver,
  overType,
}: SortableTreeItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: node.id,
    data: { node },
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  const indent = node.depth * 12

  if (node.type === 'folder') {
    const folder = node.data as Folder
    const isCollapsed = isFolderCollapsed
    // 拖拽到目录上时高亮
    const showDropHighlight = isOver && overType === 'folder'

    return (
      <div ref={setNodeRef} style={style}>
        <div
          className={`group flex items-center gap-1 px-2 py-1.5 cursor-pointer hover:bg-sidebar-accent rounded-md mx-1 transition-colors ${
            showDropHighlight ? 'bg-primary/10 ring-1 ring-primary/30' : ''
          }`}
          style={{ paddingLeft: `${8 + indent}px` }}
          onClick={() => onToggleFolder(node.id)}
          {...attributes}
          {...listeners}
        >
          {isCollapsed
            ? <ChevronRight className="h-3 w-3 text-muted-foreground shrink-0" />
            : <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" />
          }

          {isCollapsed
            ? <FolderClosed className="h-3 w-3 shrink-0 text-emerald-600/70" />
            : <FolderOpen className="h-3 w-3 shrink-0 text-emerald-600/70" />
          }

          {isEditing ? (
            <div className="flex-1 flex flex-col" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
              <input
                ref={inputRef}
                type="text"
                value={editValue}
                onChange={(e) => onEditChange(e.target.value)}
                onKeyDown={onEditKeyDown}
                onBlur={onEditBlur}
                maxLength={MAX_FOLDER_NAME_LENGTH}
                className="w-full h-5 px-1.5 text-xs bg-background border border-primary/40 rounded-md outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-colors"
              />
              {editError && (
                <span className="text-[9px] text-destructive mt-0.5">{editError}</span>
              )}
            </div>
          ) : (
            <>
              <span
                className="truncate flex-1 text-sidebar-foreground text-xs"
                onDoubleClick={(e) => { e.stopPropagation(); onStartFolderEdit(folder.id, folder.name) }}
                title="双击编辑名称 / 拖拽移动"
              >
                {folder.name}
              </span>
              <div
                className="hidden group-hover:flex items-center gap-0.5 shrink-0"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
                  onClick={(e) => { e.stopPropagation(); onAddConnInFolder(folder.id) }}
                  title="在此目录新建连接"
                >
                  <Plus className="h-2.5 w-2.5" />
                </button>
                <button
                  className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
                  onClick={(e) => { e.stopPropagation(); onAddSubFolder(folder.id) }}
                  title="新建子目录"
                >
                  <FolderPlus className="h-2.5 w-2.5" />
                </button>
                <button
                  className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
                  onClick={(e) => { e.stopPropagation(); onStartFolderEdit(folder.id, folder.name) }}
                  title="编辑名称"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
                <ConfirmPopover
                  message={<>确定删除目录「<span className="font-medium">{folder.name}</span>」？<span className="text-destructive">将同时删除其下所有子目录和连接。</span></>}
                  destructive
                  confirmText="删除"
                  onConfirm={() => onDeleteFolder(folder.id)}
                  side="right"
                  align="start"
                >
                  <button
                    className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    onClick={(e) => e.stopPropagation()}
                    title="删除目录"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </ConfirmPopover>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  // 连接节点
  const conn = node.data as Connection
  return (
    <div ref={setNodeRef} style={style}>
      <div
        className="group flex items-center gap-1 px-2 py-1.5 cursor-pointer hover:bg-sidebar-accent rounded-md mx-1 transition-colors"
        style={{ paddingLeft: `${8 + indent}px` }}
        onClick={() => !isEditing && onToggleConn(conn)}
        {...attributes}
        {...listeners}
      >
        {isConnExpanded
          ? <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" />
          : <ChevronRight className="h-3 w-3 text-muted-foreground shrink-0" />
        }
        <Database className="h-3 w-3 shrink-0 text-primary/70" />

        {isEditing ? (
          <div className="flex-1 flex flex-col" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            <input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={(e) => onEditChange(e.target.value)}
              onKeyDown={onEditKeyDown}
              onBlur={onEditBlur}
              maxLength={MAX_CONNECTION_NAME_LENGTH}
              className="w-full h-5 px-1.5 text-xs bg-background border border-primary/40 rounded-md outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-colors"
            />
            {editError && (
              <span className="text-[9px] text-destructive mt-0.5">{editError}</span>
            )}
          </div>
        ) : (
          <>
            <span
              className="truncate flex-1 text-sidebar-foreground text-xs"
              onDoubleClick={(e) => { e.stopPropagation(); onStartEdit(conn) }}
              title="双击编辑名称 / 拖拽移动"
            >
              {conn.name}
            </span>
            <div
              className="hidden group-hover:flex items-center gap-0.5 shrink-0"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
                onClick={(e) => { e.stopPropagation(); onStartEdit(conn) }}
                title="重命名"
              >
                <Pencil className="h-2.5 w-2.5" />
              </button>
              <button
                className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-primary transition-colors"
                onClick={(e) => { e.stopPropagation(); onEditConn(conn) }}
                title="编辑连接配置"
              >
                <Settings2 className="h-2.5 w-2.5" />
              </button>
              <ConfirmPopover
                message={<>确定删除连接「<span className="font-medium">{conn.name}</span>」？</>}
                destructive
                confirmText="删除"
                onConfirm={() => onDeleteConn(conn)}
                side="right"
                align="start"
              >
                <button
                  className="w-5 h-5 flex items-center justify-center rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                  onClick={(e) => e.stopPropagation()}
                  title="删除"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </ConfirmPopover>
            </div>
            <span className="text-[10px] text-muted-foreground/60 group-hover:hidden tabular-nums">
              {conn.port}
            </span>
          </>
        )}
      </div>

      {/* 连接展开内容 */}
      {isConnExpanded && renderConnChildren(conn)}
    </div>
  )
}

// ===== 拖拽覆盖层 =====

function DragOverlayItem({ node }: { node: TreeNode }) {
  return (
    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-card border border-border rounded-md shadow-lg text-xs">
      {node.type === 'folder'
        ? <FolderClosed className="h-3 w-3 text-emerald-600/70" />
        : <Database className="h-3 w-3 text-primary/70" />
      }
      <span className="text-sidebar-foreground">{node.name}</span>
    </div>
  )
}

// ===== 主组件 =====

export function ConnectionTree({
  connections,
  folders,
  onToggleConn,
  onRefresh,
  onAddConnection,
  onStartEdit: _onStartConnEdit,
  onEditConn,
  onDeleteConn,
  expandedConns,
  renderConnChildren,
  revealConnectionId,
  newFolderTrigger,
}: ConnectionTreeProps) {
  // 编辑状态（目录和连接共用）
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingType, setEditingType] = useState<'folder' | 'connection' | 'new-folder' | null>(null)
  const [editValue, setEditValue] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [newFolderParentId, setNewFolderParentId] = useState<string | undefined>(undefined)
  const inputRef = useRef<HTMLInputElement>(null)

  // 目录折叠状态
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => {
    const collapsed = new Set<string>()
    folders.forEach((f) => { if (f.collapsed) collapsed.add(`folder-${f.id}`) })
    return collapsed
  })

  // 拖拽状态
  const [activeNode, setActiveNode] = useState<TreeNode | null>(null)
  const [overNodeId, setOverNodeId] = useState<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      // 鼠标移动 8px 才认为是拖拽，避免与点击冲突
      activationConstraint: { distance: 8 },
    })
  )

  // 构建树
  const tree = useMemo(() => buildTree(connections, folders), [connections, folders])
  const flatNodes = useMemo(() => flattenTree(tree, collapsedFolders), [tree, collapsedFolders])
  const nodeIds = useMemo(() => collectNodeIds(tree, collapsedFolders), [tree, collapsedFolders])

  // 所有节点的映射（用于快速查找）
  const nodeMap = useMemo(() => {
    const map = new Map<string, TreeNode>()
    const walk = (nodes: TreeNode[]) => {
      for (const n of nodes) {
        map.set(n.id, n)
        if (n.children) walk(n.children)
      }
    }
    walk(tree)
    return map
  }, [tree])

  // URL 恢复时展开目标连接所在的全部父目录
  useEffect(() => {
    if (!revealConnectionId) return
    const connection = connections.find((item) => item.id === revealConnectionId)
    if (!connection?.folderId) return

    const folderIds = new Set<string>()
    let folderId: string | undefined = connection.folderId
    while (folderId) {
      folderIds.add(`folder-${folderId}`)
      folderId = folders.find((folder) => folder.id === folderId)?.parentId
    }

    queueMicrotask(() => {
      setCollapsedFolders((current) => {
        const next = new Set(current)
        let changed = false
        for (const id of folderIds) {
          if (next.delete(id)) changed = true
        }
        return changed ? next : current
      })
    })
  }, [revealConnectionId, connections, folders])

  useEffect(() => {
    if ((editingId || editingType === 'new-folder') && inputRef.current) {
      inputRef.current.focus()
      if (editingType !== 'new-folder') inputRef.current.select()
    }
  }, [editingId, editingType])

  // 新建目录
  const startNewFolder = useCallback((parentId?: string) => {
    setEditingType('new-folder')
    setNewFolderParentId(parentId)
    setEditValue('')
    setEditError(null)
    // 确保父目录展开
    if (parentId) {
      setCollapsedFolders((prev) => {
        const next = new Set(prev)
        next.delete(`folder-${parentId}`)
        return next
      })
    }
  }, [])

  // 响应外部触发的新建目录
  useEffect(() => {
    if (newFolderTrigger) {
      queueMicrotask(() => startNewFolder(newFolderTrigger.parentId))
    }
  }, [newFolderTrigger, startNewFolder])

  // 目录折叠切换
  const toggleFolder = useCallback((nodeId: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(nodeId)) {
        next.delete(nodeId)
      } else {
        next.add(nodeId)
      }
      // 持久化折叠状态
      const folderId = nodeId.replace('folder-', '')
      updateFolder(folderId, { collapsed: next.has(nodeId) })
      return next
    })
  }, [])

  const cancelEdit = useCallback(() => {
    setEditingId(null)
    setEditingType(null)
    setEditValue('')
    setEditError(null)
    setNewFolderParentId(undefined)
  }, [])

  // 保存新建目录
  const saveNewFolder = useCallback(() => {
    const trimmed = editValue.trim()
    if (!trimmed) {
      cancelEdit()
      return
    }
    try {
      addFolder(trimmed, newFolderParentId)
      onRefresh()
      cancelEdit()
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '创建失败')
    }
  }, [editValue, newFolderParentId, onRefresh, cancelEdit])

  // 保存目录编辑
  const saveFolderEdit = useCallback((folderId: string) => {
    const trimmed = editValue.trim()
    if (!trimmed) {
      cancelEdit()
      return
    }
    try {
      updateFolder(folderId, { name: trimmed })
      onRefresh()
      cancelEdit()
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '保存失败')
    }
  }, [editValue, onRefresh, cancelEdit])

  // 保存连接编辑
  const saveConnEdit = useCallback((connId: string) => {
    const validation = validateConnectionName(editValue, connId)
    if (!validation.valid) {
      setEditError(validation.error || '名称无效')
      return
    }
    try {
      updateConnection(connId, { name: editValue.trim() })
      onRefresh()
      cancelEdit()
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '保存失败')
    }
  }, [editValue, onRefresh, cancelEdit])

  const handleEditKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (editingType === 'new-folder') {
        saveNewFolder()
      } else if (editingType === 'folder' && editingId) {
        saveFolderEdit(editingId)
      } else if (editingType === 'connection' && editingId) {
        saveConnEdit(editingId)
      }
    } else if (e.key === 'Escape') {
      cancelEdit()
    }
  }, [editingType, editingId, saveNewFolder, saveFolderEdit, saveConnEdit, cancelEdit])

  const handleEditBlur = useCallback(() => {
    if (editingType === 'new-folder') {
      saveNewFolder()
    } else if (editingType === 'folder' && editingId) {
      saveFolderEdit(editingId)
    } else if (editingType === 'connection' && editingId) {
      saveConnEdit(editingId)
    }
  }, [editingType, editingId, saveNewFolder, saveFolderEdit, saveConnEdit])

  // 开始编辑目录
  const startFolderEdit = useCallback((folderId: string, name: string) => {
    setEditingId(folderId)
    setEditingType('folder')
    setEditValue(name)
    setEditError(null)
  }, [])

  // 开始编辑连接
  const handleStartConnEdit = useCallback((conn: Connection) => {
    setEditingId(conn.id)
    setEditingType('connection')
    setEditValue(conn.name)
    setEditError(null)
  }, [])

  // 删除目录
  const handleDeleteFolder = useCallback((folderId: string) => {
    deleteFolder(folderId, true)
    onRefresh()
  }, [onRefresh])

  // 在指定目录下新建连接（同时展开该目录）
  const handleAddConnInFolder = useCallback((folderId: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      next.delete(`folder-${folderId}`)
      return next
    })
    onAddConnection(folderId)
  }, [onAddConnection])

  // 拖拽事件
  const handleDragStart = useCallback((event: DragStartEvent) => {
    const node = nodeMap.get(event.active.id as string)
    setActiveNode(node || null)
  }, [nodeMap])

  const handleDragOver = useCallback((event: DragOverEvent) => {
    setOverNodeId(event.over?.id as string || null)
  }, [])

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    setActiveNode(null)
    setOverNodeId(null)

    if (!over || active.id === over.id) return

    const dragNode = nodeMap.get(active.id as string)
    const dropNode = nodeMap.get(over.id as string)
    if (!dragNode || !dropNode) return

    // 不能把目录拖到自己的子目录里
    if (dragNode.type === 'folder' && dropNode.type === 'folder') {
      const dragFolderId = (dragNode.data as Folder).id
      const dropFolderId = (dropNode.data as Folder).id
      const allFolders = folders
      if (isDescendantCheck(allFolders, dragFolderId, dropFolderId)) return
    }

    // 确定目标位置
    let targetParentId: string | undefined
    let targetIndex: number

    if (dropNode.type === 'folder') {
      // 拖到目录上 -> 放入该目录
      targetParentId = (dropNode.data as Folder).id
      // 放到目录末尾
      const children = dropNode.children || []
      targetIndex = children.length
    } else {
      // 拖到连接上 -> 放到同级，在该连接之前
      targetParentId = dropNode.parentId
      // 找到同级节点列表
      const siblings = targetParentId
        ? (nodeMap.get(`folder-${targetParentId}`)?.children || [])
        : tree
      targetIndex = siblings.findIndex((n) => n.id === over.id)
      if (targetIndex < 0) targetIndex = siblings.length
    }

    // 更新排序
    const siblings = targetParentId
      ? (nodeMap.get(`folder-${targetParentId}`)?.children || [])
      : tree

    // 从原位置移除
    const filtered = siblings.filter((n) => n.id !== active.id)

    // 插入到新位置
    const insertIdx = dropNode.type === 'folder'
      ? filtered.length
      : Math.min(targetIndex, filtered.length)

    const newOrder: { id: string; type: 'folder' | 'connection'; sortOrder: number; parentId?: string }[] = []

    // 先处理被拖拽的节点
    if (dragNode.type === 'folder') {
      newOrder.push({
        id: (dragNode.data as Folder).id,
        type: 'folder',
        sortOrder: insertIdx,
        parentId: targetParentId,
      })
    } else {
      newOrder.push({
        id: (dragNode.data as Connection).id,
        type: 'connection',
        sortOrder: insertIdx,
        parentId: targetParentId,
      })
    }

    // 重新排序同级其他节点
    let order = 0
    for (let i = 0; i < filtered.length; i++) {
      if (order === insertIdx) order++
      const n = filtered[i]
      if (n.type === 'folder') {
        newOrder.push({
          id: (n.data as Folder).id,
          type: 'folder',
          sortOrder: order,
          parentId: targetParentId,
        })
      } else {
        newOrder.push({
          id: (n.data as Connection).id,
          type: 'connection',
          sortOrder: order,
          parentId: targetParentId,
        })
      }
      order++
    }

    updateSortOrders(newOrder)
    onRefresh()
  }, [nodeMap, tree, folders, onRefresh])

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
    >
      <SortableContext items={nodeIds} strategy={verticalListSortingStrategy}>
        <div className="py-1 text-xs">
          {/* 新建目录输入框（根级） */}
          {editingType === 'new-folder' && newFolderParentId === undefined && (
            <div className="flex items-center gap-1.5 px-2 py-1.5 mx-1">
              <FolderClosed className="h-3 w-3 shrink-0 text-emerald-600/70" />
              <div className="flex-1 flex flex-col">
                <input
                  ref={inputRef}
                  type="text"
                  value={editValue}
                  onChange={(e) => { setEditValue(e.target.value); setEditError(null) }}
                  onKeyDown={handleEditKeyDown}
                  onBlur={handleEditBlur}
                  maxLength={MAX_FOLDER_NAME_LENGTH}
                  placeholder="目录名称"
                  className="w-full h-5 px-1.5 text-xs bg-background border border-primary/40 rounded-md outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-colors"
                />
                {editError && (
                  <span className="text-[9px] text-destructive mt-0.5">{editError}</span>
                )}
              </div>
            </div>
          )}

          {flatNodes.map((node) => {
            const isConnExpanded = node.type === 'connection' && expandedConns.has((node.data as Connection).id)
            const isEditing = editingType === 'connection'
              ? editingId === (node.data as Connection).id
              : editingType === 'folder'
                ? editingId === (node.data as Folder).id
                : false
            const isFolderCollapsed = node.type === 'folder' && collapsedFolders.has(node.id)

            return (
              <div key={node.id}>
                <SortableTreeItem
                  node={node}
                  isConnExpanded={isConnExpanded}
                  isEditing={isEditing}
                  editValue={editValue}
                  editError={editError}
                  isFolderCollapsed={isFolderCollapsed}
                  onToggleConn={onToggleConn}
                  onToggleFolder={toggleFolder}
                  onStartEdit={handleStartConnEdit}
                  onEditConn={onEditConn}
                  onDeleteConn={onDeleteConn}
                  onStartFolderEdit={startFolderEdit}
                  onDeleteFolder={handleDeleteFolder}
                  onAddSubFolder={startNewFolder}
                  onAddConnInFolder={handleAddConnInFolder}
                  onEditChange={(v) => { setEditValue(v); setEditError(null) }}
                  onEditKeyDown={handleEditKeyDown}
                  onEditBlur={handleEditBlur}
                  inputRef={inputRef}
                  renderConnChildren={renderConnChildren}
                  isOver={overNodeId === node.id}
                  overType={node.type}
                />

                {/* 新建子目录输入框 */}
                {editingType === 'new-folder' && node.type === 'folder' && newFolderParentId === (node.data as Folder).id && (
                  <div
                    className="flex items-center gap-1.5 px-2 py-1.5 mx-1"
                    style={{ paddingLeft: `${8 + (node.depth + 1) * 12}px` }}
                  >
                    <FolderClosed className="h-3 w-3 shrink-0 text-emerald-600/70" />
                    <div className="flex-1 flex flex-col">
                      <input
                        ref={inputRef}
                        type="text"
                        value={editValue}
                        onChange={(e) => { setEditValue(e.target.value); setEditError(null) }}
                        onKeyDown={handleEditKeyDown}
                        onBlur={handleEditBlur}
                        maxLength={MAX_FOLDER_NAME_LENGTH}
                        placeholder="目录名称"
                        className="w-full h-5 px-1.5 text-xs bg-background border border-primary/40 rounded-md outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-colors"
                      />
                      {editError && (
                        <span className="text-[9px] text-destructive mt-0.5">{editError}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}

          {connections.length === 0 && folders.length === 0 && editingType !== 'new-folder' && (
            <div className="px-3 py-8 text-center">
              <div className="w-10 h-10 rounded-lg bg-accent mx-auto mb-3 flex items-center justify-center">
                <Database className="h-4 w-4 text-muted-foreground/50" />
              </div>
              <p className="text-xs text-muted-foreground">暂无连接</p>
              <p className="text-[10px] text-muted-foreground/50 mt-1">点击 + 添加</p>
            </div>
          )}
        </div>
      </SortableContext>

      <DragOverlay>
        {activeNode && <DragOverlayItem node={activeNode} />}
      </DragOverlay>
    </DndContext>
  )
}

// 辅助：检查 targetId 是否是 folderId 的后代
function isDescendantCheck(folders: Folder[], folderId: string, targetId: string): boolean {
  if (targetId === folderId) return true
  const children = folders.filter((f) => f.parentId === folderId)
  return children.some((c) => isDescendantCheck(folders, c.id, targetId))
}

// 导出新建目录的触发方法（供外部调用）
export { type ConnectionTreeProps }
