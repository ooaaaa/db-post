/**
 * 运行按钮 Gutter
 *
 * 每个 SQL 块的第一行显示一个运行按钮（play icon）
 * 点击按钮执行该段 SQL
 */

import {
  EditorView,
  GutterMarker,
  gutter,
} from "@codemirror/view";
import { type Extension } from "@codemirror/state";
import { getSqlBlockAtFirstLine, sqlBlocksChanged } from "./sql-block";

// 运行按钮回调
type RunCallback = (sql: string) => void;

// 运行按钮 Marker
class RunButtonMarker extends GutterMarker {
  constructor(
    private sql: string,
    private lineFrom: number,
    private view: EditorView,
    private onRun: RunCallback
  ) {
    super();
  }

  eq(other: GutterMarker): boolean {
    return other instanceof RunButtonMarker
      && other.sql === this.sql
      && other.lineFrom === this.lineFrom;
  }

  toDOM() {
    const btn = document.createElement("button");
    btn.className = "cm-run-btn";
    btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
    btn.title = "运行此语句 (Cmd+Enter)";
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const currentBlock = getSqlBlockAtFirstLine(
        this.view,
        this.lineFrom,
        true
      );
      this.onRun(currentBlock?.sql ?? this.sql);
    });
    return btn;
  }
}

// 空占位 Marker（保持 gutter 宽度一致）
class EmptyMarker extends GutterMarker {
  eq(other: GutterMarker): boolean {
    return other instanceof EmptyMarker;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-run-btn-empty";
    return span;
  }
}

const emptyMarker = new EmptyMarker();

export function runGutterExtension(onRun: RunCallback): Extension {
  return [
    gutter({
      class: "cm-run-gutter",
      lineMarker(view: EditorView, line) {
        const block = getSqlBlockAtFirstLine(view, line.from);
        return block
          ? new RunButtonMarker(block.sql, line.from, view, onRun)
          : emptyMarker;
      },
      lineMarkerChange: sqlBlocksChanged,
    }),
    EditorView.baseTheme({
      ".cm-run-gutter": {
        width: "20px",
        cursor: "default",
      },
      ".cm-run-btn": {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "16px",
        height: "16px",
        margin: "2px 2px",
        padding: "0",
        border: "none",
        background: "transparent",
        color: "rgba(150, 150, 150, 0.6)",
        cursor: "pointer",
        borderRadius: "3px",
        transition: "all 0.15s",
      },
      ".cm-run-btn:hover": {
        color: "#4f46e5",
        background: "rgba(79, 70, 229, 0.1)",
      },
      ".cm-run-btn-empty": {
        display: "block",
        width: "16px",
        height: "16px",
        margin: "2px 2px",
      },
    }),
  ];
}
