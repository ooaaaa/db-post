"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import {
  Play,
  Loader2,
  Wand2,
  Star,
  AlertCircle,
  Save,
  Settings2,
  TerminalSquare,
  X,
  Copy,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@/components/ui/button";
import { ConfirmPopover } from "@/components/ui/confirm-popover";
import { ResizablePanels, type ResizablePanelsLayout } from "@/components/ui/resizable-panels";
import { SqlEditor, type SqlEditorHandle, type SqlSchema } from "@/components/sql-editor";
import { DataGrid, type ColumnMeta, type HeaderDisplayConfig, type PendingChange, type SortState, type FilterState } from "@/components/data-grid";
import { executeSql, fetchColumns, fetchTables, fetchTableColumns, type SqlResult, type ColumnInfo } from "@/lib/postgres";
import {
  saveEditorContent,
  getEditorContent,
  addFavorite,
  getWorkspaceLayoutPrefs,
  saveWorkspaceLayoutPrefs,
  type Connection,
} from "@/lib/store";
import { addQueryHistory } from "@/lib/storage/history-db";
import { resolveTableFromSQL } from "@/lib/sql-parser";
import { setOrderBy, parseOrderBy, setFilter, parseFilter } from "@/lib/sql-rewriter";
import { postgresDialect } from "@/lib/adapters/postgres";
import { guardSql, loadGuardConfig, type GuardResult } from "@/lib/sql-guard";
import { ResultToolbar } from "@/components/result-toolbar";
import { format as formatSql } from "sql-formatter";

const AFFECTED_ROW_COMMANDS = new Set([
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "COPY",
]);

function getExecutionDetail(result: SqlResult): string {
  const command = result.command?.toUpperCase();
  if (command && AFFECTED_ROW_COMMANDS.has(command)) return `影响 ${result.rowCount} 行`;
  if (result.message) return result.message;
  if (result.rowCount > 0) return `影响 ${result.rowCount} 行`;
  return "命令已完成";
}

interface SqlPanelProps {
  tabId: string;
  connections: Connection[];
  /** 初始选中的连接 ID */
  initialConnId?: string;
  /** 初始 SQL（双击表名打开时设置） */
  initialSql?: string;
  /** 是否自动执行 initialSql */
  autoExecute?: boolean;
  /** 编辑器内容变更时回调（用于将预览 tab 固定） */
  onContentChange?: () => void;
  /** 当前连接变化时回调（用于同步 Tab 和 URL） */
  onConnectionChange?: (connectionId: string) => void;
}

export function SqlPanel({
  tabId,
  connections,
  initialConnId,
  initialSql,
  autoExecute,
  onContentChange,
  onConnectionChange,
}: SqlPanelProps) {
  const editorRef = useRef<SqlEditorHandle>(null);
  const [workspaceLayout, setWorkspaceLayout] = useState(() => getWorkspaceLayoutPrefs());
  const [connId, setConnId] = useState(() =>
    initialConnId || getEditorContent(tabId)?.connectionId || ""
  );
  const [loading, setLoading] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saved" | "unsaved" | "saving">("saved");
  const [hasSelection, setHasSelection] = useState(false);
  const [favoritePopoverOpen, setFavoritePopoverOpen] = useState(false);
  const [favoriteName, setFavoriteName] = useState("");

  // 结果状态（单一结果，执行即替换）
  const [result, setResult] = useState<SqlResult | null>(null);
  const [resultError, setResultError] = useState<string | null>(null);
  const [resultDuration, setResultDuration] = useState<number>(0);
  const [lastSql, setLastSql] = useState("");

  // 元数据增强
  const [columnMeta, setColumnMeta] = useState<ColumnMeta[] | undefined>(undefined);
  const [metaLoading, setMetaLoading] = useState(false);

  // 表格设置
  const [headerDisplayConfig, setHeaderDisplayConfig] = useState<HeaderDisplayConfig>({ name: true, type: true, comment: true });
  const [showConstraints, setShowConstraints] = useState(true);

  // 编辑暂存
  const [pendingChanges, setPendingChanges] = useState<PendingChange[]>([]);
  const [commitLoading, setCommitLoading] = useState(false);
  const [sqlPreviewOpen, setSqlPreviewOpen] = useState(false);

  // SQL 安全拦截
  const [guardResult, setGuardResult] = useState<GuardResult | null>(null);
  const [guardPendingSql, setGuardPendingSql] = useState("");
  const [guardLimitInfo, setGuardLimitInfo] = useState<string | null>(null);

  // 编辑器设置
  const [keywordCase, setKeywordCase] = useState<'lower' | 'upper'>(() => {
    if (typeof window === 'undefined') return 'lower';
    return (localStorage.getItem('dbx:keyword-case') as 'lower' | 'upper') || 'lower';
  });

  // 是否可回溯
  const [tableInfo, setTableInfo] = useState<{ schema: string; table: string } | null>(null);
  // 当前服务端排序状态（可回溯查询专用）
  const [sort, setSort] = useState<SortState>([]);
  // 当前服务端过滤状态（可回溯查询专用）
  const [columnFilters, setColumnFilters] = useState<FilterState>([]);

  const activeConnId = connId || connections[0]?.id || "";
  const activeConn = connections.find((c) => c.id === activeConnId);

  useEffect(() => {
    if (activeConnId && activeConnId !== initialConnId) {
      onConnectionChange?.(activeConnId);
    }
  }, [activeConnId, initialConnId, onConnectionChange]);

  // SQL 补全 schema 数据
  const [sqlSchema, setSqlSchema] = useState<SqlSchema | undefined>(undefined);

  // 连接变化时加载补全 schema
  useEffect(() => {
    if (!activeConn) { setSqlSchema(undefined); return; }
    let cancelled = false;
    (async () => {
      try {
        const tables = await fetchTables(activeConn);
        if (cancelled) return;
        const entries = await Promise.all(
          tables.map(async (t) => {
            const cols = await fetchTableColumns(activeConn, t.name);
            return [t.name, cols.map((c) => c.name)] as [string, string[]];
          })
        );
        if (cancelled) return;
        setSqlSchema(Object.fromEntries(entries));
      } catch {
        if (!cancelled) setSqlSchema(undefined);
      }
    })();
    return () => { cancelled = true; };
  }, [activeConn]);


  // 编辑器初始值
  const [initialValue] = useState(() => {
    if (initialSql) return initialSql;
    const saved = getEditorContent(tabId);
    return saved?.content ?? "";
  });

  // 自动执行（双击表名打开时）
  const autoExecutedRef = useRef(false);
  useEffect(() => {
    if (autoExecute && initialSql && activeConn && !autoExecutedRef.current) {
      autoExecutedRef.current = true;
      // 等编辑器挂载
      setTimeout(() => executeQuery(initialSql), 100);
    }
    // executeQuery 是稳定的，且这里只想初始化时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoExecute, initialSql, activeConn]);

  // 从编辑器内容推断当前主表名（用于补全优先级）
  const [inferredTable, setInferredTable] = useState<string | null>(() => {
    if (initialSql) {
      const res = resolveTableFromSQL(initialSql);
      return res.resolvable ? res.table : null;
    }
    return null;
  });

  const handleAutoSave = useCallback(
    (content: string) => {
      saveEditorContent(tabId, content, activeConnId);
      setSaveStatus("saved");

      const resolution = content ? resolveTableFromSQL(content) : null;
      const nextTable = resolution?.resolvable ? resolution.table : null;
      setInferredTable((current) => current === nextTable ? current : nextTable);
    },
    [tabId, activeConnId]
  );

  // 编辑周期内只在首次变更时更新 React，连续输入不触发父组件回调
  const handleEditorDirty = useCallback(() => {
    setSaveStatus((current) => current === "unsaved" ? current : "unsaved");
    onContentChange?.();
  }, [onContentChange]);

  // 优先用执行结果的 tableInfo，其次用推断的
  const completionTable = tableInfo?.table ?? inferredTable ?? undefined;

  // === 执行查询 ===
  const executeQuery = useCallback(
    async (sqlText: string) => {
      if (!activeConn || !sqlText.trim()) return;

      setLoading(true);
      setResultError(null);
      setResult(null);
      setColumnMeta(undefined);
      setPendingChanges([]);
      setTableInfo(null);
      setLastSql(sqlText);

      try {
        const r = await executeSql(activeConn, sqlText);
        setResult(r);
        setResultDuration(r.duration);

        // 写入 IndexedDB 历史
        addQueryHistory({
          connId: activeConn.id,
          sql: sqlText,
          duration: r.duration,
          status: 'success',
          rowCount: r.rowCount,
          columns: r.columns.map((c) => c.name),
          rows: r.rows,
        });

        // 判定可回溯性，异步加载元数据
        const resolution = resolveTableFromSQL(sqlText);
        if (resolution.resolvable) {
          setTableInfo({ schema: resolution.schema, table: resolution.table });
          setSort(parseOrderBy(sqlText));
          setColumnFilters(parseFilter(sqlText));
          loadColumnMeta(activeConn, resolution.schema, resolution.table);
        } else {
          setSort([]);
          setColumnFilters([]);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setResultError(msg);
        setResultDuration(0);
        addQueryHistory({
          connId: activeConn.id,
          sql: sqlText,
          duration: 0,
          status: 'error',
          error: msg,
          rowCount: 0,
        });
      } finally {
        setLoading(false);
      }
    },
    [activeConn]
  );

  // 异步加载列元数据
  const loadColumnMeta = async (conn: Connection, schema: string, table: string) => {
    setMetaLoading(true);
    try {
      const cols: ColumnInfo[] = await fetchColumns(conn, table, schema);
      setColumnMeta(cols.map((c) => ({
        name: c.name,
        type: c.type,
        nullable: c.nullable,
        isPrimaryKey: c.isPrimaryKey,
        isForeignKey: c.isForeignKey,
        comment: c.comment,
        defaultValue: c.defaultValue,
      })));
    } catch {
      // 元数据加载失败静默退化
      setColumnMeta(undefined);
    } finally {
      setMetaLoading(false);
    }
  };


  // === 编辑操作 ===
  const handleCellEdit = useCallback((change: PendingChange) => {
    setPendingChanges((prev) => [...prev, change]);
    // 更新本地展示数据
    if (result) {
      const newRows = [...result.rows];
      newRows[change.rowIdx] = { ...newRows[change.rowIdx], [change.column]: change.newValue };
      setResult({ ...result, rows: newRows });
    }
  }, [result]);

  const commitChanges = async () => {
    if (!activeConn || !tableInfo || pendingChanges.length === 0) return;
    const pkCol = columnMeta?.find((c) => c.isPrimaryKey);
    if (!pkCol) return;

    setCommitLoading(true);
    try {
      for (const change of pendingChanges) {
        const row = result?.rows[change.rowIdx];
        const pkValue = row?.[pkCol.name];
        const val = change.newValue === null ? 'NULL'
          : `'${String(change.newValue).replace(/'/g, "''")}'`;
        const pkVal = typeof pkValue === 'number' ? pkValue : `'${pkValue}'`;
        const sql = `UPDATE "${tableInfo.schema}"."${tableInfo.table}" SET "${change.column}" = ${val} WHERE "${pkCol.name}" = ${pkVal}`;
        await executeSql(activeConn, sql);
      }
      setPendingChanges([]);
      // 刷新数据
      if (lastSql) executeQuery(lastSql);
    } catch (err) {
      setResultError('提交失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setCommitLoading(false);
    }
  };

  const discardChanges = () => {
    setPendingChanges([]);
    if (lastSql) executeQuery(lastSql);
  };

  // 生成变更 SQL 列表
  const generateChangeSqls = useCallback((): string[] => {
    if (!tableInfo || pendingChanges.length === 0) return [];
    const pkCol = columnMeta?.find((c) => c.isPrimaryKey);
    if (!pkCol) return [];

    const tablePath = tableInfo.schema === 'public'
      ? `"${tableInfo.table}"`
      : `"${tableInfo.schema}"."${tableInfo.table}"`;

    return pendingChanges.map((change) => {
      const row = result?.rows[change.rowIdx];
      const pkValue = row?.[pkCol.name];
      const val = change.newValue === null ? 'NULL'
        : `'${String(change.newValue).replace(/'/g, "''")}'`;
      const pkVal = typeof pkValue === 'number' ? pkValue : `'${pkValue}'`;
      return `UPDATE ${tablePath} SET "${change.column}" = ${val} WHERE "${pkCol.name}" = ${pkVal};`;
    });
  }, [tableInfo, pendingChanges, columnMeta, result]);

  // === 工具栏操作 ===
  const executeWithGuard = useCallback((sqlText: string) => {
    if (!sqlText.trim()) return;

    setGuardResult(null);
    setGuardPendingSql("");
    const config = loadGuardConfig();
    const safeMode = activeConn?.safeMode ?? 'safe';
    const guard = guardSql(sqlText, config, postgresDialect, safeMode);

    if (guard.blocked) {
      setResultError(guard.blockReason ?? '操作被拦截');
      return;
    }

    if (!guard.allowed) {
      setGuardResult(guard);
      setGuardPendingSql(sqlText);
      return;
    }

    if (guard.modified && guard.modifiedSql) {
      setGuardLimitInfo(guard.modifyReason ?? null);
      executeQuery(guard.modifiedSql);
      return;
    }

    setGuardLimitInfo(null);
    executeQuery(sqlText);
  }, [executeQuery, activeConn]);

  const handleExecuteClick = useCallback(() => {
    if (!editorRef.current) return;
    const sqlText = editorRef.current.getSelection() || editorRef.current.getValue();
    executeWithGuard(sqlText);
  }, [executeWithGuard]);

  /** guard 确认后执行 */
  const handleGuardConfirm = useCallback(() => {
    if (guardPendingSql) {
      setGuardResult(null);
      setGuardLimitInfo(null);
      executeQuery(guardPendingSql);
      setGuardPendingSql("");
    }
  }, [guardPendingSql, executeQuery]);

  /** guard 取消 */
  const handleGuardCancel = useCallback(() => {
    setGuardResult(null);
    setGuardPendingSql("");
  }, []);

  /** 移除自动 LIMIT，用原始 SQL 重新执行 */
  const handleRemoveLimit = useCallback(() => {
    if (lastSql) {
      setGuardLimitInfo(null);
      // 从编辑器获取原始 SQL（不含自动追加的 LIMIT）
      const originalSql = editorRef.current?.getValue() ?? lastSql;
      executeQuery(originalSql);
    }
  }, [lastSql, executeQuery]);

  const handleFormat = useCallback(() => {
    if (!editorRef.current) return;
    const selection = editorRef.current.getSelection();
    try {
      if (selection) {
        const formatted = formatSql(selection, { language: "postgresql", keywordCase });
        editorRef.current.replaceSelection(formatted);
      } else {
        const all = editorRef.current.getValue();
        if (all.trim()) {
          const formatted = formatSql(all, { language: "postgresql", keywordCase });
          editorRef.current.replaceAll(formatted);
        }
      }
    } catch {
      // 格式化失败静默忽略
    }
  }, [keywordCase]);

  // 收藏当前 SQL
  const handleSaveFavorite = useCallback(() => {
    if (!editorRef.current || !favoriteName.trim()) return;
    const sql = editorRef.current.getValue();
    if (!sql.trim()) return;
    addFavorite({ name: favoriteName.trim(), sql, connId: activeConnId });
    setFavoriteName("");
    setFavoritePopoverOpen(false);
  }, [favoriteName, activeConnId]);

  /** 服务端排序：改写当前 SQL 末尾的 ORDER BY，同步到编辑器并重新执行 */
  const handleServerSort = useCallback((nextSort: SortState | null) => {
    if (!tableInfo) return;
    const orders = nextSort && nextSort.length > 0 ? nextSort : null;
    const newSql = setOrderBy(lastSql, orders, postgresDialect);
    setSort(orders ?? []);
    // 同步到编辑器
    editorRef.current?.replaceAll(newSql);
    // 重新执行
    executeQuery(newSql);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableInfo, lastSql]);

  /** 服务端过滤：改写 SQL 的 WHERE 子句添加 ILIKE，同步到编辑器并重新执行 */
  const handleServerFilter = useCallback((nextFilters: FilterState | null) => {
    if (!tableInfo) return;
    const filterItems = nextFilters && nextFilters.length > 0 ? nextFilters : null;
    const newSql = setFilter(lastSql, filterItems, postgresDialect);
    setColumnFilters(filterItems ?? []);
    // 同步到编辑器
    editorRef.current?.replaceAll(newSql);
    // 重新执行
    executeQuery(newSql);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableInfo, lastSql]);

  // 选中状态检测：通过编辑器 update 事件驱动，避免轮询
  const handleSelectionChange = useCallback((hasText: boolean) => {
    setHasSelection(hasText);
  }, []);

  const isEditable = !!(tableInfo && columnMeta?.some((c) => c.isPrimaryKey));
  const verticalLayout: ResizablePanelsLayout = {
    size: workspaceLayout.editorSize,
    firstCollapsed: workspaceLayout.editorCollapsed,
    secondCollapsed: workspaceLayout.resultCollapsed,
  };

  const setVerticalLayout = (layout: ResizablePanelsLayout) => {
    setWorkspaceLayout((current) => ({
      ...current,
      editorSize: layout.size,
      editorCollapsed: layout.firstCollapsed,
      resultCollapsed: layout.secondCollapsed,
    }));
  };

  const commitVerticalLayout = (layout: ResizablePanelsLayout) => {
    saveWorkspaceLayoutPrefs({
      editorSize: layout.size,
      editorCollapsed: layout.firstCollapsed,
      resultCollapsed: layout.secondCollapsed,
    });
  };

  const toggleEditor = () => {
    const next = {
      ...verticalLayout,
      firstCollapsed: !verticalLayout.firstCollapsed,
      secondCollapsed: false,
    };
    setVerticalLayout(next);
    commitVerticalLayout(next);
  };

  const toggleResult = () => {
    const next = {
      ...verticalLayout,
      firstCollapsed: false,
      secondCollapsed: !verticalLayout.secondCollapsed,
    };
    setVerticalLayout(next);
    commitVerticalLayout(next);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* 工具栏 */}
      <div className="h-9 bg-card flex items-center px-2 gap-1.5 border-b border-border shrink-0">
        <ConfirmPopover
          open={!!guardResult && !guardResult.allowed}
          onOpenChange={(open) => {
            if (!open) handleGuardCancel();
          }}
          message={guardResult?.confirmMessage ?? ""}
          confirmText={guardResult?.confirmLevel === "danger" ? "确认执行" : "仍然执行"}
          destructive={guardResult?.confirmLevel === "danger"}
          onConfirm={handleGuardConfirm}
          side="bottom"
          align="start"
        >
          <Button
            size="sm"
            className={`h-7 gap-1.5 rounded-md px-3 text-[11px] text-white focus-visible:ring-amber-500/30 ${
              hasSelection
                ? "bg-amber-600 hover:bg-amber-600 hover:-translate-y-px hover:shadow-md hover:shadow-amber-600/25"
                : "bg-primary hover:bg-primary/80 focus-visible:ring-primary/30"
            }`}
            onClick={handleExecuteClick}
            disabled={loading || !activeConn}
          >
            {loading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            {loading ? "执行中" : hasSelection ? "执行选中" : "执行全部"}
          </Button>
        </ConfirmPopover>

        <div className="h-4 w-px bg-border mx-0.5" />

        <button
          onClick={handleFormat}
          className="flex items-center gap-1 text-muted-foreground hover:text-foreground px-2 py-1.5 rounded-md hover:bg-accent text-[11px] transition-colors"
        >
          <Wand2 className="h-3 w-3" />
          {hasSelection ? "格式化选中" : "格式化"}
        </button>

        {/* 收藏当前 SQL */}
        <Popover.Root open={favoritePopoverOpen} onOpenChange={setFavoritePopoverOpen}>
          <Popover.Trigger
            className="flex items-center gap-1 text-muted-foreground hover:text-foreground px-2 py-1.5 rounded-md hover:bg-accent text-[11px] transition-colors"
            title="收藏当前 SQL"
          >
            <Star className="h-3 w-3" /> 收藏
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
              <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg p-3 w-64 outline-none">
                <div className="flex items-center gap-1.5 mb-2">
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  <span className="text-xs font-medium">收藏当前 SQL</span>
                </div>
                <input
                  type="text"
                  autoFocus
                  value={favoriteName}
                  onChange={(e) => setFavoriteName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveFavorite();
                    if (e.key === 'Escape') setFavoritePopoverOpen(false);
                  }}
                  placeholder="收藏名称..."
                  className="w-full h-7 px-2 text-xs bg-background border border-border rounded-md outline-none focus:ring-1 focus:ring-primary/30"
                />
                <div className="flex justify-end gap-1.5 mt-3">
                  <button
                    onClick={() => setFavoritePopoverOpen(false)}
                    className="h-7 px-2.5 text-[11px] text-muted-foreground hover:text-foreground rounded-md hover:bg-accent transition-colors"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSaveFavorite}
                    disabled={!favoriteName.trim()}
                    className="h-7 px-2.5 text-[11px] bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 transition-colors"
                  >
                    保存
                  </button>
                </div>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>

        {/* 保存状态 + 编辑变更按钮 */}
        <div className="flex items-center gap-1 text-[10px] text-muted-foreground ml-1">
          {saveStatus === "saved" && pendingChanges.length === 0 && (
            <span className="flex items-center gap-1 text-emerald-600/70">
              <Save className="h-3 w-3" /> 已保存
            </span>
          )}
          {saveStatus === "unsaved" && pendingChanges.length === 0 && (
            <span className="flex items-center gap-1 text-amber-600/70">
              <Save className="h-3 w-3" /> 未保存
            </span>
          )}
          {saveStatus === "saving" && (
            <span className="flex items-center gap-1">
              <Loader2 className="h-3 w-3 animate-spin" /> 保存中
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <select
            value={activeConnId}
            onChange={(event) => setConnId(event.target.value)}
            className="h-7 bg-background border border-border rounded-md px-2 text-[11px] text-foreground focus:ring-1 focus:ring-primary/30 focus:border-primary/50 outline-none transition-colors"
          >
            {connections.length === 0 && <option value="">无连接</option>}
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.host}:{c.port})
              </option>
            ))}
          </select>

          {/* 编辑器设置 */}
          <Popover.Root>
            <Popover.Trigger
              className="w-7 h-7 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              title="编辑器设置"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
                <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg p-2 w-44 outline-none">
                  <div className="text-[10px] font-medium text-muted-foreground px-1.5 pb-1">关键字格式</div>
                  {([
                    { value: 'lower', label: '小写 (select)' },
                    { value: 'upper', label: '大写 (SELECT)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => {
                        setKeywordCase(opt.value);
                        localStorage.setItem('dbx:keyword-case', opt.value);
                        // 立即格式化当前 SQL
                        const editor = editorRef.current;
                        if (editor) {
                          const content = editor.getValue();
                          if (content.trim()) {
                            try {
                              const formatted = formatSql(content, { language: "postgresql", keywordCase: opt.value });
                              editor.replaceAll(formatted);
                            } catch { /* 格式化失败静默忽略 */ }
                          }
                        }
                      }}
                      className={`w-full flex items-center gap-2 px-1.5 py-1 text-[11px] rounded hover:bg-accent transition-colors ${
                        keywordCase === opt.value ? 'text-primary' : 'text-foreground'
                      }`}
                    >
                      <span className="w-3 inline-flex justify-center">
                        {keywordCase === opt.value && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
                      </span>
                      {opt.label}
                    </button>
                  ))}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
          <button
            type="button"
            onClick={toggleEditor}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title={verticalLayout.firstCollapsed ? "展开编辑器" : "收起编辑器"}
            aria-label={verticalLayout.firstCollapsed ? "展开编辑器" : "收起编辑器"}
          >
            {verticalLayout.firstCollapsed
              ? <ChevronDown className="size-3.5" />
              : <ChevronUp className="size-3.5" />}
          </button>
        </div>
      </div>

      <ResizablePanels
        direction="vertical"
        className="flex-1"
        layout={verticalLayout}
        defaultSize={192}
        minSize={96}
        secondMinSize={120}
        secondCollapsedSize={32}
        firstLabel="SQL 编辑器"
        secondLabel="执行结果"
        onLayoutChange={setVerticalLayout}
        onLayoutCommit={commitVerticalLayout}
        first={
      <div className="h-full bg-background">
        <SqlEditor
          ref={editorRef}
          initialValue={initialValue}
          onChange={handleEditorDirty}
          onExecute={executeWithGuard}
          onAutoSave={handleAutoSave}
          onSelectionChange={handleSelectionChange}
          schema={sqlSchema}
          defaultTable={completionTable}
        />
      </div>
        }
        second={
      <div className="h-full flex flex-col overflow-hidden bg-background relative">
        {/* 无数据时也保留结果标题栏，保证收起后始终可恢复 */}
        {(!result || result.rows.length === 0) && (
          <div className="h-8 shrink-0 border-b border-border bg-card px-3 flex items-center">
            <span className="text-[11px] font-medium text-muted-foreground">查询结果</span>
            {resultError && <span className="ml-2 text-[10px] text-destructive">执行失败</span>}
            <button
              type="button"
              onClick={toggleResult}
              className="ml-auto grid size-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title={verticalLayout.secondCollapsed ? "展开结果" : "收起结果"}
              aria-label={verticalLayout.secondCollapsed ? "展开结果" : "收起结果"}
            >
              {verticalLayout.secondCollapsed
                ? <ChevronUp className="size-3.5" />
                : <ChevronDown className="size-3.5" />}
            </button>
          </div>
        )}

        {/* 结果头部：统计 + 操作 */}
        {result && result.rows.length > 0 && (
          <div className="shrink-0">
            <div className="flex items-center border-b border-border">
              <div className="flex-1 min-w-0">
                <ResultToolbar
                  result={result}
                  duration={resultDuration}
                  connection={activeConn || undefined}
                  lastSql={lastSql}
                  tableName={tableInfo?.table}
                />
              </div>
              {/* 有修改时显示操作按钮 */}
              {pendingChanges.length > 0 && (
                <div className="flex items-center gap-1.5 px-2 shrink-0">
                  <span className="text-[10px] text-amber-600 font-medium whitespace-nowrap">
                    {pendingChanges.length} 处修改
                  </span>
                  <div className="inline-flex rounded-md overflow-hidden border border-primary">
                    <button
                      onClick={() => setSqlPreviewOpen(true)}
                      className="h-6 px-2 text-[10px] font-medium text-primary bg-primary/5 hover:bg-primary/10 transition-colors"
                    >
                      查看 SQL
                    </button>
                    <button
                      onClick={() => setSqlPreviewOpen(true)}
                      disabled={commitLoading}
                      className="h-6 px-2 text-[10px] font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors border-l border-primary/30"
                    >
                      {commitLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : '提交变更'}
                    </button>
                  </div>
                  <button
                    onClick={discardChanges}
                    className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground rounded hover:bg-accent transition-colors"
                  >
                    放弃
                  </button>
                </div>
              )}
              {/* 表格显示设置（始终可见） */}
              <div className="px-2 shrink-0">
                <Popover.Root>
                  <Popover.Trigger
                    className={`w-6 h-6 flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors ${metaLoading ? 'animate-pulse' : ''}`}
                    title="表格显示设置"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
                      <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg p-2 w-44 outline-none">
                        <div className="text-[10px] font-medium text-muted-foreground px-1.5 pb-1">表头显示</div>
                        {([
                          { key: 'name', label: '字段名' },
                          { key: 'type', label: '字段类型' },
                          { key: 'comment', label: '字段注释' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.key}
                            onClick={() => setHeaderDisplayConfig((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))}
                            className="w-full flex items-center gap-2 px-1.5 py-1 text-[11px] rounded hover:bg-accent transition-colors text-foreground"
                          >
                            <span className="w-3 inline-flex justify-center">
                              {headerDisplayConfig[opt.key] && <span className="text-primary text-[11px]">✓</span>}
                            </span>
                            {opt.label}
                          </button>
                        ))}
                        <div className="h-px bg-border my-1.5" />
                        <button
                          onClick={() => setShowConstraints((v) => !v)}
                          className="w-full flex items-center gap-2 px-1.5 py-1 text-[11px] rounded hover:bg-accent transition-colors text-foreground"
                        >
                          <span className="w-3 inline-flex justify-center">
                            {showConstraints && <span className="text-primary text-[11px]">✓</span>}
                          </span>
                          显示约束图标
                        </button>
                      </Popover.Popup>
                    </Popover.Positioner>
                  </Popover.Portal>
                </Popover.Root>
              </div>
              <button
                type="button"
                onClick={toggleResult}
                className="mr-2 grid size-6 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                title={verticalLayout.secondCollapsed ? "展开结果" : "收起结果"}
                aria-label={verticalLayout.secondCollapsed ? "展开结果" : "收起结果"}
              >
                {verticalLayout.secondCollapsed
                  ? <ChevronUp className="size-3.5" />
                  : <ChevronDown className="size-3.5" />}
              </button>
            </div>
            {/* 活跃的过滤/排序状态标签 */}
            {(columnFilters.length > 0 || sort.length > 0) && (
              <div className="h-7 bg-card border-b border-border flex items-center px-3 gap-2">
                {columnFilters.length > 0 && (
                  <button
                    onClick={() => handleServerFilter(null)}
                    className="text-[11px] text-amber-600 hover:text-amber-700 flex items-center gap-1 transition-colors bg-amber-500/5 px-1.5 py-0.5 rounded"
                  >
                    <X className="h-3 w-3" />
                    清除搜索
                    <span className="text-[10px] opacity-70">({columnFilters.length})</span>
                  </button>
                )}
                {sort.length > 0 && (
                  <button
                    onClick={() => handleServerSort(null)}
                    className="text-[11px] text-primary hover:text-primary/80 flex items-center gap-1 transition-colors bg-primary/5 px-1.5 py-0.5 rounded"
                  >
                    <X className="h-3 w-3" />
                    清除排序
                    <span className="text-[10px] opacity-70">({sort.length})</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 自动 LIMIT 提示 */}
        {guardLimitInfo && !loading && result && (
          <div className="px-3 py-1.5 bg-muted/50 border-b border-border flex items-center gap-2 text-[11px] text-muted-foreground">
            <span>ℹ {guardLimitInfo}</span>
            <button
              onClick={handleRemoveLimit}
              className="text-primary hover:underline"
            >
              移除限制
            </button>
          </div>
        )}

        {/* 错误面板（替代数据表格） */}
        {resultError && !loading && (
          <div className="flex-1 flex flex-col items-center justify-center px-6">
            <div className="w-full max-w-md space-y-4">
              {/* 错误图标 + 标题 */}
              <div className="flex flex-col items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <AlertCircle className="h-5 w-5 text-destructive" />
                </div>
                <span className="text-sm font-medium text-foreground">SQL 执行失败</span>
                {resultDuration > 0 && (
                  <span className="text-[10px] text-muted-foreground">{resultDuration}ms</span>
                )}
              </div>

              {/* 错误消息 */}
              <div className="bg-destructive/5 border border-destructive/15 rounded-lg px-4 py-3">
                <p className="text-xs font-mono text-destructive leading-relaxed break-all">{resultError}</p>
              </div>

              {/* 操作按钮 */}
              <div className="flex items-center justify-center gap-2">
                <button
                  onClick={() => navigator.clipboard.writeText(resultError)}
                  className="h-7 px-3 text-[11px] text-muted-foreground hover:text-foreground border border-border rounded-md hover:bg-accent transition-colors flex items-center gap-1.5"
                >
                  <Copy className="h-3 w-3" />
                  复制错误
                </button>
              </div>

              {/* AI 分析预留区域 */}
              {/* TODO: 后期接入 AI 实时分析错误原因和修复建议 */}
            </div>
          </div>
        )}

        {/* 正在执行 */}
        {loading && (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-xs gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-primary" /> SQL 执行中...
          </div>
        )}

        {/* 结果数据表格 */}
        {!loading && result && result.rows.length > 0 && (
          <div className="flex-1 min-h-0">
          <DataGrid
            columns={result.columns}
            rows={result.rows}
            columnMeta={columnMeta}
            metaLoading={metaLoading}
            headerDisplayConfig={headerDisplayConfig}
            showConstraints={showConstraints}
            editable={isEditable}
            onCellEdit={isEditable ? handleCellEdit : undefined}
            sort={tableInfo ? sort : undefined}
            onSortChange={tableInfo ? handleServerSort : undefined}
            filters={tableInfo ? columnFilters : undefined}
            onFilterChange={tableInfo ? handleServerFilter : undefined}
          />
          </div>
        )}

        {/* 成功但无数据：展示表头 + 提示 */}
        {!loading && result && result.rows.length === 0 && result.columns.length > 0 && (
          <div className="flex-1 min-h-0">
          <DataGrid
            columns={result.columns}
            rows={[]}
            columnMeta={columnMeta}
            metaLoading={metaLoading}
            headerDisplayConfig={headerDisplayConfig}
            showConstraints={showConstraints}
          />
          </div>
        )}
        {!loading && result && result.rows.length === 0 && result.columns.length === 0 && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6">
            <div className="flex size-10 items-center justify-center rounded-full bg-emerald-500/10">
              <CheckCircle2 className="size-5 text-emerald-600" />
            </div>
            <span className="text-sm font-medium text-foreground">
              {result.command?.toUpperCase() ?? "SQL"} 执行成功
            </span>
            <span className="text-[11px] text-muted-foreground">
              {getExecutionDetail(result)} · {result.duration}ms
            </span>
          </div>
        )}

        {/* 空状态 */}
        {!loading && !result && !resultError && (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-2">
            <TerminalSquare className="h-8 w-8 text-muted-foreground/20" />
            <p className="text-xs text-muted-foreground/50">Cmd+Enter 执行 SQL 查看结果</p>
          </div>
        )}

        {/* SQL 预览确认对话框 */}
        {sqlPreviewOpen && (
          <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div className="bg-popover border border-border rounded-xl shadow-2xl w-full max-w-lg max-h-[80%] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-border flex items-center justify-between shrink-0">
                <span className="text-sm font-medium">确认提交变更</span>
                <span className="text-[10px] text-muted-foreground">{pendingChanges.length} 条 SQL</span>
              </div>
              <div className="flex-1 overflow-auto p-4">
                <pre className="text-xs font-mono leading-6 text-foreground/90 whitespace-pre-wrap">
                  {generateChangeSqls().join('\n\n')}
                </pre>
              </div>
              <div className="px-4 py-3 border-t border-border flex items-center justify-end gap-2 shrink-0">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(generateChangeSqls().join('\n'));
                  }}
                  className="h-7 px-3 text-[11px] text-muted-foreground hover:text-foreground border border-border rounded-md hover:bg-accent transition-colors"
                >
                  复制 SQL
                </button>
                <button
                  onClick={() => setSqlPreviewOpen(false)}
                  className="h-7 px-3 text-[11px] text-muted-foreground hover:text-foreground border border-border rounded-md hover:bg-accent transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={async () => {
                    setSqlPreviewOpen(false);
                    await commitChanges();
                  }}
                  disabled={commitLoading}
                  className="h-7 px-3 text-[11px] bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  {commitLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : '确认执行'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
        }
      />
    </div>
  );
}
