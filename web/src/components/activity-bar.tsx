/**
 * Activity Bar - 最左侧窄栏
 * 纯图标竖排，切换左侧面板内容；底部放设置和用户
 */

'use client'

import { Database, History, Star, Settings, LogOut } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

export type PanelView = 'connections' | 'history' | 'favorites'

interface ActivityBarProps {
  activeView: PanelView
  collapsed: boolean
  onViewChange: (view: PanelView) => void
  onLogout: () => void
}

const TOP_ITEMS: Array<{ id: PanelView; icon: typeof Database; label: string }> = [
  { id: 'connections', icon: Database, label: '连接' },
  { id: 'history', icon: History, label: '历史' },
  { id: 'favorites', icon: Star, label: '收藏' },
]

export function ActivityBar({ activeView, collapsed, onViewChange, onLogout }: ActivityBarProps) {
  return (
    <TooltipProvider delay={300}>
      <div className="w-10 bg-card border-r border-border flex flex-col items-center py-2 shrink-0">
        {/* 顶部：视图切换 */}
        <div className="flex flex-col items-center gap-1">
          {TOP_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activeView === item.id
            const isVisible = isActive && !collapsed
            const label = isActive
              ? `${isVisible ? '收起' : '展开'}${item.label}`
              : item.label
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger
                  aria-pressed={isVisible}
                  className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
                    isVisible
                      ? 'bg-accent text-primary'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                  }`}
                  onClick={() => onViewChange(item.id)}
                >
                  <Icon className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">{label}</TooltipContent>
              </Tooltip>
            )
          })}
        </div>

        {/* 底部：设置 + 退出 */}
        <div className="mt-auto flex flex-col items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              className="w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
            >
              <Settings className="h-4 w-4" />
            </TooltipTrigger>
            <TooltipContent side="right">设置</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              className="w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
              onClick={onLogout}
            >
              <LogOut className="h-4 w-4" />
            </TooltipTrigger>
            <TooltipContent side="right">退出登录</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </TooltipProvider>
  )
}
