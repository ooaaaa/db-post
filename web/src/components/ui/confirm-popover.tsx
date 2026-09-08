"use client";

import { useState, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { AlertTriangle } from "lucide-react";
import { Button } from "./button";

interface ConfirmPopoverProps {
  // 受控打开状态；用于执行前按分析结果决定是否展示
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  // 触发元素（按钮等），必须能接收 onClick 或作为 Popover.Trigger 渲染
  children: ReactNode;
  // 提示信息
  message: ReactNode;
  // 确认按钮文本，默认"确定"
  confirmText?: string;
  // 取消按钮文本，默认"取消"
  cancelText?: string;
  // 是否危险操作（红色按钮）
  destructive?: boolean;
  // 确认回调
  onConfirm: () => void | Promise<void>;
  // 弹出位置
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
}

export function ConfirmPopover({
  open: controlledOpen,
  onOpenChange,
  children,
  message,
  confirmText = "确定",
  cancelText = "取消",
  destructive = false,
  onConfirm,
  side = "right",
  align = "center",
}: ConfirmPopoverProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (nextOpen: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const handleConfirm = async () => {
    setLoading(true);
    try {
      await onConfirm();
      setOpen(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={children as React.ReactElement} />
      <Popover.Portal>
        <Popover.Positioner side={side} align={align} sideOffset={6} className="z-50">
          <Popover.Popup className="bg-popover text-popover-foreground rounded-lg border border-border shadow-lg p-3 min-w-[240px] max-w-xs outline-none data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 transition-opacity duration-100">
            <Popover.Arrow className="fill-popover stroke-border [&>path:first-child]:stroke-border [&>path:last-child]:fill-popover">
              <svg width="14" height="7" viewBox="0 0 14 7">
                <path d="M0 7L7 0L14 7" className="fill-popover stroke-border" strokeWidth="1" />
              </svg>
            </Popover.Arrow>
            <div className="flex gap-2">
              <AlertTriangle className={`h-4 w-4 shrink-0 mt-0.5 ${destructive ? "text-destructive" : "text-amber-500"}`} />
              <div className="flex-1 text-xs text-foreground leading-relaxed">{message}</div>
            </div>
            <div className="flex justify-end gap-1.5 mt-3">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-[11px] px-2.5"
                onClick={() => setOpen(false)}
                disabled={loading}
              >
                {cancelText}
              </Button>
              <Button
                variant={destructive ? "destructive" : "default"}
                size="sm"
                className="h-7 text-[11px] px-2.5"
                onClick={handleConfirm}
                disabled={loading}
              >
                {confirmText}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
