import { test, expect } from '@playwright/test';
import { loginAndSetup, focusEditor } from './helpers/setup';
import { setEditorContent, clearEditor, getEditorContent, getCompletionItems, waitForCompletion, dismissCompletion } from './helpers/editor';

test.describe('SQL 智能补全', () => {
  test.beforeEach(async ({ page }) => {
    await loginAndSetup(page);
    await focusEditor(page);
    // 等待 schema 加载完成（侧边栏对象列表出现说明元数据已就绪）
    await page.waitForTimeout(2000);
  });

  test('输入 SQL 关键字前缀，出现关键字补全', async ({ page }) => {
    await clearEditor(page);
    // 聚焦编辑器并输入
    await page.click('.cm-editor .cm-content');
    await page.keyboard.type('SEL', { delay: 50 });
    
    await waitForCompletion(page);
    const items = await getCompletionItems(page);
    // 应该包含 SELECT 关键字
    const hasSelect = items.some(item => item.toUpperCase().includes('SELECT'));
    expect(hasSelect).toBe(true);
    await dismissCompletion(page);
  });

  test('FROM 后输入表名前缀，出现表名补全', async ({ page }) => {
    await clearEditor(page);
    await page.click('.cm-editor .cm-content');
    // 输入完整的 SELECT 语句前缀
    await page.keyboard.type('SELECT * FROM us', { delay: 50 });

    await waitForCompletion(page);
    const items = await getCompletionItems(page);
    const hasUsers = items.some(item => item.toLowerCase().includes('users'));
    expect(hasUsers).toBe(true);
    await dismissCompletion(page);
  });

  test('表名.后出现字段补全', async ({ page }) => {
    await clearEditor(page);
    await page.click('.cm-editor .cm-content');
    await page.keyboard.type('SELECT users.', { delay: 50 });

    await waitForCompletion(page);
    const items = await getCompletionItems(page);
    // 应该包含 users 表的字段
    const hasUsername = items.some(item => item.includes('username'));
    const hasEmail = items.some(item => item.includes('email'));
    expect(hasUsername).toBe(true);
    expect(hasEmail).toBe(true);
    await dismissCompletion(page);
  });

  test('选择补全项后文本正确插入', async ({ page }) => {
    await clearEditor(page);
    await page.click('.cm-editor .cm-content');
    await page.keyboard.type('SELECT * FROM us', { delay: 50 });

    await waitForCompletion(page);
    // 选择第一个补全项（应该是 users）
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);

    const content = await getEditorContent(page);
    expect(content.toLowerCase()).toContain('users');
  });
});
