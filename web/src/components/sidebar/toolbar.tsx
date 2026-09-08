/**
 * 侧边栏工具栏
 * 搜索框 + 过滤 + 排序 + 视图模式切换
 */

'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import {
  Search,
  X,
  Filter,
  ArrowUpDown,
  Layers,
  FolderTree,
  List,
  Check,
  RefreshCw,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { ViewMode, SortBy, ObjectType } from '@/lib/postgres/object-types'
import { OBJECT_TYPE_CONFIGS } from '@/lib/postgres/object-types'
import { ObjectIcon } from './icons'

interface ToolbarProps {
  searchKeyword: string
  onSearchChange: (keyword: string) => void
  filterTypes: ObjectType[]
  onFilterChange: (types: ObjectType[]) => void
  sortBy: SortBy
  onSortChange: (sort: SortBy) => void
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  refreshing: boolean
  onRefresh: () => void
}

// 排序选项
const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'name-asc', label: '名称 A→Z' },
  { value: 'name-desc', label: '名称 Z→A' },
  { value: 'type', label: '按类型' },
  { value: 'rows-desc', label: '行数 多→少' },
  { value: 'rows-asc', label: '行数 少→多' },
]

// 视图模式选项
const VIEW_MODE_OPTIONS: { value: ViewMode; label: string; icon: React.FC<{ className?: string }> }[] = [
  { value: 'layered', label: '分层', icon: Layers },
  { value: 'grouped', label: '分组', icon: FolderTree },
  { value: 'flat', label: '扁平', icon: List },
]

// 所有可过滤的对象类型
const FILTER_TYPES: ObjectType[] = [
  'table', 'view', 'materialized_view', 'foreign_table',
  'function', 'procedure', 'trigger',
  'sequence', 'type', 'extension',
]

export function Toolbar({
  searchKeyword,
  onSearchChange,
  filterTypes,
  onFilterChange,
  sortBy,
  onSortChange,
  viewMode,
  onViewModeChange,
  refreshing,
  onRefresh,
}: ToolbarProps) {
  const [showSearch, setShowSearch] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 搜索防抖
  const handleSearchInput = useCallback((value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      onSearchChange(value)
    }, 200)
  }, [onSearchChange])

  // 快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        if (showSearch && searchRef.current) {
          searchRef.current.focus()
          e.preventDefault()
        }
      }
      if (e.key === 'Escape' && showSearch) {
        onSearchChange('')
        setShowSearch(false)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [showSearch, onSearchChange])

  // 打开搜索时自动聚焦
  useEffect(() => {
    if (showSearch && searchRef.current) {
      searchRef.current.focus()
    }
  }, [showSearch])

  // 切换过滤类型
  const toggleFilterType = (type: ObjectType) => {
    if (filterTypes.includes(type)) {
      onFilterChange(filterTypes.filter((t) => t !== type))
    } else {
      onFilterChange([...filterTypes, type])
    }
  }

  return (
    <TooltipProvider delay={300}>
      <div className="border-b border-border">
        {/* 按钮行 */}
        <div className="h-8 px-1.5 flex items-center gap-0.5">
          {/* 搜索按钮 */}
          <Tooltip>
            <TooltipTrigger
              className={`w-6 h-6 flex items-center justify-center rounded hover:bg-accent ${
                showSearch || searchKeyword ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
              onClick={() => {
                setShowSearch(!showSearch)
                if (showSearch) onSearchChange('')
              }}
            >
              <Search className="h-3 w-3" />
            </TooltipTrigger>
            <TooltipContent side="bottom">搜索</TooltipContent>
          </Tooltip>

          {/* 过滤下拉 */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={`w-6 h-6 flex items-center justify-center rounded hover:bg-accent relative ${
                filterTypes.length > 0 ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Filter className="h-3 w-3" />
              {filterTypes.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-primary text-primary-foreground text-[8px] rounded-full flex items-center justify-center">
                  {filterTypes.length}
                </span>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              {filterTypes.length > 0 && (
                <>
                  <DropdownMenuItem onClick={() => onFilterChange([])}>
                    <X className="h-3 w-3 mr-2" />
                    清除过滤
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              {FILTER_TYPES.map((type) => {
                const config = OBJECT_TYPE_CONFIGS[type]
                return (
                  <DropdownMenuCheckboxItem
                    key={type}
                    checked={filterTypes.includes(type)}
                    onCheckedChange={() => toggleFilterType(type)}
                  >
                    <ObjectIcon type={type} className="h-3 w-3 mr-1.5" />
                    {config.label}
                  </DropdownMenuCheckboxItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* 排序下拉 */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground"
            >
              <ArrowUpDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-36">
              {SORT_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => onSortChange(opt.value)}
                >
                  {sortBy === opt.value && <Check className="h-3 w-3 mr-2" />}
                  {sortBy !== opt.value && <span className="w-3 mr-2" />}
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* 分隔 */}
          <div className="w-px h-4 bg-border mx-0.5" />

          {/* 视图模式切换 */}
          {VIEW_MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon
            return (
              <Tooltip key={opt.value}>
                <TooltipTrigger
                  className={`w-6 h-6 flex items-center justify-center rounded hover:bg-accent ${
                    viewMode === opt.value ? 'text-primary bg-accent' : 'text-muted-foreground hover:text-foreground'
                  }`}
                  onClick={() => onViewModeChange(opt.value)}
                >
                  <Icon className="h-3 w-3" />
                </TooltipTrigger>
                <TooltipContent side="bottom">{opt.label}视图</TooltipContent>
              </Tooltip>
            )
          })}

          {/* 刷新 */}
          <div className="ml-auto">
            <Tooltip>
              <TooltipTrigger
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50"
                onClick={onRefresh}
                disabled={refreshing}
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
              </TooltipTrigger>
              <TooltipContent side="bottom">刷新</TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* 搜索框 */}
        {showSearch && (
          <div className="px-1.5 pb-1.5">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
              <input
                ref={searchRef}
                type="text"
                placeholder="搜索对象..."
                defaultValue={searchKeyword}
                onChange={(e) => handleSearchInput(e.target.value)}
                className="w-full h-6 pl-7 pr-6 text-[11px] bg-background border border-border rounded focus:border-primary focus:outline-none"
              />
              {searchKeyword && (
                <button
                  onClick={() => {
                    onSearchChange('')
                    if (searchRef.current) searchRef.current.value = ''
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  )
}
