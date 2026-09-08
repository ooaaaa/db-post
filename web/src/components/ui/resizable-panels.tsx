"use client"

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import { cn } from "@/lib/utils"

export interface ResizablePanelsLayout {
  size: number
  firstCollapsed: boolean
  secondCollapsed: boolean
}

interface ResizablePanelsProps {
  direction: "horizontal" | "vertical"
  first: ReactNode
  second: ReactNode
  layout: ResizablePanelsLayout
  defaultSize: number
  minSize: number
  secondMinSize: number
  firstLabel: string
  secondLabel: string
  firstCollapsedSize?: number
  secondCollapsedSize?: number
  className?: string
  onLayoutChange: (layout: ResizablePanelsLayout) => void
  onLayoutCommit: (layout: ResizablePanelsLayout) => void
}

export function ResizablePanels({
  direction,
  first,
  second,
  layout,
  defaultSize,
  minSize,
  secondMinSize,
  firstLabel,
  secondLabel,
  firstCollapsedSize = 0,
  secondCollapsedSize = 0,
  className,
  onLayoutChange,
  onLayoutCommit,
}: ResizablePanelsProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const sizeRef = useRef(layout.size)
  const [containerSize, setContainerSize] = useState(0)
  const horizontal = direction === "horizontal"
  const collapsed = layout.firstCollapsed || layout.secondCollapsed

  useEffect(() => {
    sizeRef.current = layout.size
  }, [layout.size])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => {
      setContainerSize(horizontal ? entry.contentRect.width : entry.contentRect.height)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [horizontal])

  useEffect(() => () => {
    document.body.style.removeProperty("cursor")
    document.body.style.removeProperty("user-select")
  }, [])

  const maxSize = Math.max(minSize, containerSize - secondMinSize)
  const clampSize = (value: number) => Math.min(Math.max(value, minSize), maxSize)
  const effectiveSize = containerSize > 0 ? clampSize(layout.size) : layout.size

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (collapsed) return
    draggingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.style.cursor = horizontal ? "col-resize" : "row-resize"
    document.body.style.userSelect = "none"
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const pointer = horizontal ? event.clientX - rect.left : event.clientY - rect.top
    const size = clampSize(pointer)
    sizeRef.current = size
    onLayoutChange({ size, firstCollapsed: false, secondCollapsed: false })
  }

  const finishResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    document.body.style.removeProperty("cursor")
    document.body.style.removeProperty("user-select")
    onLayoutCommit({ size: sizeRef.current, firstCollapsed: false, secondCollapsed: false })
  }

  const commitSize = (size: number) => {
    const next = { size: clampSize(size), firstCollapsed: false, secondCollapsed: false }
    sizeRef.current = next.size
    onLayoutChange(next)
    onLayoutCommit(next)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (collapsed) return
    const step = event.shiftKey ? 40 : 10
    if ((horizontal && event.key === "ArrowLeft") || (!horizontal && event.key === "ArrowUp")) {
      event.preventDefault()
      commitSize(sizeRef.current - step)
    }
    if ((horizontal && event.key === "ArrowRight") || (!horizontal && event.key === "ArrowDown")) {
      event.preventDefault()
      commitSize(sizeRef.current + step)
    }
    if (event.key === "Home") {
      event.preventDefault()
      commitSize(minSize)
    }
    if (event.key === "Enter") {
      event.preventDefault()
      commitSize(defaultSize)
    }
  }

  const firstStyle: CSSProperties = layout.firstCollapsed
    ? { flex: `0 0 ${firstCollapsedSize}px` }
    : layout.secondCollapsed
      ? { flex: "1 1 0" }
      : { flex: `0 0 ${effectiveSize}px` }
  const secondStyle: CSSProperties = layout.secondCollapsed
    ? { flex: `0 0 ${secondCollapsedSize}px` }
    : { flex: "1 1 0" }

  return (
    <div
      ref={containerRef}
      className={cn("flex min-h-0 min-w-0 overflow-hidden", horizontal ? "flex-row" : "flex-col", className)}
    >
      <div style={firstStyle} className="min-h-0 min-w-0 overflow-hidden">
        {first}
      </div>
      <div
        role="separator"
        aria-label={`调整${firstLabel}与${secondLabel}的大小`}
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-valuemin={minSize}
        aria-valuemax={maxSize}
        aria-valuenow={layout.firstCollapsed ? 0 : effectiveSize}
        tabIndex={collapsed ? -1 : 0}
        className={cn(
          "relative z-20 shrink-0 touch-none outline-none",
          "after:absolute after:bg-border after:transition-colors hover:after:bg-primary/70 focus-visible:after:bg-primary",
          collapsed ? "cursor-default" : horizontal ? "cursor-col-resize" : "cursor-row-resize",
          horizontal
            ? "w-1.5 after:inset-y-0 after:left-1/2 after:w-px"
            : "h-1.5 after:inset-x-0 after:top-1/2 after:h-px",
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishResize}
        onPointerCancel={finishResize}
        onDoubleClick={() => !collapsed && commitSize(defaultSize)}
        onKeyDown={handleKeyDown}
      />
      <div style={secondStyle} className="min-h-0 min-w-0 overflow-hidden">
        {second}
      </div>
    </div>
  )
}
