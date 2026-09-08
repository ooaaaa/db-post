"use client";

import { useState, useCallback, useRef } from "react";
import { Download, Copy, X, ChevronDown, Database } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import {
  exportCSV,
  exportJSON,
  exportExcel,
  copyAsJSON,
  copyAsInsert,
  downloadFullTable,
} from "@/lib/export";
import type { SqlResult } from "@/lib/postgres";
import type { Connection } from "@/lib/store";
import { executeSql } from "@/lib/postgres";

interface ResultToolbarProps {
  /** 查询结果 */
  result: SqlResult;
  /** 执行耗时 ms */
  duration: number;
  /** 当前连接（用于全表下载） */
  connection?: Connection;
  /** 当前 SQL（用于全表下载） */
  lastSql?: string;
  /** 识别出的表名 */
  tableName?: string;
}

/** 全表下载进度状态 */
interface DownloadProgress {
  active: boolean;
  fetched: number;
  total: number;
  format: "csv" | "json" | "excel";
}

export function ResultToolbar({
  result,
  duration,
  connection,
  lastSql,
  tableName,
}: ResultToolbarProps) {
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // === 当前数据导出 ===
  const exportFilename = tableName || 'query-result';

  const handleDownloadCSV = useCallback(() => {
    exportCSV(result.columns, result.rows, `${exportFilename}.csv`);
  }, [result, exportFilename]);

  const handleDownloadJSON = useCallback(() => {
    exportJSON(result.rows, `${exportFilename}.json`);
  }, [result, exportFilename]);

  const handleDownloadExcel = useCallback(() => {
    exportExcel(result.columns, result.rows, `${exportFilename}.xlsx`, lastSql);
  }, [result, exportFilename, lastSql]);

  // === 剪贴板复制 ===
  const handleCopyJSON = useCallback(() => {
    copyAsJSON(result.rows);
  }, [result]);

  const handleCopyInsert = useCallback(() => {
    copyAsInsert(result.columns, result.rows, tableName || "table_name");
  }, [result, tableName]);

  // === 全表下载（只要有连接+SQL 就可用） ===
  const canDownloadFull = Boolean(connection && lastSql);

  const startFullDownload = useCallback(
    async (format: "csv" | "json" | "excel") => {
      if (!connection || !lastSql) return;

      const controller = new AbortController();
      abortRef.current = controller;

      setDownloadProgress({ active: true, fetched: 0, total: 0, format });

      try {
        await downloadFullTable({
          executeSql: async (sql) => {
            const r = await executeSql(connection, sql);
            return { rows: r.rows, columns: r.columns };
          },
          baseSql: lastSql,
          tableName: tableName || "export",
          format,
          pageSize: 5000,
          onProgress: (fetched, total) => {
            setDownloadProgress({ active: true, fetched, total, format });
          },
          signal: controller.signal,
        });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          // 用户取消
        } else {
          console.error("全表下载失败:", e);
        }
      } finally {
        setDownloadProgress(null);
        abortRef.current = null;
      }
    },
    [connection, lastSql, tableName]
  );

  const cancelDownload = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const progressPercent = downloadProgress
    ? downloadProgress.total > 0
      ? Math.round((downloadProgress.fetched / downloadProgress.total) * 100)
      : 0
    : 0;

  return (
    <div className="h-8 bg-card flex items-center px-3 gap-2 shrink-0 relative">
      {/* 执行耗时 */}
      <span className="text-[11px] text-emerald-600 font-medium whitespace-nowrap">
        {duration}ms
      </span>
      <div className="h-3 w-px bg-border" />

      {/* 行数统计 */}
      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
        共 {result.totalFetched ?? result.rows.length} 行
        {result.truncated && (
          <span className="text-amber-600 ml-1">
            当前展示 {result.rows.length} 行
          </span>
        )}
        {!result.truncated && (
          <span className="ml-1">当前展示 {result.rows.length} 行</span>
        )}
      </span>

      <div className="h-3 w-px bg-border" />

      {/* 导出当前数据 */}
      <Popover.Root>
        <Popover.Trigger className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors">
          <Download className="h-3 w-3" />
          <span>导出</span>
          <ChevronDown className="h-2.5 w-2.5" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
            <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg py-1 w-36 outline-none">
              <button
                onClick={handleDownloadCSV}
                className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors"
              >
                CSV
              </button>
              <button
                onClick={handleDownloadJSON}
                className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors"
              >
                JSON
              </button>
              <button
                onClick={handleDownloadExcel}
                className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors"
              >
                Excel
              </button>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {/* 导出全部数据（独立按钮） */}
      {canDownloadFull && (
        <Popover.Root>
          <Popover.Trigger className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors">
            <Database className="h-3 w-3" />
            <span>导出全部</span>
            <ChevronDown className="h-2.5 w-2.5" />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
              <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg py-1 w-36 outline-none">
                <button
                  onClick={() => startFullDownload("csv")}
                  disabled={downloadProgress?.active}
                  className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors disabled:opacity-50"
                >
                  CSV
                </button>
                <button
                  onClick={() => startFullDownload("json")}
                  disabled={downloadProgress?.active}
                  className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors disabled:opacity-50"
                >
                  JSON
                </button>
                <button
                  onClick={() => startFullDownload("excel")}
                  disabled={downloadProgress?.active}
                  className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors disabled:opacity-50"
                >
                  Excel
                </button>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}

      <div className="h-3 w-px bg-border" />

      {/* 复制 */}
      <Popover.Root>
        <Popover.Trigger className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors">
          <Copy className="h-3 w-3" />
          <span>复制</span>
          <ChevronDown className="h-2.5 w-2.5" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
            <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg py-1 w-40 outline-none">
              <button
                onClick={handleCopyJSON}
                className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors"
              >
                复制为 JSON
              </button>
              <button
                onClick={handleCopyInsert}
                className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-accent transition-colors"
              >
                复制为 INSERT
              </button>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {/* 导出全部进度条 */}
      {downloadProgress?.active && (
        <>
          <div className="h-3 w-px bg-border" />
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
              共 {downloadProgress.total} 行，已获取 {downloadProgress.fetched} 行
            </span>
            <div className="w-24 h-1.5 bg-border rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
              {progressPercent}%
            </span>
            <button
              onClick={cancelDownload}
              className="text-muted-foreground hover:text-foreground transition-colors"
              title="取消导出"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
