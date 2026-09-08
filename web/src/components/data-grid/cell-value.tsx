/**
 * CellValue - 统一单元格值渲染
 * 根据值类型和列类型展示不同样式
 */

'use client'

import { getCellColor } from '@/lib/postgres/type-colors'

interface CellValueProps {
  value: unknown
  /** 列的数据类型（用于配色） */
  columnType?: string
}

export function CellValue({ value, columnType }: CellValueProps) {
  // NULL
  if (value === null || value === undefined) {
    return <span className="text-muted-foreground/55 italic text-[10px]">NULL</span>
  }

  // 空字符串
  if (value === '') {
    return <span className="text-muted-foreground/45 italic text-[10px]">(empty)</span>
  }

  // 布尔值
  if (typeof value === 'boolean') {
    return <span className="block text-center text-cell-boolean">{String(value)}</span>
  }

  // 原生数值保持中性并右对齐，颜色留给选中与交互状态
  if (typeof value === 'number') {
    return <span className="block text-right tabular-nums text-foreground">{String(value)}</span>
  }

  // 对象/数组（JSON）
  if (typeof value === 'object') {
    const json = JSON.stringify(value)
    return (
      <span className="text-cell-json max-w-[300px] truncate block" title={json}>
        {json}
      </span>
    )
  }

  const str = String(value)
  const color = columnType ? getCellColor(columnType) : 'text-cell-string'

  // DECIMAL / BIGINT 等驱动通常以字符串返回，也应按数值方式展示
  if (color === 'text-cell-int' || color === 'text-cell-float') {
    return <span className="block text-right tabular-nums text-foreground">{str}</span>
  }
  if (color === 'text-cell-boolean') {
    return <span className="block text-center text-cell-boolean">{str}</span>
  }
  if (color === 'text-cell-datetime') {
    return <span className="block tabular-nums text-cell-datetime">{str}</span>
  }
  if (color === 'text-cell-json') {
    return <span className="block max-w-[300px] truncate text-cell-json" title={str}>{str}</span>
  }
  if (color === 'text-cell-uuid') {
    return <span className="block text-cell-uuid">{str}</span>
  }

  return <span className="text-foreground">{str}</span>
}
