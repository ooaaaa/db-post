import { test, expect } from '@playwright/test';
import { loginAndSetup, focusEditor } from './helpers/setup';
import { setEditorContent, executeCurrentSql, getResultRows, getResultColumns } from './helpers/editor';

test.describe('CRUD 基础链路验证', () => {
  test.beforeEach(async ({ page }) => {
    await loginAndSetup(page);
    await focusEditor(page);
  });

  test('SELECT - 查询 users 表返回正确数据', async ({ page }) => {
    await setEditorContent(page, 'SELECT * FROM users ORDER BY id;');
    await executeCurrentSql(page);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });

    const columns = await getResultColumns(page);
    expect(columns).toContain('id');
    expect(columns).toContain('username');
    expect(columns).toContain('email');

    const rows = await getResultRows(page);
    expect(rows.length).toBeGreaterThanOrEqual(5);
  });

  test('INSERT - 插入新用户后查询可见', async ({ page }) => {
    // 先清理可能残留的测试数据
    await setEditorContent(page, "DELETE FROM users WHERE username = '_test_crud_user';");
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 插入测试数据
    await setEditorContent(page, "INSERT INTO users (username, email, status) VALUES ('_test_crud_user', '_test_crud@example.com', 'active');");
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 查询验证
    await setEditorContent(page, "SELECT * FROM users WHERE username = '_test_crud_user';");
    await executeCurrentSql(page);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });
    // 等待最新结果 tab 激活
    await page.waitForTimeout(500);

    const rows = await getResultRows(page);
    expect(rows.length).toBe(1);
    const columns = await getResultColumns(page);
    const usernameIdx = columns.indexOf('username');
    expect(rows[0][usernameIdx]).toBe('_test_crud_user');
  });

  test('UPDATE - 修改用户状态后查询验证', async ({ page }) => {
    // 确保测试数据存在
    await setEditorContent(page, "INSERT INTO users (username, email, status) VALUES ('_test_crud_user', '_test_crud@example.com', 'active') ON CONFLICT (username) DO NOTHING;");
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 执行 UPDATE
    await setEditorContent(page, "UPDATE users SET status = 'inactive' WHERE username = '_test_crud_user';");
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 查询验证
    await setEditorContent(page, "SELECT status FROM users WHERE username = '_test_crud_user';");
    await executeCurrentSql(page);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });
    await page.waitForTimeout(500);

    const rows = await getResultRows(page);
    expect(rows.length).toBe(1);
    expect(rows[0][0]).toBe('inactive');
  });

  test('DELETE - 删除测试数据后查询确认消失', async ({ page }) => {
    // 确保测试数据存在
    await setEditorContent(page, "INSERT INTO users (username, email, status) VALUES ('_test_crud_user', '_test_crud@example.com', 'active') ON CONFLICT (username) DO NOTHING;");
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 执行 DELETE
    await setEditorContent(page, "DELETE FROM users WHERE username = '_test_crud_user';");
    await executeCurrentSql(page);
    await page.waitForTimeout(1500);

    // 查询验证 - 应该没有结果
    await setEditorContent(page, "SELECT * FROM users WHERE username = '_test_crud_user';");
    await executeCurrentSql(page);
    await page.waitForTimeout(2000);

    // 验证无数据
    const noDataText = page.locator('text=无返回数据');
    const hasNoData = await noDataText.isVisible().catch(() => false);
    if (!hasNoData) {
      const rows = await getResultRows(page);
      expect(rows.length).toBe(0);
    } else {
      expect(hasNoData).toBe(true);
    }
  });
});
