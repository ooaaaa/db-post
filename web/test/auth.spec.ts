import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

/**
 * 鉴权链路 E2E
 *
 * 自带一个隔离的后端进程，通过 page.route 把前端发往 API 的请求转发过去，
 * 因此不依赖本机正在运行的服务和 Token。
 *
 * 前提：Web 服务已在 http://localhost:3333 运行（与其他 E2E 一致）。
 * 前端构建时的 NEXT_PUBLIC_API_URL 需与当前进程环境一致，默认 http://localhost:3901。
 */

const TOKEN = 'e2e-token-123';
const TOKEN_KEY = 'db_post_token';
const REPO_ROOT = path.resolve(__dirname, '../..');
const API_ORIGIN = new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3901').origin;

// 本机未安装 Playwright 自带 Chromium 时，可用 PLAYWRIGHT_CHANNEL=chrome 复用系统 Chrome
test.use({ channel: process.env.PLAYWRIGHT_CHANNEL as 'chrome' | 'msedge' | undefined });

let backend: ChildProcess | null = null;
let backendPort = 0;
let backendLog = '';

/** 等待测试后端就绪 */
async function waitForHealth(url: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // 进程还没起来，继续等
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`测试后端启动超时: ${url}\n${backendLog}`);
}

/** 把页面发往 API 的请求转发到隔离后端 */
async function routeApiToTestBackend(page: Page): Promise<void> {
  await page.route(
    (url) => url.origin === API_ORIGIN,
    async (route) => {
      const target = new URL(route.request().url());
      target.protocol = 'http:';
      target.hostname = '127.0.0.1';
      target.port = String(backendPort);
      const response = await route.fetch({ url: target.toString() });
      await route.fulfill({ response });
    },
  );
}

test.beforeAll(async ({}, testInfo) => {
  backendPort = 39070 + testInfo.workerIndex;
  backend = spawn(process.execPath, ['--import', 'tsx', 'service/src/index.ts'], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      DBX_TOKEN: TOKEN,
      DBX_TUNNEL: '0',
      DBX_TRUST_PROXY: '0',
      PORT: String(backendPort),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  backend.stdout?.on('data', (chunk) => { backendLog += String(chunk); });
  backend.stderr?.on('data', (chunk) => { backendLog += String(chunk); });
  backend.on('exit', (code) => { backendLog += `\n[backend exited ${code}]`; });

  await waitForHealth(`http://127.0.0.1:${backendPort}/api/health`);
});

test.afterAll(async () => {
  if (!backend || backend.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    backend!.once('exit', () => resolve());
    backend!.kill('SIGTERM');
    setTimeout(() => {
      backend?.kill('SIGKILL');
      resolve();
    }, 3000).unref();
  });
});

test.describe('鉴权链路', () => {
  test.beforeEach(async ({ page }) => {
    await routeApiToTestBackend(page);
  });

  test('未登录跳转、错误提示与正确登录', async ({ page }) => {
    await page.goto('/');
    await page.waitForURL((url) => url.pathname === '/login');

    const input = page.getByPlaceholder('请输入访问 Token');
    await input.fill('wrong-token');
    await page.getByRole('button', { name: '进入' }).click();
    await expect(page.getByText('Token 错误，请重新输入')).toBeVisible();

    await input.fill(TOKEN);
    await page.getByRole('button', { name: '进入' }).click();
    await page.waitForURL((url) => url.pathname === '/');
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY))
      .toBe(TOKEN);
  });

  test('失效 Token 弹窗重新输入并覆盖', async ({ page }) => {
    await page.goto('/login');
    await page.evaluate(
      ([key, token]) => localStorage.setItem(key, token),
      [TOKEN_KEY, TOKEN],
    );
    await page.goto('/');
    await page.waitForSelector('.cm-editor', { timeout: 10000 });

    await page.evaluate((key) => localStorage.setItem(key, 'stale-token'), TOKEN_KEY);
    await page.reload();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Token 已失效')).toBeVisible();

    await dialog.getByPlaceholder('请输入访问 Token').fill('wrong-again');
    await dialog.getByRole('button', { name: '验证并继续' }).click();
    await expect(dialog.getByText('Token 错误，请重新输入')).toBeVisible();

    await dialog.getByPlaceholder('请输入访问 Token').fill(TOKEN);
    await dialog.getByRole('button', { name: '验证并继续' }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY))
      .toBe(TOKEN);
  });

  // 放在最后：触发限流后会锁住该来源，后续用例请不要再使用同一后端
  test('连续失败触发限流提示', async ({ page }) => {
    await page.goto('/login');
    const input = page.getByPlaceholder('请输入访问 Token');

    for (let i = 1; i <= 5; i++) {
      await input.fill(`wrong-${i}`);
      await page.getByRole('button', { name: '进入' }).click();
      await expect(page.getByText('Token 错误，请重新输入')).toBeVisible();
    }

    await input.fill('wrong-6');
    await page.getByRole('button', { name: '进入' }).click();
    await expect(page.getByText('尝试次数过多，请 1 小时后再试')).toBeVisible();
  });
});
