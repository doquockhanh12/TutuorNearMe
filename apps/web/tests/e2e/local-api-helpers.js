import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import { loadContext, pool } from '../../../api/test/local-persistent/runtime.mjs';
import { readAccounts } from '../../../api/test/local-persistent/accounts.mjs';

const calls = [];
const routeResults = [];
const pageHeadings = {
  '/learner/dashboard': 'Hồ sơ học viên & Quản lý tài khoản',
  '/learner/search': /^Tìm thấy \d+ gia sư phù hợp trong trang hiện tại$/,
  '/learner/map': 'Bản đồ gia sư gần bạn',
  '/learner/post-class': 'Đăng tin tìm gia sư & Tạo lớp học mới',
  '/learner/my-classes': 'Lớp học của tôi',
  '/requests': 'Yêu cầu học của tôi',
  '/learner/schedule': 'Thời khóa biểu tuần này',
  '/learner/wallet': 'Ví của tôi',
  '/tutor/dashboard': 'Bàn làm việc của bạn',
  '/tutor/find-students': 'Tìm lớp mới',
  '/tutor/classes': 'Quản lý lớp dạy & Tiến độ',
  '/tutor/profile': 'Hồ sơ gia sư',
  '/tutor/profile?view=preview': 'Hồ sơ & lịch sử giảng dạy',
  '/tutor/requests': 'Hộp thư yêu cầu học',
  '/tutor/timetable': 'Thời Khóa Biểu Giảng Dạy',
  '/tutor/wallet': 'Ví & Thu nhập',
  '/tutor/income': 'Thu nhập',
};
let fixturesPromise;
export function fixtures() {
  fixturesPromise ??= (async () => {
    const ctx = await loadContext();
    const accounts = readAccounts(ctx);
    assert.equal(accounts.length, 40);
    return { ctx, accounts, admin: pool(ctx), runtime: pool(ctx, { runtime: true }) };
  })();
  return fixturesPromise;
}

export function account(accounts, email) {
  const result = accounts.find(row => row.email === email);
  assert.ok(result, `Missing synthetic account ${email}`);
  return result;
}

export async function realLogin(ctx, user) {
  // Node fetch keeps credentials out of Playwright action logs and artifacts.
  const response = await fetch(`${ctx.authUrl}/token?grant_type=password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: user.password }),
    signal: AbortSignal.timeout(15_000),
  });
  calls.push({ endpoint: 'LOCAL AUTH /token?grant_type=password', actor: user.email, expected: 200, actual: response.status });
  assert.equal(response.status, 200, `Local GoTrue login rejected synthetic ${user.email}`);
  const body = await response.json();
  assert.ok(body.access_token);
  return { ...user, token: body.access_token };
}

export async function api(request, actor, method, path, data, expected = 200, headers = {}) {
  const response = await request.fetch(`/api/${path}`, {
    method,
    headers: { ...(actor?.token ? { Authorization: `Bearer ${actor.token}` } : {}), ...headers },
    ...(data === undefined ? {} : { data }),
  });
  let body;
  try { body = await response.json(); } catch { body = null; }
  calls.push({ endpoint: `${method} /api/${path}`, actor: actor?.email ?? 'browser-cookie',
    expected, actual: response.status(), code: body?.code ?? null, requestId: body?.requestId ?? null });
  const message = `${method} ${path}: ${body?.code ?? body?.error ?? 'no error code'}`;
  if (Array.isArray(expected)) expect(expected, message).toContain(response.status());
  else expect(response.status(), message).toBe(expected);
  return { response, body };
}

export async function browserLogin(page, user, target) {
  await page.goto(`/login?redirect=${encodeURIComponent(target)}`);
  await page.getByLabel('Username / Email / Số điện thoại *', { exact: true }).fill(user.email);
  const passwordInput = page.getByLabel('Mật khẩu *', { exact: true });
  try { await passwordInput.fill(user.password); }
  catch { throw new Error('Password input unavailable; credential details suppressed'); }
  const signedIn = page.waitForResponse(response => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST');
  try {
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    const response = await signedIn;
    calls.push({ endpoint: 'POST /api/auth/login', actor: user.email, transport: 'browser-cookie', expected: 200, actual: response.status() });
    expect(response.status()).toBe(200);
  } finally {
    if (await passwordInput.isVisible().catch(() => false)) await passwordInput.fill('').catch(() => {});
  }
  await expect(page).toHaveURL(new RegExp(`${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?|$)`));
}

export async function browserMutation(response, user, expected) {
  let body;
  try { body = await response.json(); } catch { body = null; }
  calls.push({ endpoint: `${response.request().method()} ${new URL(response.url()).pathname}`, actor: user.email,
    transport: 'browser-cookie', expected, actual: response.status(), code: body?.code ?? null, requestId: body?.requestId ?? null });
  expect(response.status()).toBe(expected);
  return body;
}

export async function auditRoutes(page, role, routes) {
  const directory = fileURLToPath(new URL('../../../../artifacts/frontend-local-integration/routes/', import.meta.url));
  mkdirSync(directory, { recursive: true });
  const failures = [], errors = [];
  let activeRoute;
  page.on('pageerror', error => {
    const message = error.message.slice(0, 240);
    errors.push(message);
    activeRoute?.errorMessages.push(message);
  });
  page.on('response', async response => {
    if (new URL(response.url()).pathname.startsWith('/api/') && response.status() >= 400) {
      failures.push({ path: new URL(response.url()).pathname, status: response.status() });
      let body;
      try { body = await response.json(); } catch { body = null; }
      calls.push({ endpoint: `${response.request().method()} ${new URL(response.url()).pathname}`, actor: role,
        expected: 200, actual: response.status(), code: body?.code ?? null, requestId: body?.requestId ?? null });
    }
  });
  for (const entry of routes) {
    const { path, heading: expectedHeading = pageHeadings[path], expectedPath = new URL(path, page.url()).pathname } = typeof entry === 'string' ? { path: entry } : entry;
    assert.ok(expectedHeading || path === '/messages', `Missing route-specific heading contract: ${path}`);
    const result = { role, route: path, widths: [1440, 390], status: 'FAIL', errorMessages: [], screenshots: [] };
    activeRoute = result;
    routeResults.push(result);
    await page.setViewportSize({ width: 1440, height: 900 });
    const link = page.locator(`a[href="${path}"]:visible`).first();
    if (await link.count()) await link.click();
    else await page.goto(path);
    await expect.poll(() => new URL(page.url()).pathname, { message: `Final URL for ${path}` }).toBe(expectedPath);
    const heading = path === '/messages'
      ? page.getByRole('heading', { name: role === 'tutor' ? 'Đoạn chat' : 'Tin nhắn', exact: true })
      : page.getByRole('heading', { level: 1, name: expectedHeading, exact: typeof expectedHeading === 'string' });
    await expect(heading, `Route-specific content for ${path}`).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors, `JavaScript errors at ${path}`).toEqual([]);
    expect(failures, `API failures at ${path}`).toEqual([]);
    await expect(heading, `Page content at ${path}`).toBeVisible();
    await expect(heading).not.toContainText(/Không tìm thấy|Đang tải/i);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(heading, `Correct page before screenshot: ${path} at ${width}`).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(expectedPath);
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow ${path} at ${width}`).toBe(true);
      const screenshot = `${directory}/${role}-${path.replaceAll('/', '_').replaceAll('?', '_')}-${width}.png`;
      await page.screenshot({ path: screenshot, fullPage: true });
      result.screenshots.push(screenshot);
    }
    Object.assign(result, { status: 'PASS', heading: await heading.innerText(), actualUrl: page.url(), javascriptErrors: 0, unexpectedHttpErrors: 0 });
  }
}

export async function saveEvidence() {
  const directory = fileURLToPath(new URL('../../../../artifacts/frontend-local-integration/', import.meta.url));
  mkdirSync(directory, { recursive: true });
  const evidence = JSON.stringify({ generatedAt: new Date().toISOString(),
    environment: 'TutorNearMe-Persistent-Test', calls, routes: routeResults }, null, 2);
  writeFileSync(`${directory}/http-evidence.json`, evidence);
  writeFileSync(`${directory}/http-evidence-${process.pid}.json`, evidence);
  if (fixturesPromise) {
    const { admin, runtime } = await fixturesPromise;
    await Promise.all([admin.end(), runtime.end()]);
    fixturesPromise = undefined;
  }
}
