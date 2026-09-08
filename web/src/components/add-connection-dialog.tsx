"use client";

import { useEffect, useState } from "react";
import { Loader2, CheckCircle, XCircle, Database } from "lucide-react";
import { DbTypeIcon } from "@/components/db-type-icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import {
  addConnection,
  updateConnection,
  validateConnectionName,
  MAX_CONNECTION_NAME_LENGTH,
} from "@/lib/store";
import { testConnection } from "@/lib/postgres";
import type { Connection } from "@/lib/store";
import type { DbType } from "@/lib/adapters/types";

interface AddConnectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  // 在指定目录下创建连接（仅新增模式生效，不传则放在根级）
  folderId?: string;
  // 编辑模式：传入则进入编辑模式
  editConn?: Connection | null;
}

interface FormState {
  dbType: DbType;
  name: string;
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  // SQLite
  path: string;
}

const DB_TYPE_OPTIONS: { value: DbType; label: string; defaultPort: string }[] = [
  { value: 'postgres', label: 'PostgreSQL', defaultPort: '5432' },
  { value: 'mysql', label: 'MySQL', defaultPort: '3306' },
  { value: 'sqlite', label: 'SQLite', defaultPort: '' },
  { value: 'mssql', label: 'SQL Server', defaultPort: '1433' },
  { value: 'oracle', label: 'Oracle', defaultPort: '1521' },
];

const DEFAULT_FORM: FormState = {
  dbType: "postgres",
  name: "",
  host: "localhost",
  port: "5432",
  user: "postgres",
  password: "",
  database: "postgres",
  path: "",
};

export function AddConnectionDialog({
  open,
  onOpenChange,
  onSaved,
  folderId,
  editConn,
}: AddConnectionDialogProps) {
  const isEdit = !!editConn;

  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  // 弹窗打开时根据 editConn 重置表单
  useEffect(() => {
    if (!open) return;
    if (editConn) {
      setForm({
        dbType: editConn.dbType ?? 'postgres',
        name: editConn.name,
        host: editConn.host ?? 'localhost',
        port: String(editConn.port ?? 5432),
        user: editConn.user ?? '',
        password: editConn.password ?? '',
        database: editConn.database ?? '',
        path: editConn.path ?? '',
      });
    } else {
      setForm(DEFAULT_FORM);
    }
    setTestResult(null);
    setNameError(null);
  }, [open, editConn]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleNameChange = (value: string) => {
    setField("name", value);
    if (value.trim()) {
      const validation = validateConnectionName(value, editConn?.id);
      setNameError(validation.valid ? null : validation.error || null);
    } else {
      setNameError(null);
    }
  };

  // 构造测试连接用的对象（不依赖持久化）
  const buildConnLike = (): Connection => ({
    id: editConn?.id ?? "",
    dbType: form.dbType,
    createdAt: editConn?.createdAt ?? 0,
    name: form.name.trim(),
    host: form.host,
    port: Number(form.port) || 5432,
    user: form.user,
    password: form.password,
    database: form.database,
    path: form.path,
    folderId: editConn?.folderId ?? folderId,
    color: editConn?.color,
    sortOrder: editConn?.sortOrder,
  });

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      await testConnection(buildConnLike());
      setTestResult("连接成功");
    } catch (e) {
      setTestResult(`失败: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const validation = validateConnectionName(form.name, editConn?.id);
    if (!validation.valid) {
      setNameError(validation.error || "名称无效");
      return;
    }

    setSaving(true);
    try {
      if (isEdit && editConn) {
        updateConnection(editConn.id, {
          name: form.name.trim(),
          host: form.host,
          port: Number(form.port),
          user: form.user,
          password: form.password,
          database: form.database,
        });
      } else {
        addConnection({
          dbType: form.dbType,
          name: form.name.trim(),
          host: form.host,
          port: Number(form.port) || 5432,
          user: form.user,
          password: form.password,
          database: form.database,
          path: form.path,
          folderId,
        });
      }
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setNameError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const isTestSuccess = testResult === "连接成功";

  return (
    <Dialog open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogContent className="sm:max-w-[460px] shadow-lg border-border/60" modal={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-sm">
            <div className="w-7 h-7 rounded-md bg-primary/10 flex items-center justify-center">
              <Database className="h-3.5 w-3.5 text-primary" />
            </div>
            {isEdit ? "编辑连接" : "添加连接"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5 py-1">
          {/* 数据库类型 */}
          {!isEdit && (
            <div>
              <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">数据库类型</label>
              <div className="flex gap-1.5">
                {DB_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setField("dbType", opt.value);
                      if (opt.defaultPort) setField("port", opt.defaultPort);
                    }}
                    className={`h-8 px-3 text-xs rounded-md border transition-colors flex items-center gap-1.5 ${
                      form.dbType === opt.value
                        ? "border-primary bg-primary/5 text-foreground font-medium"
                        : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 连接名称 */}
          <div>
            <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">
              连接名称
              <span className="text-[10px] ml-1 font-normal opacity-60">
                ({form.name.length}/{MAX_CONNECTION_NAME_LENGTH})
              </span>
            </label>
            <Input
              value={form.name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="例如：业务库"
              maxLength={MAX_CONNECTION_NAME_LENGTH}
              className={`h-8 text-xs ${nameError ? "border-destructive focus-visible:ring-destructive/30" : ""}`}
            />
            {nameError && (
              <span className="text-[10px] text-destructive mt-1 block">{nameError}</span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* SQLite：只需要文件路径 */}
            {form.dbType === 'sqlite' ? (
              <div className="col-span-2">
                <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">数据库文件路径</label>
                <Input value={form.path} onChange={(e) => setField("path", e.target.value)} placeholder="/path/to/database.db" className="h-8 text-xs" />
              </div>
            ) : (
              <>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">主机</label>
                  <Input value={form.host} onChange={(e) => setField("host", e.target.value)} className="h-8 text-xs" />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">端口</label>
                  <Input value={form.port} onChange={(e) => setField("port", e.target.value)} className="h-8 text-xs" />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">用户名</label>
                  <Input value={form.user} onChange={(e) => setField("user", e.target.value)} className="h-8 text-xs" />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">密码</label>
                  <PasswordInput
                    value={form.password}
                    onChange={(e) => setField("password", e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block">数据库</label>
                  <Input value={form.database} onChange={(e) => setField("database", e.target.value)} className="h-8 text-xs" />
                </div>
              </>
            )}
          </div>

          {/* 测试结果 */}
          {testResult && (
            <div
              className={`flex items-start gap-2 text-xs px-3 py-2.5 rounded-lg ${
                isTestSuccess
                  ? "bg-emerald-500/5 text-emerald-600 border border-emerald-500/15"
                  : "bg-destructive/5 text-destructive border border-destructive/15"
              }`}
            >
              {isTestSuccess ? (
                <CheckCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              )}
              <span className="break-all line-clamp-3">{testResult}</span>
            </div>
          )}
        </div>

        <DialogFooter className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={handleTest} disabled={testing} className="text-xs">
            {testing && <Loader2 className="h-3 w-3 animate-spin mr-1.5" />}
            测试连接
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-xs">
              取消
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || !form.name.trim() || !!nameError}
              className="text-xs"
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin mr-1.5" />}
              保存
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
