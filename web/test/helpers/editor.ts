import { type Page, expect } from '@playwright/test';

/**
 * 向 CodeMirror 编辑器插入文本（在光标位置）
 */
export async function typeInEditor(page: Page, text: string) {
  await page.evaluate((t) => {
    const view = (window as unknown as { __dbx_editor_view: any }).__dbx_editor_view;
    if (!view) throw new Error('EditorView not found on window.__dbx_editor_view');
    const pos = view.state.selection.main.head;
    view.dispatch({ changes: { from: pos, insert: t } });
  }, text);
}

/**
 * 清空编辑器内容
 */
export async function clearEditor(page: Page) {
  await page.evaluate(() => {
    const view = (window as unknown as { __dbx_editor_view: any }).__dbx_editor_view;
    if (!view) throw new Error('EditorView not found on window.__dbx_editor_view');
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } });
  });
}

/**
 * 获取编辑器当前内容
 */
export async function getEditorContent(page: Page): Promise<string> {
  return page.evaluate(() => {
    const view = (window as unknown as { __dbx_editor_view: any }).__dbx_editor_view;
    if (!view) throw new Error('EditorView not found on window.__dbx_editor_view');
    return view.state.doc.toString();
  });
}

/**
 * 设置编辑器内容（替换全部）
 */
export async function setEditorContent(page: Page, text: string) {
  await page.evaluate((t) => {
    const view = (window as unknown as { __dbx_editor_view: any }).__dbx_editor_view;
    if (!view) throw new Error('EditorView not found on window.__dbx_editor_view');
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
  }, text);
}

/**
 * 执行编辑器中的 SQL（通过 evaluate 调用编辑器的执行逻辑）
 */
export async function executeCurrentSql(page: Page) {
  // 先聚焦编辑器
  await page.click('.cm-editor .cm-content');
  await page.waitForTimeout(100);
  await page.keyboard.press('Meta+Enter');
}

/**
 * 等待查询结果出现（成功或失败）
 */
export async function waitForResult(page: Page, timeout = 10000) {
  // 等待结果 tab 出现（成功或失败图标）
  await page.waitForSelector('[class*="result"] svg, .text-emerald-600, .text-destructive', { timeout });
  // 额外等待确保结果渲染完成
  await page.waitForTimeout(300);
}

/**
 * 获取最新结果的行数据（表格内容）
 */
export async function getResultRows(page: Page): Promise<string[][]> {
  return page.evaluate(() => {
    const tbody = document.querySelector('table tbody');
    if (!tbody) return [];
    const rows: string[][] = [];
    tbody.querySelectorAll('tr').forEach((tr) => {
      const cells: string[] = [];
      // 跳过第一列（行号）
      tr.querySelectorAll('td').forEach((td, i) => {
        if (i > 0) cells.push(td.textContent?.trim() || '');
      });
      rows.push(cells);
    });
    return rows;
  });
}

/**
 * 获取结果表格的列名
 */
export async function getResultColumns(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const thead = document.querySelector('table thead');
    if (!thead) return [];
    const cols: string[] = [];
    thead.querySelectorAll('th').forEach((th, i) => {
      // 跳过第一列（#）
      if (i > 0) cols.push(th.textContent?.trim() || '');
    });
    return cols;
  });
}

/**
 * 获取结果状态信息文本
 */
export async function getResultStatus(page: Page): Promise<string> {
  const statusEl = page.locator('.text-emerald-600').first();
  if (await statusEl.isVisible()) {
    return (await statusEl.textContent()) ?? '';
  }
  const errorEl = page.locator('.text-destructive, [class*="destructive"]').first();
  if (await errorEl.isVisible()) {
    return 'error: ' + ((await errorEl.textContent()) ?? '');
  }
  return '';
}

/**
 * 获取补全列表项
 */
export async function getCompletionItems(page: Page): Promise<string[]> {
  return page.$$eval('.cm-completionLabel', els => els.map(e => e.textContent || ''));
}

/**
 * 等待补全面板出现
 */
export async function waitForCompletion(page: Page, timeout = 3000) {
  await page.waitForSelector('.cm-tooltip-autocomplete', { timeout });
}

/**
 * 关闭补全面板
 */
export async function dismissCompletion(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForSelector('.cm-tooltip-autocomplete', { state: 'hidden' }).catch(() => {});
}
