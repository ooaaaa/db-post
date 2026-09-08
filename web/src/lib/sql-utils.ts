/**
 * SQL 工具函数
 * - SQL 语句分割（智能识别多条 SQL）
 * - SQL 类型判断
 */

import type { Text } from "@codemirror/state";

// SQL 语句块
export interface SqlBlock {
  // SQL 文本（去除前后空白）
  sql: string;
  // 在编辑器中的起始行号（1-based）
  startLine: number;
  // 在编辑器中的结束行号（1-based）
  endLine: number;
  // 在编辑器中的起始字符位置
  from: number;
  // 在编辑器中的结束字符位置
  to: number;
}

/**
 * 从 CodeMirror Text 对象中分割 SQL 语句块
 *
 * 分割规则：
 * 1. 以分号 ; 作为语句分隔符
 * 2. 忽略字符串内的分号（单引号）
 * 3. 忽略注释内的分号（-- 单行注释、多行注释）
 * 4. 空语句（只有空白和注释）跳过
 * 5. 最后一条语句可以没有分号
 */
export function splitSqlBlocks(doc: Text): SqlBlock[] {
  const text = doc.toString();
  const blocks: SqlBlock[] = [];
  let blockStart = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // 单引号字符串
    if (ch === "'") {
      i++;
      while (i < text.length) {
        if (text[i] === "'" && text[i + 1] === "'") {
          i += 2; // 转义的单引号
        } else if (text[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      continue;
    }

    // 双引号标识符
    if (ch === '"') {
      i++;
      while (i < text.length && text[i] !== '"') i++;
      if (i < text.length) i++; // 跳过结束引号
      continue;
    }

    // 单行注释 --
    if (ch === "-" && text[i + 1] === "-") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }

    // 多行注释 /* */
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      if (i < text.length) i += 2; // 跳过 */
      continue;
    }

    // 分号 - 语句分隔符
    if (ch === ";") {
      const raw = text.slice(blockStart, i + 1);
      const trimmed = raw.trim();
      // 去掉只有注释和空白的块
      if (trimmed && !isEmptyStatement(trimmed)) {
        const from = blockStart;
        const to = i + 1;
        blocks.push({
          sql: trimmed,
          startLine: doc.lineAt(from).number,
          endLine: doc.lineAt(Math.max(from, to - 1)).number,
          from,
          to,
        });
      }
      blockStart = i + 1;
      i++;
      continue;
    }

    i++;
  }

  // 最后一条语句（可能没有分号）
  if (blockStart < text.length) {
    const raw = text.slice(blockStart);
    const trimmed = raw.trim();
    if (trimmed && !isEmptyStatement(trimmed)) {
      const from = blockStart;
      const to = text.length;
      blocks.push({
        sql: trimmed,
        startLine: doc.lineAt(from).number,
        endLine: doc.lineAt(Math.max(from, to - 1)).number,
        from,
        to,
      });
    }
  }

  return blocks;
}


/**
 * 判断是否为空语句（只有注释和空白）
 */
function isEmptyStatement(sql: string): boolean {
  // 去掉所有注释和空白后看是否为空
  let cleaned = sql;
  // 去掉多行注释
  cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, "");
  // 去掉单行注释
  cleaned = cleaned.replace(/--.*$/gm, "");
  // 去掉分号
  cleaned = cleaned.replace(/;/g, "");
  return cleaned.trim().length === 0;
}

/**
 * 根据光标位置找到所在的 SQL 块
 */
export function findBlockAtCursor(
  blocks: SqlBlock[],
  cursorPos: number
): SqlBlock | null {
  for (const block of blocks) {
    if (cursorPos >= block.from && cursorPos <= block.to) {
      return block;
    }
  }
  // 如果光标在两个块之间的空白区域，找最近的前一个块
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (cursorPos >= blocks[i].to) {
      return blocks[i];
    }
  }
  // 如果光标在第一个块之前，返回第一个块
  return blocks.length > 0 ? blocks[0] : null;
}

/**
 * 判断 SQL 类型
 */
export type SqlType =
  | "SELECT"
  | "INSERT"
  | "UPDATE"
  | "DELETE"
  | "DDL"
  | "OTHER";

export function getSqlType(sql: string): SqlType {
  // 去掉注释后取第一个关键字
  const cleaned = sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "")
    .trim();
  const firstWord = cleaned.split(/\s+/)[0]?.toUpperCase();

  switch (firstWord) {
    case "SELECT":
    case "WITH":
    case "EXPLAIN":
      return "SELECT";
    case "INSERT":
      return "INSERT";
    case "UPDATE":
      return "UPDATE";
    case "DELETE":
      return "DELETE";
    case "CREATE":
    case "ALTER":
    case "DROP":
    case "TRUNCATE":
    case "GRANT":
    case "REVOKE":
      return "DDL";
    default:
      return "OTHER";
  }
}

/**
 * 截取 SQL 摘要（用于 Tab 标题等）
 */
export function sqlSummary(sql: string, maxLen = 40): string {
  const cleaned = sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen
    ? cleaned.slice(0, maxLen) + "..."
    : cleaned;
}
