import { type Page } from '@playwright/test';

/**
 * 登录并进入主页，确保连接可用
 */
export async function loginAndSetup(page: Page) {
  // 先访问页面设置 localStorage
  await page.goto('/');
  await page.evaluate(() => {
    // 设置 token
    localStorage.setItem('db_post_token', 'test-token-123');
    // 设置连接
    const conn = {
      id: 'test-pg',
      name: 'test-pg',
      host: 'localhost',
      port: 5432,
      database: 'postgres',
      user: 'postgres',
      password: 'postgres',
      createdAt: Date.now(),
    };
    localStorage.setItem('dbx:connections', JSON.stringify([conn]));
  });
  // 刷新使设置生效
  await page.goto('/');
  // 等待编辑器加载完成
  await page.waitForSelector('.cm-editor', { timeout: 10000 });
  // 等待 EditorView 挂载到 window
  await page.waitForFunction(() => (window as any).__dbx_editor_view, { timeout: 5000 });
  await page.waitForTimeout(300);
}

/**
 * 聚焦编辑器
 */
export async function focusEditor(page: Page) {
  await page.click('.cm-editor');
  await page.waitForTimeout(100);
}
