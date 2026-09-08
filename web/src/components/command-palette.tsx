"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { Search, CornerDownLeft } from "lucide-react";

// 命令定义
export interface Command {
  id: string;
  label: string;
  shortcut?: string;
  keywords?: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}

export function CommandPalette({ open, onClose, commands }: CommandPaletteProps) {
  const [search, setSearch] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return commands;
    const kw = search.trim().toLowerCase();
    return commands.filter(
      (c) => c.label.toLowerCase().includes(kw) || c.keywords?.toLowerCase().includes(kw)
    );
  }, [commands, search]);

  // 打开时聚焦输入框
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  if (!open) return null;

  const updateSearch = (v: string) => {
    setSearch(v);
    setActiveIdx(0);
  };

  const runCommand = (cmd: Command) => {
    setSearch("");
    onClose();
    cmd.action();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIdx]) runCommand(filtered[activeIdx]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[15vh] bg-foreground/20 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-popover border border-border rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 搜索框 */}
        <div className="flex items-center gap-2 px-3 border-b border-border">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="搜索命令..."
            value={search}
            onChange={(e) => updateSearch(e.target.value)}
            onKeyDown={handleKeyDown}
            className="flex-1 h-11 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="text-[10px] text-muted-foreground bg-accent px-1.5 py-0.5 rounded border border-border">ESC</kbd>
        </div>

        {/* 命令列表 */}
        <div className="max-h-80 overflow-y-auto py-1">
          {filtered.length === 0 && (
            <div className="px-3 py-8 text-center text-xs text-muted-foreground">无匹配命令</div>
          )}
          {filtered.map((cmd, idx) => (
            <button
              key={cmd.id}
              onClick={() => runCommand(cmd)}
              onMouseEnter={() => setActiveIdx(idx)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left transition-colors ${
                idx === activeIdx ? "bg-accent text-foreground" : "text-foreground/80"
              }`}
            >
              <span className="flex-1">{cmd.label}</span>
              {cmd.shortcut && (
                <kbd className="text-[10px] text-muted-foreground bg-background px-1.5 py-0.5 rounded border border-border font-mono">
                  {cmd.shortcut}
                </kbd>
              )}
              {idx === activeIdx && <CornerDownLeft className="h-3 w-3 text-muted-foreground" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
