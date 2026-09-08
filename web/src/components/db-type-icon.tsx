/**
 * 数据库类型图标
 * 使用各数据库官方彩色 SVG 图标，放在 public/icons/db/ 下
 * 图标保持原色（品牌辨识），选中态通过绿色边框/背景反馈
 */

'use client'

import type { DbType } from '@/lib/adapters/types'

// 图标文件映射
const ICON_MAP: Record<DbType, string | null> = {
  postgres: '/icons/db/postgres.svg',
  mysql: '/icons/db/mysql.svg',
  mssql: '/icons/db/mssql.svg',
  oracle: '/icons/db/oracle.svg',
  sqlite: null, // 暂无图标，用 fallback
}

interface DbTypeIconProps {
  dbType: DbType
  className?: string
  size?: number
}

export function DbTypeIcon({ dbType, className = '', size = 16 }: DbTypeIconProps) {
  const src = ICON_MAP[dbType || 'postgres']

  if (!src) {
    // SQLite fallback：用简单的文件图标
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className={`text-sky-600 ${className}`}
        style={{ width: size, height: size, minWidth: size }}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
      </svg>
    )
  }

  return (
    <img
      src={src}
      alt={dbType}
      className={`inline-block shrink-0 ${className}`}
      width={size}
      height={size}
      style={{ width: size, height: size, minWidth: size, minHeight: size }}
      draggable={false}
    />
  )
}

/** 数据库类型的简短标签 */
export const DB_TYPE_LABELS: Record<DbType, string> = {
  postgres: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  mssql: 'SQL Server',
  oracle: 'Oracle',
}
