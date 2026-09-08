"use client";

import { useRef, useEffect, useCallback, useImperativeHandle, forwardRef } from "react";
import { EditorView, keymap, placeholder as cmPlaceholder } from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import { sql, PostgreSQL } from "@codemirror/lang-sql";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion } from "@codemirror/autocomplete";
import {
  lineNumbers,
  highlightActiveLineGutter,
  highlightActiveLine,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightSpecialChars,
} from "@codemirror/view";
import {
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
} from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { lintKeymap } from "@codemirror/lint";

import { sqlBlockExtension, getSqlBlocks } from "./extensions/sql-block";
import { runGutterExtension } from "./extensions/run-gutter";
import { autoSaveExtension } from "./extensions/auto-save";
import { findBlockAtCursor } from "@/lib/sql-utils";

// SQL Schema 类型：表名 → 字段名数组
export type SqlSchema = Record<string, string[]>;

// 编辑器对外暴露的方法
export interface SqlEditorHandle {
  getValue: () => string;
  setValue: (value: string) => void;
  getSelection: () => string;
  getCurrentBlock: () => { sql: string } | null;
  replaceSelection: (text: string) => void;
  replaceAll: (text: string) => void;
  focus: () => void;
}

interface SqlEditorProps {
  initialValue?: string;
  onChange?: () => void;
  onExecute?: (sql: string) => void;
  onAutoSave?: (content: string) => void;
  onSelectionChange?: (hasSelection: boolean) => void;
  placeholder?: string;
  // SQL 补全用的 schema 数据
  schema?: SqlSchema;
  // 默认表名（该表字段在顶层优先补全）
  defaultTable?: string;
}

export const SqlEditor = forwardRef<SqlEditorHandle, SqlEditorProps>(
  function SqlEditor(
    {
      initialValue = "",
      onChange,
      onExecute,
      onAutoSave,
      onSelectionChange,
      placeholder = "-- 输入 SQL 查询...\n-- 使用分号 ; 分隔多条语句\n-- Cmd+Enter 执行",
      schema,
      defaultTable,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const sqlCompartment = useRef(new Compartment());
    const onChangeRef = useRef(onChange);
    const onExecuteRef = useRef(onExecute);
    const onAutoSaveRef = useRef(onAutoSave);
    const onSelectionChangeRef = useRef(onSelectionChange);
    const hasSelectionRef = useRef(false);

    onChangeRef.current = onChange;
    onExecuteRef.current = onExecute;
    onAutoSaveRef.current = onAutoSave;
    onSelectionChangeRef.current = onSelectionChange;

    // 暴露方法给父组件
    useImperativeHandle(ref, () => ({
      getValue: () => viewRef.current?.state.doc.toString() ?? "",
      setValue: (value: string) => {
        const view = viewRef.current;
        if (view && view.state.doc.toString() !== value) {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: value },
          });
        }
      },
      getSelection: () => {
        const view = viewRef.current;
        if (!view) return "";
        const { from, to } = view.state.selection.main;
        return from !== to ? view.state.sliceDoc(from, to) : "";
      },
      getCurrentBlock: () => {
        const view = viewRef.current;
        if (!view) return null;
        const blocks = getSqlBlocks(view, true);
        const cursor = view.state.selection.main.head;
        const block = findBlockAtCursor(blocks, cursor);
        return block ? { sql: block.sql } : null;
      },
      replaceSelection: (text: string) => {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        if (from !== to) {
          view.dispatch({ changes: { from, to, insert: text } });
        }
      },
      replaceAll: (text: string) => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
        });
      },
      focus: () => viewRef.current?.focus(),
    }));

    // 执行当前/选中 SQL 的处理函数
    const handleExecute = useCallback(() => {
      const view = viewRef.current;
      if (!view || !onExecuteRef.current) return;

      const { from, to } = view.state.selection.main;
      if (from !== to) {
        // 有选中文本，执行选中部分
        onExecuteRef.current(view.state.sliceDoc(from, to));
      } else {
        // 无选中时执行编辑器内的全部 SQL
        const sqlText = view.state.doc.toString();
        if (sqlText.trim()) {
          onExecuteRef.current(sqlText);
        }
      }
    }, []);

    // 运行 gutter 按钮点击
    const handleGutterRun = useCallback((sqlText: string) => {
      onExecuteRef.current?.(sqlText);
    }, []);

    const createEditor = useCallback(() => {
      if (!containerRef.current) return;
      if (viewRef.current) viewRef.current.destroy();

      const executeKeymap = keymap.of([
        {
          key: "Mod-Enter",
          run: () => {
            handleExecute();
            return true;
          },
        },
        {
          key: "Mod-s",
          run: (view) => {
            // 手动保存
            onAutoSaveRef.current?.(view.state.doc.toString());
            return true;
          },
        },
      ]);

      const updateListener = EditorView.updateListener.of((update) => {
        if (!update.selectionSet) return;
        const { from, to } = update.state.selection.main;
        const hasSelection = from !== to;
        if (hasSelection === hasSelectionRef.current) return;
        hasSelectionRef.current = hasSelection;
        onSelectionChangeRef.current?.(hasSelection);
      });

      const state = EditorState.create({
        doc: initialValue,
        extensions: [
          // 基础功能
          highlightSpecialChars(),
          history(),
          drawSelection(),
          dropCursor(),
          indentOnInput(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          bracketMatching(),
          closeBrackets(),
          autocompletion({ activateOnTypingDelay: 350, maxRenderedOptions: 80 }),
          rectangularSelection(),
          crosshairCursor(),
          highlightActiveLine(),
          highlightSelectionMatches(),

          // 行号和 gutter
          lineNumbers(),
          highlightActiveLineGutter(),
          foldGutter(),

          // SQL 语言（通过 Compartment 支持动态 schema 更新）
          sqlCompartment.current.of(sql({ dialect: PostgreSQL, schema: schema || undefined, defaultTable: defaultTable || undefined })),

          // 自定义扩展
          sqlBlockExtension(),
          runGutterExtension(handleGutterRun),
          autoSaveExtension(
            () => onChangeRef.current?.(),
            (content) => onAutoSaveRef.current?.(content)
          ),

          // 快捷键
          executeKeymap,
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...lintKeymap,
          ]),

          // 监听变化
          updateListener,

          // 占位文本
          cmPlaceholder(placeholder),

          // 自定义主题覆盖
          EditorView.theme({
            "&": {
              backgroundColor: "transparent",
              height: "100%",
            },
            ".cm-scroller": {
              fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
              fontSize: "13px",
              lineHeight: "1.6",
            },
            ".cm-gutters": {
              backgroundColor: "transparent",
              border: "none",
              color: "#999",
            },
            ".cm-activeLineGutter": {
              backgroundColor: "rgba(0, 0, 0, 0.04)",
            },
            ".cm-activeLine": {
              backgroundColor: "rgba(0, 0, 0, 0.04)",
            },
            ".cm-cursor": {
              borderLeftColor: "#333",
            },
            "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
              backgroundColor: "rgba(0, 0, 0, 0.12)",
            },
          }),
        ],
      });

      viewRef.current = new EditorView({
        state,
        parent: containerRef.current,
      });

      // 开发模式下暴露 EditorView 供 E2E 测试使用
      if (process.env.NODE_ENV === 'development') {
        (window as unknown as { __dbx_editor_view: EditorView }).__dbx_editor_view = viewRef.current;
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [placeholder, handleExecute, handleGutterRun]);

    useEffect(() => {
      createEditor();
      return () => {
        viewRef.current?.destroy();
      };
    }, [createEditor]);

    // schema/defaultTable 变化时动态更新 sql 扩展（不重建编辑器）
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: sqlCompartment.current.reconfigure(
          sql({ dialect: PostgreSQL, schema: schema || undefined, defaultTable: defaultTable || undefined })
        ),
      });
    }, [schema, defaultTable]);

    return (
      <div
        ref={containerRef}
        className="h-full overflow-hidden [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto"
      />
    );
  }
);
