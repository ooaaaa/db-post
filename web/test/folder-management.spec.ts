import { test, expect } from '@playwright/test';
import { loginAndSetup } from './helpers/setup';

test.describe('目录管理', () => {
  test.beforeEach(async ({ page }) => {
    await loginAndSetup(page);
    // 清空目录数据，确保干净状态
    await page.evaluate(() => {
      localStorage.removeItem('dbx:folders');
    });
    await page.reload();
    await page.waitForTimeout(300);
  });

  test('在目录上 hover 显示 4 个操作按钮', async ({ page }) => {
    // 先创建一个测试目录
    await page.evaluate(() => {
      const folders = [{
        id: 'test-folder-hover',
        name: '业务库',
        sortOrder: 0,
        createdAt: Date.now(),
      }];
      localStorage.setItem('dbx:folders', JSON.stringify(folders));
    });
    await page.reload();
    await page.waitForTimeout(500);

    // hover 到目录
    const folderRow = page.locator('text=业务库').first();
    await folderRow.hover();
    await page.waitForTimeout(200);

    // 验证 4 个按钮都存在
    await expect(page.locator('button[title="在此目录新建连接"]')).toBeVisible();
    await expect(page.locator('button[title="新建子目录"]')).toBeVisible();
    await expect(page.locator('button[title="编辑名称"]').first()).toBeVisible();
    await expect(page.locator('button[title="删除目录"]')).toBeVisible();
  });

  test('点击"在此目录新建连接"按钮，对话框打开后保存连接归属正确', async ({ page }) => {
    // 创建测试目录
    await page.evaluate(() => {
      const folders = [{
        id: 'test-folder-add',
        name: '测试目录',
        sortOrder: 0,
        createdAt: Date.now(),
      }];
      localStorage.setItem('dbx:folders', JSON.stringify(folders));
    });
    await page.reload();
    await page.waitForTimeout(500);

    // hover 并点击"在此目录新建连接"
    await page.locator('text=测试目录').first().hover();
    await page.waitForTimeout(200);
    await page.click('button[title="在此目录新建连接"]');
    await page.waitForTimeout(500);

    // 验证对话框打开
    await expect(page.locator('text=添加 PostgreSQL 连接')).toBeVisible();

    // 通过 React 受控输入填写
    await page.evaluate(() => {
      const setNativeValue = (el: HTMLInputElement, value: string) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input'));
      const nameInput = inputs.find(i => i.maxLength === 30);
      if (nameInput) setNativeValue(nameInput, '_test_in_folder');
      const pwd = inputs.find(i => i.type === 'password');
      if (pwd) setNativeValue(pwd, 'postgres');
    });
    await page.waitForTimeout(200);

    // 点击保存
    await page.click('button:has-text("保存")');
    await page.waitForTimeout(500);

    // 验证连接的 folderId 是测试目录
    const folderId = await page.evaluate(() => {
      const conns = JSON.parse(localStorage.getItem('dbx:connections') || '[]');
      const conn = conns.find((c: { name: string }) => c.name === '_test_in_folder');
      return conn?.folderId;
    });
    expect(folderId).toBe('test-folder-add');

    // 清理
    await page.evaluate(() => {
      const conns = JSON.parse(localStorage.getItem('dbx:connections') || '[]');
      const filtered = conns.filter((c: { name: string }) => c.name !== '_test_in_folder');
      localStorage.setItem('dbx:connections', JSON.stringify(filtered));
    });
  });

  test('删除目录递归删除子目录和连接', async ({ page }) => {
    // 创建嵌套目录 + 测试连接
    await page.evaluate(() => {
      const folders = [
        { id: 'parent', name: '父目录', sortOrder: 0, createdAt: Date.now() },
        { id: 'child', name: '子目录', parentId: 'parent', sortOrder: 0, createdAt: Date.now() },
      ];
      const conns = JSON.parse(localStorage.getItem('dbx:connections') || '[]');
      conns.push({
        id: '_test_in_parent',
        name: '_test_in_parent',
        host: 'localhost',
        port: 5432,
        database: 'postgres',
        user: 'postgres',
        password: 'postgres',
        folderId: 'parent',
        createdAt: Date.now(),
      });
      conns.push({
        id: '_test_in_child',
        name: '_test_in_child',
        host: 'localhost',
        port: 5432,
        database: 'postgres',
        user: 'postgres',
        password: 'postgres',
        folderId: 'child',
        createdAt: Date.now(),
      });
      localStorage.setItem('dbx:folders', JSON.stringify(folders));
      localStorage.setItem('dbx:connections', JSON.stringify(conns));
    });
    await page.reload();
    await page.waitForTimeout(500);

    // hover 到父目录并点击删除
    await page.locator('text=父目录').first().hover();
    await page.waitForTimeout(200);
    await page.click('button[title="删除目录"]');
    await page.waitForTimeout(300);
    // 确认气泡中点击"删除"
    await page.click('button:has-text("删除")');
    await page.waitForTimeout(500);

    // 验证父目录、子目录、所有相关连接都被删除
    const state = await page.evaluate(() => {
      const folders = JSON.parse(localStorage.getItem('dbx:folders') || '[]');
      const conns = JSON.parse(localStorage.getItem('dbx:connections') || '[]');
      return {
        hasParent: folders.some((f: { id: string }) => f.id === 'parent'),
        hasChild: folders.some((f: { id: string }) => f.id === 'child'),
        hasParentConn: conns.some((c: { name: string }) => c.name === '_test_in_parent'),
        hasChildConn: conns.some((c: { name: string }) => c.name === '_test_in_child'),
      };
    });
    expect(state.hasParent).toBe(false);
    expect(state.hasChild).toBe(false);
    expect(state.hasParentConn).toBe(false);
    expect(state.hasChildConn).toBe(false);
  });
});
