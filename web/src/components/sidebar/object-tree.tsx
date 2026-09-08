/**
 * 对象树渲染组件
 * 支持三种视图模式：分层（默认）、分组、扁平
 */

'use client'

import { ChevronRight, ChevronDown } from 'lucide-react'
import { ObjectItem } from './object-item'
import { ObjectIcon } from './icons'
import type { DbObject, ViewMode, SortBy, ObjectType } from '@/lib/postgres/object-types'
import { OBJECT_TYPE_CONFIGS, LAYERED_GROUPS, GROUPED_CATEGORIES } from '@/lib/postgres/object-types'
import type { Connection } from '@/lib/store'

interface ObjectTreeProps {
  objects: DbObject[]
  connection: Connection
  viewMode: ViewMode
  sortBy: SortBy
  searchKeyword: string
  filterTypes: ObjectType[]
  supportedTypes?: ObjectType[]
  expandedPaths: Set<string>
  onTogglePath: (path: string) => void
  activeObjectName?: string
  activeSchema?: string
  onOpenTable?: (tableName: string, schema: string) => void
  onViewStructure?: (tableName: string, schema: string) => void
}

export function ObjectTree({
  objects,
  connection,
  viewMode,
  sortBy,
  searchKeyword,
  filterTypes,
  supportedTypes,
  expandedPaths,
  onTogglePath,
  activeObjectName,
  activeSchema,
  onOpenTable,
  onViewStructure,
}: ObjectTreeProps) {
  // 按能力过滤不支持的对象类型
  let filtered = supportedTypes
    ? objects.filter((o) => supportedTypes.includes(o.type))
    : objects
  if (filterTypes.length > 0) {
    filtered = filtered.filter((o) => (
      filterTypes.includes(o.type) || isActiveObject(o, activeObjectName, activeSchema)
    ))
  }
  if (searchKeyword) {
    const kw = searchKeyword.toLowerCase()
    filtered = filtered.filter((o) => (
      o.name.toLowerCase().includes(kw) || isActiveObject(o, activeObjectName, activeSchema)
    ))
  }

  // 排序
  filtered = sortObjects(filtered, sortBy)

  if (filtered.length === 0) {
    return (
      <div className="px-3 py-4 text-center text-muted-foreground text-[11px]">
        {searchKeyword ? '无匹配对象' : '暂无数据库对象'}
      </div>
    )
  }

  switch (viewMode) {
    case 'layered':
      return (
        <LayeredView
          objects={filtered}
          connection={connection}
          searchKeyword={searchKeyword}
          expandedPaths={expandedPaths}
          onTogglePath={onTogglePath}
          activeObjectName={activeObjectName}
          activeSchema={activeSchema}
          onOpenTable={onOpenTable}
          onViewStructure={onViewStructure}
        />
      )
    case 'grouped':
      return (
        <GroupedView
          objects={filtered}
          connection={connection}
          searchKeyword={searchKeyword}
          expandedPaths={expandedPaths}
          onTogglePath={onTogglePath}
          activeObjectName={activeObjectName}
          activeSchema={activeSchema}
          onOpenTable={onOpenTable}
          onViewStructure={onViewStructure}
        />
      )
    case 'flat':
      return (
        <FlatView
          objects={filtered}
          connection={connection}
          searchKeyword={searchKeyword}
          expandedPaths={expandedPaths}
          onTogglePath={onTogglePath}
          activeObjectName={activeObjectName}
          activeSchema={activeSchema}
          onOpenTable={onOpenTable}
          onViewStructure={onViewStructure}
        />
      )
  }
}

// 分层视图：常用（表、视图、函数）+ 更多
function LayeredView({
  objects, connection, searchKeyword, expandedPaths, onTogglePath,
  activeObjectName, activeSchema, onOpenTable, onViewStructure,
}: Omit<ObjectTreeProps, 'viewMode' | 'sortBy' | 'filterTypes'>) {
  const commonTypes = new Set(LAYERED_GROUPS.common)
  const commonObjects = objects.filter((o) => commonTypes.has(o.type))
  const moreObjects = objects.filter((o) => !commonTypes.has(o.type))

  // 按类型分组常用对象
  const commonGroups = groupByType(commonObjects)
  const moreGroups = groupByType(moreObjects)

  return (
    <div className="py-0.5">
      {/* 常用对象 */}
      {LAYERED_GROUPS.common.map((type) => {
        const group = commonGroups.get(type)
        if (!group || group.length === 0) return null
        return (
          <TypeGroup
            key={type}
            type={type}
            objects={group}
            connection={connection}
            searchKeyword={searchKeyword}
            expandedPaths={expandedPaths}
            onTogglePath={onTogglePath}
            activeObjectName={activeObjectName}
            activeSchema={activeSchema}
            onOpenTable={onOpenTable}
            onViewStructure={onViewStructure}
          />
        )
      })}

      {/* 更多对象 */}
      {moreObjects.length > 0 && (
        <MoreGroup
          groups={moreGroups}
          connection={connection}
          searchKeyword={searchKeyword}
          expandedPaths={expandedPaths}
          onTogglePath={onTogglePath}
          activeObjectName={activeObjectName}
          activeSchema={activeSchema}
          onOpenTable={onOpenTable}
          onViewStructure={onViewStructure}
        />
      )}
    </div>
  )
}

// 分组视图：数据对象 / 代码对象 / 辅助对象
function GroupedView({
  objects, connection, searchKeyword, expandedPaths, onTogglePath,
  activeObjectName, activeSchema, onOpenTable, onViewStructure,
}: Omit<ObjectTreeProps, 'viewMode' | 'sortBy' | 'filterTypes'>) {
  return (
    <div className="py-0.5">
      {Object.entries(GROUPED_CATEGORIES).map(([key, category]) => {
        const typeSet = new Set(category.types)
        const groupObjects = objects.filter((o) => typeSet.has(o.type))
        if (groupObjects.length === 0) return null

        const groupPath = `category:${key}`
        const isExpanded = expandedPaths.has(groupPath)

        return (
          <div key={key}>
            <div
              className="flex items-center gap-1.5 px-2 py-1 cursor-pointer hover:bg-accent rounded-sm mx-1 text-muted-foreground"
              onClick={() => onTogglePath(groupPath)}
            >
              {isExpanded
                ? <ChevronDown className="h-3 w-3" />
                : <ChevronRight className="h-3 w-3" />
              }
              <span className="text-[10px] font-medium uppercase tracking-wider">{category.label}</span>
              <span className="text-[10px] ml-auto">{groupObjects.length}</span>
            </div>
            {isExpanded && (
              <div className="pl-2">
                {groupObjects.map((obj) => (
                  <ObjectItem
                    key={`${obj.type}:${obj.name}`}
                    object={obj}
                    connection={connection}
                    expanded={expandedPaths.has(`obj:${obj.type}:${obj.name}`)}
                    onToggle={() => onTogglePath(`obj:${obj.type}:${obj.name}`)}
                    onDoubleClick={() => onOpenTable?.(obj.name, obj.schema)}
                    onViewStructure={() => onViewStructure?.(obj.name, obj.schema)}
                    searchKeyword={searchKeyword}
                    selected={isActiveObject(obj, activeObjectName, activeSchema)}
                  />
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// 扁平视图：所有对象平铺
function FlatView({
  objects, connection, searchKeyword, expandedPaths, onTogglePath,
  activeObjectName, activeSchema, onOpenTable, onViewStructure,
}: Omit<ObjectTreeProps, 'viewMode' | 'sortBy' | 'filterTypes'>) {
  return (
    <div className="py-0.5">
      {objects.map((obj) => (
        <ObjectItem
          key={`${obj.type}:${obj.name}`}
          object={obj}
          connection={connection}
          expanded={expandedPaths.has(`obj:${obj.type}:${obj.name}`)}
          onToggle={() => onTogglePath(`obj:${obj.type}:${obj.name}`)}
          onDoubleClick={() => onOpenTable?.(obj.name, obj.schema)}
          onViewStructure={() => onViewStructure?.(obj.name, obj.schema)}
          searchKeyword={searchKeyword}
          selected={isActiveObject(obj, activeObjectName, activeSchema)}
        />
      ))}
    </div>
  )
}

// 类型分组组件
function TypeGroup({
  type, objects, connection, searchKeyword, expandedPaths, onTogglePath,
  activeObjectName, activeSchema, onOpenTable, onViewStructure,
}: {
  type: ObjectType
  objects: DbObject[]
  connection: Connection
  searchKeyword: string
  expandedPaths: Set<string>
  onTogglePath: (path: string) => void
  activeObjectName?: string
  activeSchema?: string
  onOpenTable?: (tableName: string, schema: string) => void
  onViewStructure?: (tableName: string, schema: string) => void
}) {
  const config = OBJECT_TYPE_CONFIGS[type]
  const groupPath = `type:${type}`
  const isExpanded = expandedPaths.has(groupPath)

  return (
    <div>
      <div
        className="flex items-center gap-1.5 px-2 py-1 cursor-pointer hover:bg-accent rounded-sm mx-1"
        onClick={() => onTogglePath(groupPath)}
      >
        {isExpanded
          ? <ChevronDown className="h-3 w-3 text-muted-foreground" />
          : <ChevronRight className="h-3 w-3 text-muted-foreground" />
        }
        <ObjectIcon type={type} />
        <span className="text-[11px] text-muted-foreground">{config.labelPlural}</span>
        <span className="text-[10px] text-muted-foreground ml-auto">{objects.length}</span>
      </div>
      {isExpanded && (
        <div className="pl-2">
          {objects.map((obj) => (
            <ObjectItem
              key={obj.name}
              object={obj}
              connection={connection}
              expanded={expandedPaths.has(`obj:${obj.type}:${obj.name}`)}
              onToggle={() => onTogglePath(`obj:${obj.type}:${obj.name}`)}
              onDoubleClick={() => onOpenTable?.(obj.name, obj.schema)}
              onViewStructure={() => onViewStructure?.(obj.name, obj.schema)}
              searchKeyword={searchKeyword}
              selected={isActiveObject(obj, activeObjectName, activeSchema)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// "更多"分组
function MoreGroup({
  groups, connection, searchKeyword, expandedPaths, onTogglePath,
  activeObjectName, activeSchema, onOpenTable, onViewStructure,
}: {
  groups: Map<ObjectType, DbObject[]>
  connection: Connection
  searchKeyword: string
  expandedPaths: Set<string>
  onTogglePath: (path: string) => void
  activeObjectName?: string
  activeSchema?: string
  onOpenTable?: (tableName: string, schema: string) => void
  onViewStructure?: (tableName: string, schema: string) => void
}) {
  const morePath = 'group:more'
  const isExpanded = expandedPaths.has(morePath)
  const totalCount = Array.from(groups.values()).reduce((sum, arr) => sum + arr.length, 0)

  return (
    <div>
      <div
        className="flex items-center gap-1.5 px-2 py-1 cursor-pointer hover:bg-accent rounded-sm mx-1 text-muted-foreground"
        onClick={() => onTogglePath(morePath)}
      >
        {isExpanded
          ? <ChevronDown className="h-3 w-3" />
          : <ChevronRight className="h-3 w-3" />
        }
        <span className="text-[10px] font-medium uppercase tracking-wider">更多</span>
        <span className="text-[10px] ml-auto">{totalCount}</span>
      </div>
      {isExpanded && (
        <div className="pl-2">
          {LAYERED_GROUPS.more.map((type) => {
            const typeObjects = groups.get(type)
            if (!typeObjects || typeObjects.length === 0) return null
            return (
              <TypeGroup
                key={type}
                type={type}
                objects={typeObjects}
                connection={connection}
                searchKeyword={searchKeyword}
                expandedPaths={expandedPaths}
                onTogglePath={onTogglePath}
                activeObjectName={activeObjectName}
                activeSchema={activeSchema}
                onOpenTable={onOpenTable}
                onViewStructure={onViewStructure}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

// 按类型分组
function groupByType(objects: DbObject[]): Map<ObjectType, DbObject[]> {
  const map = new Map<ObjectType, DbObject[]>()
  for (const obj of objects) {
    const arr = map.get(obj.type) || []
    arr.push(obj)
    map.set(obj.type, arr)
  }
  return map
}

// 排序
function sortObjects(objects: DbObject[], sortBy: SortBy): DbObject[] {
  const sorted = [...objects]
  switch (sortBy) {
    case 'name-asc':
      return sorted.sort((a, b) => a.name.localeCompare(b.name))
    case 'name-desc':
      return sorted.sort((a, b) => b.name.localeCompare(a.name))
    case 'type':
      return sorted.sort((a, b) => {
        const pa = OBJECT_TYPE_CONFIGS[a.type].priority
        const pb = OBJECT_TYPE_CONFIGS[b.type].priority
        return pa !== pb ? pa - pb : a.name.localeCompare(b.name)
      })
    case 'rows-desc':
      return sorted.sort((a, b) => (b.rowCount || 0) - (a.rowCount || 0))
    case 'rows-asc':
      return sorted.sort((a, b) => (a.rowCount || 0) - (b.rowCount || 0))
    default:
      return sorted
  }
}

// 判断对象是否为当前活动 Tab 对应的目标
function isActiveObject(
  object: DbObject,
  activeObjectName?: string,
  activeSchema?: string,
): boolean {
  return Boolean(
    activeObjectName
      && object.name === activeObjectName
      && object.schema === (activeSchema ?? 'public'),
  )
}
