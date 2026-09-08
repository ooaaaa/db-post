/**
 * URL 状态同步（路径式）
 *
 * 格式：
 *   /#/{dbType}/{connName}/{schema.object}?kind={tabType}&tab={tabId}&view={panelView}
 *   /#/query/{tabLabel}?db={dbType}&conn={connName}&tab={tabId}&view={panelView}
 *
 * 完整 tabs 状态存 localStorage，URL 保存连接和活动 Tab 的定位信息。
 */

import type { PanelView } from '@/components/activity-bar'

// === localStorage 持久化 ===

const TABS_KEY = 'dbx:tabs-state'

export interface SerializedTab {
  id: string
  type: 'sql' | 'structure'
  label: string
  connId?: string
  initialSql?: string
  tableName?: string
  schema?: string
  preview?: boolean
}

export interface TabsState {
  tabs: SerializedTab[]
  activeTab: string
  panelView: PanelView
}

/** 保存完整 tabs 状态到 localStorage */
export function saveTabsState(state: TabsState): void {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(state))
  } catch {
    // 存储满了静默忽略
  }
}

/** 从 localStorage 恢复 tabs 状态 */
export function loadTabsState(): TabsState | null {
  try {
    const raw = localStorage.getItem(TABS_KEY)
    if (!raw) return null
    const state = JSON.parse(raw) as TabsState
    if (!Array.isArray(state.tabs)) return null
    return state
  } catch {
    return null
  }
}

// === URL hash 编解码 ===

export interface UrlLocation {
  /** 数据库类型 */
  dbType?: string
  /** 连接名 */
  connName?: string
  /** schema（默认 public） */
  schema?: string
  /** 对象名（表名等） */
  objectName?: string
  /** 查询 tab 的 label */
  queryLabel?: string
  /** 稳定的 Tab 标识 */
  tabId?: string
  /** Tab 类型，用于区分数据预览和表结构 */
  tabType?: 'sql' | 'structure'
  /** 左侧面板 */
  panelView?: PanelView
}

/** 编码当前位置到 URL hash */
export function encodeToUrl(loc: UrlLocation): void {
  if (typeof window === 'undefined') return

  let path = ''
  if (loc.queryLabel) {
    path = `/query/${encodeURIComponent(loc.queryLabel)}`
  } else if (loc.dbType && loc.connName) {
    path = `/${encodeURIComponent(loc.dbType)}/${encodeURIComponent(loc.connName)}`
    if (loc.objectName) {
      const schemaPrefix = loc.schema && loc.schema !== 'public' ? `${loc.schema}.` : ''
      path += `/${encodeURIComponent(schemaPrefix + loc.objectName)}`
    }
  }

  const params = new URLSearchParams()
  if (loc.tabId) params.set('tab', loc.tabId)
  if (loc.tabType) params.set('kind', loc.tabType)
  if (loc.queryLabel && loc.dbType) params.set('db', loc.dbType)
  if (loc.queryLabel && loc.connName) params.set('conn', loc.connName)
  if (loc.panelView && loc.panelView !== 'connections') {
    params.set('view', loc.panelView)
  }
  const query = params.toString()
  const hash = `#${path}${query ? '?' + query : ''}`

  if (window.location.hash !== hash) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
  }
}

/** 从 URL hash 解码位置信息 */
export function decodeFromUrl(): UrlLocation | null {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash
  if (!hash || hash === '#') return null

  const raw = hash.slice(1)
  const [path, queryStr] = raw.split('?')
  const params = new URLSearchParams(queryStr || '')
  const panelView = (params.get('view') || 'connections') as PanelView
  const tabId = params.get('tab') || undefined
  const kind = params.get('kind')
  const tabType = kind === 'sql' || kind === 'structure' ? kind : undefined
  const segments = path.split('/').filter(Boolean).map(decodeURIComponent)

  // /query/{label}?db={dbType}&conn={connName}&tab={tabId}
  if (segments[0] === 'query' && segments[1]) {
    return {
      queryLabel: segments[1],
      dbType: params.get('db') || undefined,
      connName: params.get('conn') || undefined,
      tabId,
      tabType,
      panelView,
    }
  }

  // /{dbType}/{connName}/{schema.object}?kind={tabType}&tab={tabId}
  if (segments.length >= 2) {
    const dbType = segments[0]
    const connName = segments[1]
    let schema: string | undefined
    let objectName: string | undefined

    if (segments[2]) {
      const objStr = segments[2]
      const dotIdx = objStr.indexOf('.')
      if (dotIdx > 0) {
        schema = objStr.slice(0, dotIdx)
        objectName = objStr.slice(dotIdx + 1)
      } else {
        objectName = objStr
      }
    }

    return { dbType, connName, schema, objectName, tabId, tabType, panelView }
  }

  return { tabId, tabType, panelView }
}
