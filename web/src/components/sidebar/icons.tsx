/**
 * 侧边栏图标组件
 * 数据库对象类型图标 + 字段属性图标
 */

import {
  Table2,
  Eye,
  BarChart3,
  Link,
  Zap,
  ScrollText,
  Cog,
  Hash,
  Tag,
  Puzzle,
  Key,
  Link2,
  Target,
  ListFilter,
  type LucideProps,
} from 'lucide-react'
import type { ObjectType } from '@/lib/postgres/object-types'

// 对象类型 -> 图标映射
const OBJECT_ICONS: Record<ObjectType, React.FC<LucideProps>> = {
  table: Table2,
  view: Eye,
  materialized_view: BarChart3,
  foreign_table: Link,
  function: Zap,
  procedure: ScrollText,
  trigger: Cog,
  sequence: Hash,
  type: Tag,
  extension: Puzzle,
}

// 对象类型 -> 颜色映射
const OBJECT_COLORS: Record<ObjectType, string> = {
  table: 'text-emerald-500',
  view: 'text-teal-500',
  materialized_view: 'text-teal-600',
  foreign_table: 'text-emerald-400',
  function: 'text-lime-600',
  procedure: 'text-lime-500',
  trigger: 'text-amber-500',
  sequence: 'text-green-600',
  type: 'text-emerald-700',
  extension: 'text-muted-foreground',
}

// 对象类型图标
export function ObjectIcon({ type, className = 'h-3 w-3' }: { type: ObjectType; className?: string }) {
  const Icon = OBJECT_ICONS[type]
  const color = OBJECT_COLORS[type]
  return <Icon className={`${className} ${color} shrink-0`} />
}

// 字段属性图标
export function PrimaryKeyIcon({ className = 'h-2.5 w-2.5' }: { className?: string }) {
  return <Key className={`${className} text-amber-500 shrink-0`} />
}

export function ForeignKeyIcon({ className = 'h-2.5 w-2.5' }: { className?: string }) {
  return <Link2 className={`${className} text-teal-500 shrink-0`} />
}

export function UniqueIcon({ className = 'h-2.5 w-2.5' }: { className?: string }) {
  return <Target className={`${className} text-emerald-600 shrink-0`} />
}

export function IndexIcon({ className = 'h-2.5 w-2.5' }: { className?: string }) {
  return <ListFilter className={`${className} text-green-600 shrink-0`} />
}
