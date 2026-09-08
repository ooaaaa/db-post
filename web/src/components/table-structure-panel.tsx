/**
 * 表结构面板
 * 字段列表 + 索引 + DDL 查看（独立入口，不进查询结果模型）
 */

"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Key, Link2, Hash, Copy, Loader2, Pencil, Check, X, Trash2,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ConfirmPopover } from "@/components/ui/confirm-popover";
import { fetchColumns, fetchIndexes, fetchDDL, executeSql, type ColumnInfo, type IndexInfo } from "@/lib/postgres";
import type { Connection } from "@/lib/store";
import { getTypeColor } from "@/lib/postgres/type-colors";

interface TableStructurePanelProps {
  conn: Connection;
  tableName: string;
  schema: string;
}

export function TableStructurePanel({ conn, tableName, schema }: TableStructurePanelProps) {
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [indexes, setIndexes] = useState<IndexInfo[]>([]);
  const [ddl, setDdl] = useState("");
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [editingComment, setEditingComment] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cols, idxs, ddlStr] = await Promise.all([
        fetchColumns(conn, tableName, schema),
        fetchIndexes(conn, tableName, schema),
        fetchDDL(conn, tableName, schema),
      ]);
      setColumns(cols);
      setIndexes(idxs);
      setDdl(ddlStr);
    } catch {
      // 保持已有数据
    } finally {
      setLoading(false);
    }
  }, [conn, tableName, schema]);

  useEffect(() => { loadData(); }, [loadData]);


  // 保存字段注释
  const saveComment = async (columnName: string) => {
    setActionLoading(`comment-${columnName}`);
    try {
      const escaped = commentDraft.replace(/'/g, "''");
      await executeSql(conn, `COMMENT ON COLUMN "${schema}"."${tableName}"."${columnName}" IS '${escaped}'`);
      setColumns((prev) => prev.map((c) => c.name === columnName ? { ...c, comment: commentDraft || null } : c));
      setEditingComment(null);
    } finally {
      setActionLoading(null);
    }
  };

  // 删除索引
  const dropIndex = async (indexName: string) => {
    setActionLoading(`drop-${indexName}`);
    try {
      await executeSql(conn, `DROP INDEX "${schema}"."${indexName}"`);
      setIndexes((prev) => prev.filter((i) => i.name !== indexName));
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-primary" /> 加载中...
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* 面包屑 */}
      <div className="h-8 bg-card border-b border-border flex items-center px-3 gap-1 shrink-0 text-xs">
        <span className="text-muted-foreground/70">{conn.name}</span>
        <span className="text-muted-foreground/40 mx-0.5">/</span>
        <span className="text-muted-foreground/70">{schema}</span>
        <span className="text-muted-foreground/40 mx-0.5">/</span>
        <span className="text-foreground font-medium">{tableName}</span>
        <span className="ml-2 text-[10px] text-muted-foreground/50">{columns.length} 字段</span>
      </div>

      <Tabs defaultValue="struct" className="flex-1 flex flex-col overflow-hidden">
        <TabsList className="h-8 bg-card border-b border-border rounded-none justify-start px-3 shrink-0">
          <TabsTrigger value="struct" className="text-xs">字段</TabsTrigger>
          <TabsTrigger value="indexes" className="text-xs">索引</TabsTrigger>
          <TabsTrigger value="ddl" className="text-xs">DDL</TabsTrigger>
        </TabsList>

        {/* 字段 Tab */}
        <TabsContent value="struct" className="flex-1 overflow-hidden mt-0">
          <ScrollArea className="h-full">
            <table className="w-full text-xs">
              <thead className="bg-card sticky top-0 z-10">
                <tr className="text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium border-b border-border w-8">#</th>
                  <th className="px-3 py-2 font-medium border-b border-border">字段名</th>
                  <th className="px-3 py-2 font-medium border-b border-border">类型</th>
                  <th className="px-3 py-2 font-medium border-b border-border">可空</th>
                  <th className="px-3 py-2 font-medium border-b border-border">默认值</th>
                  <th className="px-3 py-2 font-medium border-b border-border">约束</th>
                  <th className="px-3 py-2 font-medium border-b border-border">注释</th>
                </tr>
              </thead>
              <tbody>
                {columns.map((c, i) => (
                  <tr key={c.name} className="hover:bg-accent/30 transition-colors group">
                    <td className="px-3 py-2 border-b border-border text-muted-foreground/50">{i + 1}</td>
                    <td className="px-3 py-2 border-b border-border">
                      <span className="flex items-center gap-1.5">
                        <ConstraintIcon column={c} />
                        <span className={`font-mono ${c.isPrimaryKey ? 'font-bold' : ''}`}>{c.name}</span>
                      </span>
                    </td>
                    <td className={`px-3 py-2 border-b border-border font-mono text-[11px] ${getTypeColor(c.type)}`}>{c.type}</td>
                    <td className="px-3 py-2 border-b border-border">
                      {c.nullable
                        ? <span className="text-emerald-600 text-[10px]">YES</span>
                        : <span className="text-destructive/70 text-[10px]">NO</span>
                      }
                    </td>
                    <td className="px-3 py-2 border-b border-border text-muted-foreground font-mono text-[11px]">
                      {c.defaultValue ?? <span className="text-muted-foreground/30">-</span>}
                    </td>
                    <td className="px-3 py-2 border-b border-border">
                      <div className="flex gap-1">
                        {c.isPrimaryKey && <Badge variant="outline" className="text-amber-600 border-amber-500/30 text-[9px] px-1 py-0">PK</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-2 border-b border-border">
                      {editingComment === c.name ? (
                        <div className="flex items-center gap-1">
                          <Input value={commentDraft} onChange={(e) => setCommentDraft(e.target.value)} className="h-6 text-[11px] w-32" autoFocus
                            onKeyDown={(e) => { if (e.key === 'Enter') saveComment(c.name); if (e.key === 'Escape') setEditingComment(null); }}
                          />
                          <button onClick={() => saveComment(c.name)} className="p-0.5 rounded hover:bg-accent text-emerald-600"><Check className="h-3 w-3" /></button>
                          <button onClick={() => setEditingComment(null)} className="p-0.5 rounded hover:bg-accent text-muted-foreground"><X className="h-3 w-3" /></button>
                        </div>
                      ) : (
                        <span className="flex items-center gap-1">
                          <span className="text-muted-foreground/70 text-[11px]">{c.comment ?? <span className="text-muted-foreground/30">-</span>}</span>
                          <button onClick={() => { setEditingComment(c.name); setCommentDraft(c.comment ?? ''); }}
                            className="p-0.5 rounded hover:bg-accent text-muted-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" title="编辑注释">
                            <Pencil className="h-3 w-3" />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        </TabsContent>


        {/* 索引 Tab */}
        <TabsContent value="indexes" className="flex-1 overflow-hidden mt-0">
          <ScrollArea className="h-full">
            {indexes.length > 0 ? (
              <table className="w-full text-xs">
                <thead className="bg-card sticky top-0 z-10">
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2 font-medium border-b border-border">索引名</th>
                    <th className="px-3 py-2 font-medium border-b border-border">字段</th>
                    <th className="px-3 py-2 font-medium border-b border-border">唯一</th>
                    <th className="px-3 py-2 font-medium border-b border-border">定义</th>
                    <th className="px-3 py-2 font-medium border-b border-border w-16">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {indexes.map((idx) => (
                    <tr key={idx.name} className="hover:bg-accent/30 transition-colors group">
                      <td className="px-3 py-2 border-b border-border">
                        <span className="flex items-center gap-1.5">
                          <Hash className="h-3 w-3 text-muted-foreground/50 shrink-0" />
                          <span className="font-medium">{idx.name}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 border-b border-border text-primary/80 font-mono text-[11px]">{idx.columns}</td>
                      <td className="px-3 py-2 border-b border-border">
                        {idx.unique ? <span className="text-emerald-600 text-[10px]">YES</span> : <span className="text-muted-foreground/50 text-[10px]">NO</span>}
                      </td>
                      <td className="px-3 py-2 border-b border-border text-muted-foreground/70 font-mono text-[10px] max-w-[300px] truncate">{idx.definition}</td>
                      <td className="px-3 py-2 border-b border-border">
                        <ConfirmPopover message={`确定删除索引 ${idx.name}？`} onConfirm={() => dropIndex(idx.name)} destructive>
                          <button className="p-1 rounded hover:bg-destructive/10 text-muted-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" title="删除索引">
                            {actionLoading === `drop-${idx.name}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3 text-destructive/70" />}
                          </button>
                        </ConfirmPopover>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="px-3 py-8 text-xs text-muted-foreground/50 text-center">无索引</div>
            )}
          </ScrollArea>
        </TabsContent>

        {/* DDL Tab */}
        <TabsContent value="ddl" className="flex-1 overflow-hidden mt-0 p-4">
          <div className="relative h-full">
            <pre className="bg-accent/30 rounded-lg p-4 text-xs font-mono leading-6 border border-border overflow-auto h-full">{ddl}</pre>
            <button
              onClick={() => navigator.clipboard.writeText(ddl)}
              className="absolute top-6 right-6 p-1.5 rounded-md bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title="复制 DDL"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// 约束图标
function ConstraintIcon({ column }: { column: ColumnInfo }) {
  if (column.isPrimaryKey) {
    return (
      <TooltipProvider delay={200}>
        <Tooltip>
          <TooltipTrigger>
            <Key className="h-3 w-3 text-amber-500 shrink-0" />
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[11px]">主键 (PRIMARY KEY)</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }
  if (column.comment?.includes('外键') || column.defaultValue?.includes('fk')) {
    return (
      <TooltipProvider delay={200}>
        <Tooltip>
          <TooltipTrigger>
            <Link2 className="h-3 w-3 text-purple-500 shrink-0" />
          </TooltipTrigger>
          <TooltipContent side="top" className="text-[11px]">外键 (FOREIGN KEY)</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }
  return null;
}
