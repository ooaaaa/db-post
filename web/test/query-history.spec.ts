import { test, expect } from '@playwright/test';
import { loginAndSetup, focusEditor } from './helpers/setup';
import { setEditorContent, executeCurrentSql, clearEditor, getEditorContent } from './helpers/editor';

test.describe('查询历史面板', () => {
  test.beforeEach(async ({ page }) => {
    await loginAndSetup(page);
    // 清空历史记录，确保干净状态
    await page.evaluate(() => localStorage.removeItem('dbx:history'));
    await focusEditor(page);
  });

  test('执行 SQL 后历史面板中出现记录', async ({ page }) => {
    // 执行一条 SQL
    await setEditorContent(page, "SELECT * FROM users WHERE username = 'zhangsan';");
    await executeCurrentSql(page);
    await page.waitForTimeout(2000);

    // 打开历史面板
    await page.click('button:has-text("历史")');
    await page.waitForTimeout(300);

    // 验证历史记录存在
    const historyItem = page.locator('[data-testid="history-item"]');
    await expect(historyItem.first()).toBeVisible();
    // 验证内容包含执行的 SQL
    await expect(historyItem.first()).toContainText('SELECT');
  });

  test('历史记录显示耗时和行数', async ({ page }) => {
    // 执行一条有结果的 SQL
    await setEditorContent(page, 'SELECT * FROM users;');
    await executeCurrentSql(page);
    await page.waitForTimeout(2000);

    // 打开历史面板
    await page.click('button:has-text("历史")');
    await page.waitForTimeout(300);

    const firstItem = page.locator('[data-testid="history-item"]').first();
    // 验证显示行数
    await expect(firstItem.locator('text=/\\d+ 行/')).toBeVisible();
    // 验证显示耗时
    await expect(firstItem.locator('text=/\\d+ms/')).toBeVisible();
  });

  test('失败的 SQL 显示错误状态', async ({ page }) => {
    // 执行一条会失败的 SQL
    await setEditorContent(page, 'SELECT * FROM nonexistent_table_xyz_123;');
    await executeCurrentSql(page);
    await page.waitForTimeout(2000);

    // 打开历史面板
    await page.click('button:has-text("历史")');
    await page.waitForTimeout(300);

    const firstItem = page.locator('[data-testid="history-item"]').first();
    // 验证显示错误状态
    await expect(firstItem.locator('text=错误')).toBeVisible();
  });

  test('搜索历史记录', async ({ page }) => {
    // 执行两条不同的 SQL
    await setEditorContent(page, 'SELECT * FROM users;');
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    await setEditorContent(page, 'SELECT * FROM orders;');
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 打开历史面板
    await page.click('button:has-text("历史")');
    await page.waitForTimeout(300);

    // 搜索 "orders"
    await page.fill('input[placeholder*="搜索"]', 'orders');
    await page.waitForTimeout(300);

    // 验证过滤结果
    const items = page.locator('[data-testid="history-item"]');
    const count = await items.count();
    expect(count).toBe(1);
    await expect(items.first()).toContainText('orders');
  });

  test('点击历史记录填入编辑器', async ({ page }) => {
    // 执行一条 SQL
    const testSql = "SELECT username, email FROM users WHERE status = 'active';";
    await setEditorContent(page, testSql);
    await executeCurrentSql(page);
    await page.waitForTimeout(2000);

    // 清空编辑器
    await clearEditor(page);
    const emptyContent = await getEditorContent(page);
    expect(emptyContent).toBe('');

    // 打开历史面板
    await page.click('button:has-text("历史")');
    await page.waitForTimeout(300);

    // 点击历史记录
    const firstItem = page.locator('[data-testid="history-item"]').first();
    await firstItem.click();
    await page.waitForTimeout(300);

    // 验证编辑器内容被更新
    const content = await getEditorContent(page);
    expect(content).toBe(testSql);
  });
});
