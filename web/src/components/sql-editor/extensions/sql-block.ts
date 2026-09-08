/**
 * SQL 块识别 + 当前块背景高亮
 * 
 * - 解析编辑器内容，识别多条 SQL 语句
 * - 光标所在的 SQL 块添加背景高亮
 */

import {
  EditorView,
  Decoration,
  type DecorationSet,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import {
  type Extension,
  RangeSetBuilder,
  StateEffect,
  type Text,
} from "@codemirror/state";
import { splitSqlBlocks, type SqlBlock } from "@/lib/sql-utils";

const SQL_BLOCK_PARSE_DELAY_MS = 600;
const refreshSqlBlocksEffect = StateEffect.define<null>();

const blockHighlight = Decoration.line({
  class: "cm-sql-block-active",
});

// 输入热路径不遍历 SQL 块；停顿后再统一解析和刷新高亮
const sqlBlocksPlugin = ViewPlugin.fromClass(
  class {
    blocks: SqlBlock[] = [];
    firstLineBlocks = new Map<number, SqlBlock>();
    decorations: DecorationSet;
    private parsedDoc: Text;
    private dirty = false;
    private parseTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(view: EditorView) {
      this.parsedDoc = view.state.doc;
      this.parseBlocks(view);
      this.decorations = this.buildDecorations(view);
    }

    update(update: ViewUpdate) {
      const shouldRefresh = update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(refreshSqlBlocksEffect))
      );

      if (shouldRefresh) {
        this.parseBlocks(update.view);
        this.decorations = this.buildDecorations(update.view);
        return;
      }

      if (update.docChanged) {
        this.dirty = true;
        this.firstLineBlocks = new Map();
        this.decorations = this.decorations.map(update.changes);
        this.scheduleParse(update.view);
        return;
      }

      if (!this.dirty && (update.selectionSet || update.viewportChanged)) {
        this.decorations = this.buildDecorations(update.view);
      }
    }

    destroy() {
      if (this.parseTimer) clearTimeout(this.parseTimer);
    }

    ensureCurrent(view: EditorView) {
      if (this.parsedDoc === view.state.doc) return;
      if (this.parseTimer) {
        clearTimeout(this.parseTimer);
        this.parseTimer = null;
      }
      view.dispatch({ effects: refreshSqlBlocksEffect.of(null) });
    }

    isDirty(): boolean {
      return this.dirty;
    }

    private scheduleParse(view: EditorView) {
      if (this.parseTimer) clearTimeout(this.parseTimer);
      this.parseTimer = setTimeout(() => {
        this.parseTimer = null;
        view.dispatch({ effects: refreshSqlBlocksEffect.of(null) });
      }, SQL_BLOCK_PARSE_DELAY_MS);
    }

    private parseBlocks(view: EditorView) {
      this.blocks = splitSqlBlocks(view.state.doc);
      this.parsedDoc = view.state.doc;
      this.dirty = false;
      this.indexFirstLines(view);
    }

    private indexFirstLines(view: EditorView) {
      const index = new Map<number, SqlBlock>();
      for (const block of this.blocks) {
        const lineFrom = view.state.doc.lineAt(
          Math.min(block.from, view.state.doc.length)
        ).from;
        if (!index.has(lineFrom)) index.set(lineFrom, block);
      }
      this.firstLineBlocks = index;
    }

    private findActiveBlock(cursor: number): SqlBlock | null {
      let low = 0;
      let high = this.blocks.length - 1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const block = this.blocks[middle];
        if (cursor < block.from) high = middle - 1;
        else if (cursor > block.to) low = middle + 1;
        else return block;
      }
      return null;
    }

    private buildDecorations(view: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      const activeBlock = this.findActiveBlock(view.state.selection.main.head);
      if (!activeBlock) return builder.finish();

      let lastLineFrom = -1;
      for (const visibleRange of view.visibleRanges) {
        const from = Math.max(activeBlock.from, visibleRange.from);
        const to = Math.min(activeBlock.to, visibleRange.to);
        if (from > to) continue;

        const startLine = view.state.doc.lineAt(from);
        const endLine = view.state.doc.lineAt(to);
        for (let lineNumber = startLine.number; lineNumber <= endLine.number; lineNumber++) {
          const line = view.state.doc.line(lineNumber);
          if (line.from !== lastLineFrom) {
            builder.add(line.from, line.from, blockHighlight);
            lastLineFrom = line.from;
          }
        }
      }
      return builder.finish();
    }
  },
  {
    decorations: (value) => value.decorations,
  }
);

// 高亮样式
const blockHighlightTheme = EditorView.baseTheme({
  ".cm-sql-block-active": {
    backgroundColor: "rgba(79, 70, 229, 0.05)",
  },
});

/**
 * 获取当前编辑器中解析的 SQL 块列表。
 * 需要立即执行 SQL 时传入 ensureCurrent，保证拿到最新文本。
 */
export function getSqlBlocks(view: EditorView, ensureCurrent = false): SqlBlock[] {
  const plugin = view.plugin(sqlBlocksPlugin);
  if (ensureCurrent) plugin?.ensureCurrent(view);
  return plugin?.blocks ?? [];
}

/** 获取指定首行对应的 SQL 块，供 gutter O(1) 查询。 */
export function getSqlBlockAtFirstLine(
  view: EditorView,
  lineFrom: number,
  ensureCurrent = false
): SqlBlock | undefined {
  const plugin = view.plugin(sqlBlocksPlugin);
  if (ensureCurrent) plugin?.ensureCurrent(view);
  if (!ensureCurrent && plugin?.isDirty()) return undefined;
  return plugin?.firstLineBlocks.get(lineFrom);
}

/** SQL 块位置或解析结果变化时刷新 gutter。 */
export function sqlBlocksChanged(update: ViewUpdate): boolean {
  return update.docChanged || update.transactions.some((transaction) =>
    transaction.effects.some((effect) => effect.is(refreshSqlBlocksEffect))
  );
}

export function sqlBlockExtension(): Extension {
  return [sqlBlocksPlugin, blockHighlightTheme];
}
