"use client";

import { useState, useEffect, useCallback } from "react";
import { Code, X, Plus, Command as CommandIcon, Table2 } from "lucide-react";
import { ActivityBar, type PanelView } from "@/components/activity-bar";
import { Sidebar } from "@/components/sidebar/index";
import { HistoryPanel } from "@/components/history-panel";
import { FavoritesPanel } from "@/components/favorites-panel";
import { SqlPanel } from "@/components/sql-panel";
import { TableStructurePanel } from "@/components/table-structure-panel";
import { AddConnectionDialog } from "@/components/add-connection-dialog";
import { CreateTableDialog } from "@/components/create-table-dialog";
import { CommandPalette, type Command } from "@/components/command-palette";
import { ResizablePanels } from "@/components/ui/resizable-panels";
import {
  getConnections,
  getWorkspaceLayoutPrefs,
  saveWorkspaceLayoutPrefs,
  type Connection,
} from "@/lib/store";
import { migrateFromLocalStorage } from "@/lib/storage/history-db";
import {
  clearStoredToken,
  getStoredToken,
  handleUnauthorized,
  verifyToken,
} from "@/lib/api/auth-session";
import {
  encodeToUrl,
  decodeFromUrl,
  saveTabsState,
  loadTabsState,
  type SerializedTab,
  type UrlLocation,
} from "@/lib/url-state";

interface TabItem {
  id: string;
  type: "sql" | "structure";
  label: string;
  /** 关联的连接 ID（双击表名打开时设置） */
  connId?: string;
  /** 初始 SQL（双击表名打开时设置，自动执行） */
  initialSql?: string;
  /** 是否为预览 tab（双击表名打开的，再次双击其他表会复用） */
  preview?: boolean;
  /** 结构面板用 */
  tableName?: string;
  schema?: string;
}

let tabCounter = 1;

/** 从 tabs 中提取最大的 sql-* 编号，用于恢复 counter */
function maxSqlTabNumber(tabs: TabItem[]): number {
  let max = 0;
  for (const t of tabs) {
    const m = t.id.match(/^sql-(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return max;
}

/** 使用 URL 中的稳定标识或语义位置定位已保存的 Tab */
function findTabFromUrl(
  tabs: TabItem[],
  connections: Connection[],
  location: UrlLocation | null,
  preferredTabId?: string,
): TabItem | undefined {
  if (!location) return undefined;

  if (location.tabId) {
    const exactTab = tabs.find((tab) => tab.id === location.tabId);
    if (exactTab) return exactTab;
  }

  const connectionRequested = Boolean(location.dbType && location.connName);
  const connection = connectionRequested
    ? connections.find(
        (item) => item.dbType === location.dbType && item.name === location.connName,
      )
    : undefined;
  if (connectionRequested && !connection) return undefined;

  const preferredTab = tabs.find((tab) => tab.id === preferredTabId);
  const orderedTabs = preferredTab
    ? [preferredTab, ...tabs.filter((tab) => tab.id !== preferredTab.id)]
    : tabs;
  const matchesConnection = (tab: TabItem) => !connection || tab.connId === connection.id;
  const matchesType = (tab: TabItem) => !location.tabType || tab.type === location.tabType;

  if (location.objectName) {
    const schema = location.schema ?? "public";
    return orderedTabs.find((tab) => {
      const objectName = tab.tableName ?? (tab.type === "sql" ? tab.label : undefined);
      return matchesConnection(tab)
        && matchesType(tab)
        && objectName === location.objectName
        && (tab.schema ?? "public") === schema;
    });
  }

  if (location.queryLabel) {
    return orderedTabs.find(
      (tab) => tab.type === "sql"
        && tab.label === location.queryLabel
        && matchesConnection(tab),
    );
  }

  return undefined;
}

export default function Home() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [tabs, setTabs] = useState<TabItem[]>(() => {
    if (typeof window === 'undefined') return [{ id: 'sql-1', type: 'sql' as const, label: '查询 1' }];
    const saved = loadTabsState();
    if (saved && saved.tabs.length > 0) {
      const restored = saved.tabs.map((t) => ({ ...t } as TabItem));
      tabCounter = Math.max(1, maxSqlTabNumber(restored));
      return restored;
    }
    return [{ id: 'sql-1', type: 'sql' as const, label: '查询 1' }];
  });
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window === 'undefined') return 'sql-1';
    const saved = loadTabsState();
    if (!saved || saved.tabs.length === 0) return 'sql-1';

    const restoredTabs = saved.tabs.map((tab) => ({ ...tab } as TabItem));
    const urlTab = findTabFromUrl(
      restoredTabs,
      getConnections(),
      decodeFromUrl(),
      saved.activeTab,
    );
    if (urlTab) return urlTab.id;
    return restoredTabs.some((tab) => tab.id === saved.activeTab)
      ? saved.activeTab
      : restoredTabs[0].id;
  });
  const [showAddConn, setShowAddConn] = useState(false);
  const [addConnFolderId, setAddConnFolderId] = useState<string | undefined>(undefined);
  const [editConn, setEditConn] = useState<Connection | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [ddlExecuted, setDdlExecuted] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showCreateTable, setShowCreateTable] = useState(false);
  // 建表对话框使用的连接（取第一个连接，或当前 table tab 的连接）
  const [createTableConnId, setCreateTableConnId] = useState<string | undefined>(undefined);
  // Activity Bar 面板视图
  const [panelView, setPanelView] = useState<PanelView>(() => {
    if (typeof window === 'undefined') return 'connections';
    const saved = loadTabsState();
    const urlLoc = decodeFromUrl();
    return urlLoc?.panelView ?? saved?.panelView ?? 'connections';
  });
  const [workspaceLayout, setWorkspaceLayout] = useState(() => getWorkspaceLayoutPrefs());
  const [initialUrlLocation] = useState<UrlLocation | null>(() => decodeFromUrl());
  const [urlStateReady, setUrlStateReady] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      // 鉴权跳转用整页跳转，避免依赖 App Router 挂载时机
      window.location.replace('/login');
      return;
    }

    setIsAuthenticated(true);
    // 迁移旧的 localStorage 历史到 IndexedDB
    migrateFromLocalStorage();

    // 后台校验已保存的 Token，失效时弹窗让用户重新输入
    verifyToken(token)
      .then((result) => {
        if (result === 'invalid') void handleUnauthorized();
      })
      .catch(() => {
        // 网络异常时保留本地 Token，错误交给具体请求提示
      });
  }, []);

  const handleLogout = () => {
    clearStoredToken();
    window.location.replace('/login');
  };

  const loadConnections = useCallback(() => {
    setConnections(getConnections());
    setUrlStateReady(true);
  }, []);

  useEffect(() => {
    loadConnections();
  }, [loadConnections]);

  // URL 定位完成后，再同步状态到 localStorage 和 URL hash
  useEffect(() => {
    if (!urlStateReady) return;

    const serializedTabs: SerializedTab[] = tabs.map((tab) => ({
      id: tab.id,
      type: tab.type,
      label: tab.label,
      connId: tab.connId,
      initialSql: tab.initialSql,
      tableName: tab.tableName,
      schema: tab.schema,
      preview: tab.preview,
    }));
    saveTabsState({ tabs: serializedTabs, activeTab, panelView });

    const currentTab = tabs.find((tab) => tab.id === activeTab);
    if (!currentTab) return;

    const connection = connections.find((item) => item.id === currentTab.connId);
    if (currentTab.type === 'structure') {
      if (!connection || !currentTab.tableName) return;
      encodeToUrl({
        dbType: connection.dbType,
        connName: connection.name,
        schema: currentTab.schema !== 'public' ? currentTab.schema : undefined,
        objectName: currentTab.tableName,
        tabId: currentTab.id,
        tabType: currentTab.type,
        panelView,
      });
      return;
    }

    if (connection && (currentTab.tableName || currentTab.preview)) {
      encodeToUrl({
        dbType: connection.dbType,
        connName: connection.name,
        schema: currentTab.schema !== 'public' ? currentTab.schema : undefined,
        objectName: currentTab.tableName ?? currentTab.label,
        tabId: currentTab.id,
        tabType: currentTab.type,
        panelView,
      });
      return;
    }

    encodeToUrl({
      queryLabel: currentTab.label,
      dbType: connection?.dbType,
      connName: connection?.name,
      tabId: currentTab.id,
      tabType: currentTab.type,
      panelView,
    });
  }, [tabs, activeTab, panelView, connections, urlStateReady]);

  const addSqlTab = useCallback(() => {
    tabCounter++;
    const tab: TabItem = { id: `sql-${tabCounter}`, type: "sql", label: `查询 ${tabCounter}` };
    setTabs((t) => [...t, tab]);
    setActiveTab(tab.id);
  }, []);

  /** 从历史/收藏选中 SQL：填入当前 tab 或新建 tab */
  const handleSelectSql = useCallback((sql: string) => {
    // 如果当前 tab 是 sql 类型，直接用（通过 key 变化触发重载）
    // 简单方案：新建 tab
    tabCounter++;
    const tab: TabItem = { id: `sql-${tabCounter}`, type: "sql", label: `查询 ${tabCounter}`, initialSql: sql };
    setTabs((t) => [...t, tab]);
    setActiveTab(tab.id);
  }, []);

  const openTableTab = (connId: string, tableName: string, schema: string) => {
    const sql = schema === 'public'
      ? `SELECT * FROM "${tableName}" LIMIT 100`
      : `SELECT * FROM "${schema}"."${tableName}" LIMIT 100`;
    // 找到已有的预览 tab 进行复用
    const previewTab = tabs.find((t) => t.preview);
    if (previewTab) {
      // 复用预览 tab：更新内容
      setTabs((t) => t.map((tab) =>
        tab.id === previewTab.id
          ? { ...tab, label: tableName, connId, initialSql: sql, tableName, schema }
          : tab
      ));
      setActiveTab(previewTab.id);
      return;
    }
    // 新建预览 tab
    tabCounter++;
    const tab: TabItem = {
      id: `sql-${tabCounter}`,
      type: "sql",
      label: tableName,
      connId,
      initialSql: sql,
      preview: true,
      tableName,
      schema,
    };
    setTabs((t) => [...t, tab]);
    setActiveTab(tab.id);
  };

  /** 将预览 tab 固定为正式 tab（编辑器内容被修改时调用） */
  const pinTab = useCallback((tabId: string) => {
    setTabs((t) => t.map((tab) =>
      tab.id === tabId ? { ...tab, preview: false, initialSql: undefined } : tab
    ));
  }, []);

  /** 打开表结构面板 */
  const openStructureTab = useCallback((connId: string, tableName: string, schema: string) => {
    const existingId = `struct-${connId}-${schema}-${tableName}`;
    const existing = tabs.find((t) => t.id === existingId);
    if (existing) {
      setActiveTab(existingId);
      return;
    }
    const tab: TabItem = {
      id: existingId,
      type: "structure",
      label: `${tableName} (结构)`,
      connId,
      tableName,
      schema,
    };
    setTabs((t) => [...t, tab]);
    setActiveTab(tab.id);
  }, [tabs]);

  const closeTab = useCallback((tabId: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      setActiveTab((cur) => (cur === tabId && next.length > 0 ? next[next.length - 1].id : cur));
      return next;
    });
  }, []);

  // 命令列表（命令面板 + 快捷键共用）
  const commands: Command[] = [
    { id: "new-query", label: "新建查询", shortcut: "⌘N", keywords: "new query tab 新建 查询", action: addSqlTab },
    { id: "close-tab", label: "关闭当前 Tab", shortcut: "⌘W", keywords: "close tab 关闭", action: () => { if (activeTab) closeTab(activeTab); } },
    { id: "add-connection", label: "添加连接", shortcut: "", keywords: "add connection 连接", action: () => { setEditConn(null); setAddConnFolderId(undefined); setShowAddConn(true); } },
    { id: "create-table", label: "新建表", shortcut: "", keywords: "create table ddl 建表 新建表", action: () => { setCreateTableConnId(connections[0]?.id); setShowCreateTable(true); } },
    { id: "logout", label: "退出登录", shortcut: "", keywords: "logout 退出", action: handleLogout },
  ];

  // 全局快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      // Cmd/Ctrl + K：命令面板
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      // Cmd/Ctrl + N：新建查询
      if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        addSqlTab();
        return;
      }
      // Cmd/Ctrl + W：关闭当前 Tab
      if (mod && e.key.toLowerCase() === "w") {
        e.preventDefault();
        setActiveTab((cur) => { if (cur) closeTab(cur); return cur; });
        return;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [addSqlTab, closeTab]);

  const handleTabConnectionChange = useCallback((connectionId: string) => {
    setTabs((currentTabs) => currentTabs.map((tab) =>
      tab.id === activeTab ? { ...tab, connId: connectionId } : tab
    ));
  }, [activeTab]);

  const currentTabData = tabs.find((t) => t.id === activeTab);
  const currentTabConnection = connections.find(
    (connection) => connection.id === currentTabData?.connId,
  );
  const urlConnection = connections.find(
    (connection) => connection.dbType === initialUrlLocation?.dbType
      && connection.name === initialUrlLocation.connName,
  );
  const urlObjectMatchesActiveTab = Boolean(
    initialUrlLocation?.objectName
      && currentTabData
      && (!initialUrlLocation.tabId || initialUrlLocation.tabId === currentTabData.id)
      && (!initialUrlLocation.tabType || initialUrlLocation.tabType === currentTabData.type)
      && (currentTabData.tableName ?? (currentTabData.type === 'sql' ? currentTabData.label : undefined))
        === initialUrlLocation.objectName,
  );
  const activeConnectionId = currentTabConnection?.id
    ?? (urlObjectMatchesActiveTab ? urlConnection?.id : undefined);
  const activeTableName = currentTabData?.tableName
    ?? (urlObjectMatchesActiveTab ? initialUrlLocation?.objectName : undefined);
  const activeSchema = activeTableName
    ? currentTabData?.schema
      ?? (urlObjectMatchesActiveTab ? initialUrlLocation?.schema : undefined)
      ?? 'public'
    : undefined;

  const handlePanelViewChange = (view: PanelView) => {
    const sidebarCollapsed = view === panelView
      ? !workspaceLayout.sidebarCollapsed
      : false;
    const next = { ...workspaceLayout, sidebarCollapsed };
    setPanelView(view);
    setWorkspaceLayout(next);
    saveWorkspaceLayoutPrefs(next);
  };

  if (!isAuthenticated) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="text-muted-foreground text-sm">加载中...</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-background">
      <div className="flex flex-1 overflow-hidden">
        {/* Activity Bar */}
        <ActivityBar
          activeView={panelView}
          collapsed={workspaceLayout.sidebarCollapsed}
          onViewChange={handlePanelViewChange}
          onLogout={handleLogout}
        />

        <ResizablePanels
          direction="horizontal"
          className="flex-1"
          layout={{
            size: workspaceLayout.sidebarSize,
            firstCollapsed: workspaceLayout.sidebarCollapsed,
            secondCollapsed: false,
          }}
          defaultSize={240}
          minSize={200}
          secondMinSize={480}
          firstLabel="侧边栏"
          secondLabel="主工作区"
          onLayoutChange={(layout) => setWorkspaceLayout((current) => ({
            ...current,
            sidebarSize: layout.size,
            sidebarCollapsed: layout.firstCollapsed,
          }))}
          onLayoutCommit={(layout) => saveWorkspaceLayoutPrefs({
            sidebarSize: layout.size,
            sidebarCollapsed: layout.firstCollapsed,
          })}
          first={
        <aside className="h-full flex flex-col bg-sidebar">
          {panelView === 'connections' && (
            <Sidebar
              connections={connections}
              onOpenTable={openTableTab}
              onOpenStructure={openStructureTab}
              onRefresh={loadConnections}
              onAddConnection={(folderId) => {
                setEditConn(null);
                setAddConnFolderId(folderId);
                setShowAddConn(true);
              }}
              onEditConnection={(conn) => {
                setEditConn(conn);
                setAddConnFolderId(undefined);
                setShowAddConn(true);
              }}
              activeConnectionId={activeConnectionId}
              activeTableName={activeTableName}
              activeSchema={activeSchema}
              ddlExecuted={ddlExecuted}
            />
          )}
          {panelView === 'history' && (
            <HistoryPanel
              connections={connections}
              onSelect={handleSelectSql}
            />
          )}
          {panelView === 'favorites' && (
            <FavoritesPanel
              connections={connections}
              onSelect={handleSelectSql}
            />
          )}
        </aside>
          }
          second={
        <main className="h-full flex flex-col overflow-hidden">
          {/* Tab 栏 */}
          <div className="h-9 bg-card/50 border-b border-border flex items-center px-1 shrink-0">
            {/* 标签列表 */}
            <div className="flex items-center gap-0 flex-1 min-w-0 overflow-x-auto">
              {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <div
                    key={tab.id}
                    className={`group flex items-center gap-1.5 px-3 h-full text-xs cursor-pointer shrink-0 border-b-2 transition-all ${
                      isActive
                        ? "border-primary text-foreground bg-background"
                        : "border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/50"
                    }`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    {tab.type === "structure" ? (
                      <Table2 className={`h-3 w-3 ${isActive ? 'text-primary' : 'text-muted-foreground'}`} />
                    ) : (
                      <Code className={`h-3 w-3 ${isActive ? 'text-primary' : 'text-muted-foreground'}`} />
                    )}
                    <span className={`text-[12px] ${tab.preview ? 'italic' : ''}`}>{tab.label}</span>
                    <button
                      className={`ml-0.5 rounded-sm p-0.5 transition-colors ${
                        isActive
                          ? 'text-muted-foreground hover:text-foreground hover:bg-accent'
                          : 'opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground'
                      }`}
                      onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
              {/* 新建查询 */}
              <button
                onClick={addSqlTab}
                className="ml-0.5 w-6 h-6 flex items-center justify-center rounded-md shrink-0 text-muted-foreground hover:text-primary hover:bg-accent transition-colors"
                title="新建查询 (⌘N)"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 右侧：命令面板 */}
            <div className="flex items-center gap-1 pl-2 shrink-0">
              <button
                onClick={() => setPaletteOpen(true)}
                className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-accent transition-colors"
                title="命令面板 (⌘K)"
              >
                <CommandIcon className="h-3 w-3" />
                <kbd className="text-[10px] font-mono">⌘K</kbd>
              </button>
            </div>
          </div>

          {/* Tab 内容 */}
          {currentTabData?.type === "sql" && (
            <SqlPanel
              key={currentTabData.id}
              tabId={currentTabData.id}
              connections={connections}
              initialConnId={currentTabData.connId}
              initialSql={currentTabData.initialSql}
              autoExecute={!!currentTabData.initialSql}
              onContentChange={currentTabData.preview ? () => pinTab(currentTabData.id) : undefined}
              onConnectionChange={handleTabConnectionChange}
            />
          )}
          {currentTabData?.type === "structure" && currentTabConnection && currentTabData.tableName && (
            <TableStructurePanel
              key={currentTabData.id}
              conn={currentTabConnection}
              tableName={currentTabData.tableName}
              schema={currentTabData.schema || "public"}
            />
          )}
          {tabs.length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-3">
              <div className="w-12 h-12 rounded-xl bg-accent flex items-center justify-center">
                <Code className="h-5 w-5 text-muted-foreground/60" />
              </div>
              <div className="text-center">
                <p className="text-sm">开始使用</p>
                <p className="text-xs text-muted-foreground/60 mt-1">点击「新建查询」或双击左侧表名</p>
              </div>
            </div>
          )}
        </main>
          }
        />
      </div>

      {/* 状态栏 */}
      <footer className="h-6 bg-card/80 border-t border-border flex items-center px-3 text-[10px] text-muted-foreground/60 shrink-0">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/60" />
            {connections.length} 个连接
          </span>
        </div>
        <span className="ml-auto">DBX v0.2.0</span>
      </footer>

      <AddConnectionDialog
        open={showAddConn}
        onOpenChange={(o) => {
          setShowAddConn(o);
          if (!o) {
            setAddConnFolderId(undefined);
            setEditConn(null);
          }
        }}
        onSaved={loadConnections}
        folderId={addConnFolderId}
        editConn={editConn}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />

      <CreateTableDialog
        open={showCreateTable}
        onOpenChange={setShowCreateTable}
        conn={connections.find((c) => c.id === createTableConnId) ?? null}
        schema="public"
        onCreated={() => { loadConnections(); setDdlExecuted((n) => n + 1); }}
      />
    </div>
  );
}
