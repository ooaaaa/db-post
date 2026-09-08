"use client";

import { useState, useMemo } from "react";
import { Table2, Plus, Trash2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { executeSql } from "@/lib/postgres";
import type { Connection } from "@/lib/store";

interface CreateTableDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conn: Connection | null;
  schema: string;
  onCreated: () => void;
}

// 列定义
interface ColumnDef {
  id: string;
  name: string;
  type: string;
  notNull: boolean;
  isPrimaryKey: boolean;
  defaultValue: string;
}

// 常用 PostgreSQL 类型
const PG_TYPES = [
  "serial", "bigserial", "integer", "bigint", "smallint",
  "varchar(255)", "text", "char(10)",
  "boolean", "decimal(10,2)", "numeric", "real", "double precision",
  "date", "timestamp", "timestamptz", "time",
  "json", "jsonb", "uuid",
];

function newColumn(): ColumnDef {
  return {
    id: Math.random().toString(36).slice(2, 9),
    name: "", type: "varchar(255)", notNull: false, isPrimaryKey: false, defaultValue: "",
  };
}

export function CreateTableDialog({ open, onOpenChange, conn, schema, onCreated }: CreateTableDialogProps) {
  const [tableName, setTableName] = useState("");
  const [columns, setColumns] = useState<ColumnDef[]>([
    { id: "init-id", name: "id", type: "serial", notNull: true, isPrimaryKey: true, defaultValue: "" },
  ]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setTableName("");
    setColumns([{ id: "init-id", name: "id", type: "serial", notNull: true, isPrimaryKey: true, defaultValue: "" }]);
    setError(null);
  };

  const updateColumn = (id: string, patch: Partial<ColumnDef>) => {
    setColumns((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };
  const addColumn = () => setColumns((prev) => [...prev, newColumn()]);
  const removeColumn = (id: string) => setColumns((prev) => prev.filter((c) => c.id !== id));

  // 生成 DDL
  const ddl = useMemo(() => {
    const name = tableName.trim() || "new_table";
    const validCols = columns.filter((c) => c.name.trim());
    const lines = validCols.map((c) => {
      let line = `  "${c.name.trim()}" ${c.type}`;
      if (c.notNull && !c.isPrimaryKey) line += " NOT NULL";
      if (c.defaultValue.trim()) line += ` DEFAULT ${c.defaultValue.trim()}`;
      return line;
    });
    const pkCols = validCols.filter((c) => c.isPrimaryKey).map((c) => `"${c.name.trim()}"`);
    if (pkCols.length > 0) lines.push(`  PRIMARY KEY (${pkCols.join(", ")})`);
    return `CREATE TABLE "${schema}"."${name}" (\n${lines.join(",\n")}\n);`;
  }, [tableName, columns, schema]);

  const handleCreate = async () => {
    if (!conn) return;
    if (!tableName.trim()) { setError("请输入表名"); return; }
    if (columns.filter((c) => c.name.trim()).length === 0) { setError("至少需要一个字段"); return; }

    setCreating(true);
    setError(null);
    try {
      await executeSql(conn, ddl);
      onCreated();
      onOpenChange(false);
      reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : "建表失败");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-sm">
            <div className="w-7 h-7 rounded-md bg-primary/10 flex items-center justify-center">
              <Table2 className="h-3.5 w-3.5 text-primary" />
            </div>
            新建表
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 py-1 max-h-[60vh] overflow-y-auto">
          {/* 表名 */}
          <div>
            <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">表名</label>
            <Input value={tableName} onChange={(e) => setTableName(e.target.value)} placeholder="例如：products" className="h-8 text-xs font-mono w-64" />
          </div>

          {/* 字段定义 */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-medium text-muted-foreground">字段</label>
              <button onClick={addColumn} className="text-[11px] text-primary hover:underline flex items-center gap-1">
                <Plus className="h-3 w-3" /> 添加字段
              </button>
            </div>
            <div className="border border-border rounded-lg overflow-hidden">
              <table className="w-full text-[11px]">
                <thead className="bg-muted/50">
                  <tr className="text-muted-foreground text-left">
                    <th className="px-2 py-1.5 font-medium">名称</th>
                    <th className="px-2 py-1.5 font-medium">类型</th>
                    <th className="px-2 py-1.5 font-medium text-center w-12">PK</th>
                    <th className="px-2 py-1.5 font-medium text-center w-16">NOT NULL</th>
                    <th className="px-2 py-1.5 font-medium">默认值</th>
                    <th className="px-2 py-1.5 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((col) => (
                    <tr key={col.id} className="border-t border-border/50">
                      <td className="px-1.5 py-1">
                        <Input value={col.name} onChange={(e) => updateColumn(col.id, { name: e.target.value })} placeholder="字段名" className="h-7 text-[11px] font-mono" />
                      </td>
                      <td className="px-1.5 py-1">
                        <select
                          value={col.type}
                          onChange={(e) => updateColumn(col.id, { type: e.target.value })}
                          className="h-7 w-full border border-border rounded-md px-1.5 text-[11px] font-mono bg-background outline-none focus:ring-1 focus:ring-primary/30"
                        >
                          {PG_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </td>
                      <td className="px-1.5 py-1 text-center">
                        <input type="checkbox" checked={col.isPrimaryKey} onChange={(e) => updateColumn(col.id, { isPrimaryKey: e.target.checked })} className="accent-primary" />
                      </td>
                      <td className="px-1.5 py-1 text-center">
                        <input type="checkbox" checked={col.notNull} onChange={(e) => updateColumn(col.id, { notNull: e.target.checked })} className="accent-primary" />
                      </td>
                      <td className="px-1.5 py-1">
                        <Input value={col.defaultValue} onChange={(e) => updateColumn(col.id, { defaultValue: e.target.value })} placeholder="-" className="h-7 text-[11px] font-mono" />
                      </td>
                      <td className="px-1.5 py-1 text-center">
                        {columns.length > 1 && (
                          <button onClick={() => removeColumn(col.id)} className="p-1 rounded hover:bg-destructive/10 text-muted-foreground/50 hover:text-destructive">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* DDL 预览 */}
          <div>
            <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">生成的 DDL</label>
            <pre className="bg-muted/40 border border-border rounded-lg px-3 py-2.5 text-[11px] font-mono leading-5 text-foreground/80 overflow-auto max-h-40">{ddl}</pre>
          </div>

          {error && (
            <div className="text-[11px] text-destructive bg-destructive/5 border border-destructive/15 rounded-lg px-3 py-2">{error}</div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(ddl); }} className="text-xs mr-auto">
            复制 DDL
          </Button>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-xs">取消</Button>
          <Button size="sm" onClick={handleCreate} disabled={creating || !tableName.trim()} className="text-xs">
            {creating && <Loader2 className="h-3 w-3 animate-spin mr-1.5" />}
            执行创建
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
