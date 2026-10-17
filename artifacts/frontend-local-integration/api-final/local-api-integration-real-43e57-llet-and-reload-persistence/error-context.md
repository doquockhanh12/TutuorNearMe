# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: local-api-integration.spec.js >> real browser Learner login, posted-only wallet and reload persistence
- Location: tests\e2e\local-api-integration.spec.js:7:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 503
```

# Test source

```ts
  1   | import assert from 'node:assert/strict';
  2   | import { mkdirSync, writeFileSync } from 'node:fs';
  3   | import { fileURLToPath } from 'node:url';
  4   | import { expect } from '@playwright/test';
  5   | import { loadContext, pool } from '../../../api/test/local-persistent/runtime.mjs';
  6   | import { readAccounts } from '../../../api/test/local-persistent/accounts.mjs';
  7   | 
  8   | const calls = [];
  9   | const routeResults = [];
  10  | const pageHeadings = {
  11  |   '/learner/dashboard': 'Hồ sơ học viên & Quản lý tài khoản',
  12  |   '/learner/search': /^Tìm thấy \d+ gia sư phù hợp$/,
  13  |   '/learner/map': 'Bản đồ gia sư gần bạn',
  14  |   '/learner/post-class': 'Đăng tin tìm gia sư & Tạo lớp học mới',
  15  |   '/learner/my-classes': 'Lớp học của tôi',
  16  |   '/requests': 'Yêu cầu học của tôi',
  17  |   '/learner/schedule': 'Thời khóa biểu tuần này',
  18  |   '/learner/wallet': 'Ví của tôi',
  19  |   '/tutor/dashboard': 'Bàn làm việc của bạn',
  20  |   '/tutor/find-students': 'Tìm lớp mới',
  21  |   '/tutor/classes': 'Quản lý lớp dạy & Tiến độ',
  22  |   '/tutor/profile': 'Hồ sơ gia sư',
  23  |   '/tutor/profile?view=preview': 'Hồ sơ & lịch sử giảng dạy',
  24  |   '/tutor/requests': 'Hộp thư yêu cầu học',
  25  |   '/tutor/timetable': 'Thời Khóa Biểu Giảng Dạy',
  26  |   '/tutor/wallet': 'Ví & Thu nhập',
  27  |   '/tutor/income': 'Thu nhập',
  28  | };
  29  | let fixturesPromise;
  30  | export function fixtures() {
  31  |   fixturesPromise ??= (async () => {
  32  |     const ctx = await loadContext();
  33  |     const accounts = readAccounts(ctx);
  34  |     assert.equal(accounts.length, 40);
  35  |     return { ctx, accounts, admin: pool(ctx), runtime: pool(ctx, { runtime: true }) };
  36  |   })();
  37  |   return fixturesPromise;
  38  | }
  39  | 
  40  | export function account(accounts, email) {
  41  |   const result = accounts.find(row => row.email === email);
  42  |   assert.ok(result, `Missing synthetic account ${email}`);
  43  |   return result;
  44  | }
  45  | 
  46  | export async function realLogin(ctx, user) {
  47  |   // Node fetch keeps credentials out of Playwright action logs and artifacts.
  48  |   const response = await fetch(`${ctx.authUrl}/token?grant_type=password`, {
  49  |     method: 'POST', headers: { 'Content-Type': 'application/json' },
  50  |     body: JSON.stringify({ email: user.email, password: user.password }),
  51  |     signal: AbortSignal.timeout(15_000),
  52  |   });
  53  |   calls.push({ endpoint: 'LOCAL AUTH /token?grant_type=password', actor: user.email, expected: 200, actual: response.status });
  54  |   assert.equal(response.status, 200, `Local GoTrue login rejected synthetic ${user.email}`);
  55  |   const body = await response.json();
  56  |   assert.ok(body.access_token);
  57  |   return { ...user, token: body.access_token };
  58  | }
  59  | 
  60  | export async function api(request, actor, method, path, data, expected = 200, headers = {}) {
  61  |   const response = await request.fetch(`/api/${path}`, {
  62  |     method,
  63  |     headers: { ...(actor?.token ? { Authorization: `Bearer ${actor.token}` } : {}), ...headers },
  64  |     ...(data === undefined ? {} : { data }),
  65  |   });
  66  |   let body;
  67  |   try { body = await response.json(); } catch { body = null; }
  68  |   calls.push({ endpoint: `${method} /api/${path}`, actor: actor?.email ?? 'browser-cookie',
  69  |     expected, actual: response.status(), code: body?.code ?? null, requestId: body?.requestId ?? null });
  70  |   const message = `${method} ${path}: ${body?.code ?? body?.error ?? 'no error code'}`;
  71  |   if (Array.isArray(expected)) expect(expected, message).toContain(response.status());
  72  |   else expect(response.status(), message).toBe(expected);
  73  |   return { response, body };
  74  | }
  75  | 
  76  | export async function browserLogin(page, user, target) {
  77  |   await page.goto(`/login?redirect=${encodeURIComponent(target)}`);
  78  |   await page.getByLabel('Username / Email / Số điện thoại *', { exact: true }).fill(user.email);
  79  |   const passwordInput = page.getByLabel('Mật khẩu *', { exact: true });
  80  |   try { await passwordInput.fill(user.password); }
  81  |   catch { throw new Error('Password input unavailable; credential details suppressed'); }
  82  |   const signedIn = page.waitForResponse(response => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST');
  83  |   try {
  84  |     await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  85  |     const response = await signedIn;
  86  |     calls.push({ endpoint: 'POST /api/auth/login', actor: user.email, transport: 'browser-cookie', expected: 200, actual: response.status() });
> 87  |     expect(response.status()).toBe(200);
      |                               ^ Error: expect(received).toBe(expected) // Object.is equality
  88  |   } finally {
  89  |     if (await passwordInput.isVisible().catch(() => false)) await passwordInput.fill('').catch(() => {});
  90  |   }
  91  |   await expect(page).toHaveURL(new RegExp(`${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?|$)`));
  92  | }
  93  | 
  94  | export async function browserMutation(response, user, expected) {
  95  |   let body;
  96  |   try { body = await response.json(); } catch { body = null; }
  97  |   calls.push({ endpoint: `${response.request().method()} ${new URL(response.url()).pathname}`, actor: user.email,
  98  |     transport: 'browser-cookie', expected, actual: response.status(), code: body?.code ?? null, requestId: body?.requestId ?? null });
  99  |   expect(response.status()).toBe(expected);
  100 |   return body;
  101 | }
  102 | 
  103 | export async function auditRoutes(page, role, routes) {
  104 |   const directory = fileURLToPath(new URL('../../../../artifacts/frontend-local-integration/routes/', import.meta.url));
  105 |   mkdirSync(directory, { recursive: true });
  106 |   const failures = [], errors = [];
  107 |   let activeRoute;
  108 |   page.on('pageerror', error => {
  109 |     const message = error.message.slice(0, 240);
  110 |     errors.push(message);
  111 |     activeRoute?.errorMessages.push(message);
  112 |   });
  113 |   page.on('response', async response => {
  114 |     if (new URL(response.url()).pathname.startsWith('/api/') && response.status() >= 400) {
  115 |       failures.push({ path: new URL(response.url()).pathname, status: response.status() });
  116 |       let body;
  117 |       try { body = await response.json(); } catch { body = null; }
  118 |       calls.push({ endpoint: `${response.request().method()} ${new URL(response.url()).pathname}`, actor: role,
  119 |         expected: 200, actual: response.status(), code: body?.code ?? null, requestId: body?.requestId ?? null });
  120 |     }
  121 |   });
  122 |   for (const entry of routes) {
  123 |     const { path, heading: expectedHeading = pageHeadings[path], expectedPath = new URL(path, page.url()).pathname } = typeof entry === 'string' ? { path: entry } : entry;
  124 |     assert.ok(expectedHeading || path === '/messages', `Missing route-specific heading contract: ${path}`);
  125 |     const result = { role, route: path, widths: [1440, 390], status: 'FAIL', errorMessages: [], screenshots: [] };
  126 |     activeRoute = result;
  127 |     routeResults.push(result);
  128 |     await page.setViewportSize({ width: 1440, height: 900 });
  129 |     const link = page.locator(`a[href="${path}"]:visible`).first();
  130 |     if (await link.count()) await link.click();
  131 |     else await page.goto(path);
  132 |     await expect.poll(() => new URL(page.url()).pathname, { message: `Final URL for ${path}` }).toBe(expectedPath);
  133 |     const heading = path === '/messages'
  134 |       ? page.getByRole('heading', { name: role === 'tutor' ? 'Đoạn chat' : 'Tin nhắn', exact: true })
  135 |       : page.getByRole('heading', { level: 1, name: expectedHeading, exact: typeof expectedHeading === 'string' });
  136 |     await expect(heading, `Route-specific content for ${path}`).toBeVisible();
  137 |     await page.waitForLoadState('networkidle');
  138 |     expect(errors, `JavaScript errors at ${path}`).toEqual([]);
  139 |     expect(failures, `API failures at ${path}`).toEqual([]);
  140 |     await expect(heading, `Page content at ${path}`).toBeVisible();
  141 |     await expect(heading).not.toContainText(/Không tìm thấy|Đang tải/i);
  142 |     for (const width of [1440, 390]) {
  143 |       await page.setViewportSize({ width, height: 900 });
  144 |       await expect(heading, `Correct page before screenshot: ${path} at ${width}`).toBeVisible();
  145 |       expect(new URL(page.url()).pathname).toBe(expectedPath);
  146 |       await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  147 |       await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  148 |       expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow ${path} at ${width}`).toBe(true);
  149 |       const screenshot = `${directory}/${role}-${path.replaceAll('/', '_').replaceAll('?', '_')}-${width}.png`;
  150 |       await page.screenshot({ path: screenshot, fullPage: true });
  151 |       result.screenshots.push(screenshot);
  152 |     }
  153 |     Object.assign(result, { status: 'PASS', heading: await heading.innerText(), actualUrl: page.url(), javascriptErrors: 0, unexpectedHttpErrors: 0 });
  154 |   }
  155 | }
  156 | 
  157 | export async function saveEvidence() {
  158 |   const directory = fileURLToPath(new URL('../../../../artifacts/frontend-local-integration/', import.meta.url));
  159 |   mkdirSync(directory, { recursive: true });
  160 |   const evidence = JSON.stringify({ generatedAt: new Date().toISOString(),
  161 |     environment: 'TutorNearMe-Persistent-Test', calls, routes: routeResults }, null, 2);
  162 |   writeFileSync(`${directory}/http-evidence.json`, evidence);
  163 |   writeFileSync(`${directory}/http-evidence-${process.pid}.json`, evidence);
  164 |   if (fixturesPromise) {
  165 |     const { admin, runtime } = await fixturesPromise;
  166 |     await Promise.all([admin.end(), runtime.end()]);
  167 |     fixturesPromise = undefined;
  168 |   }
  169 | }
  170 | 
```