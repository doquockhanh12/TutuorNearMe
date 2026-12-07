import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, dashboards, fixtureRequest, oldMessageUrl, scenario } from './s0-browser-fixture.js';

const output = process.env.S0_WEB_EVIDENCE && resolve(process.env.S0_WEB_EVIDENCE);
const manifest = JSON.parse(readFileSync(new URL('../../../../docs/planning/v4/integration-manifest.json', import.meta.url)));
const webFixtureId = '10000000-0000-4000-8000-000000000010';
let browser;
before(async () => { browser = await browserFixture(); if (output && !existsSync(output)) mkdirSync(output, { recursive: true }); });
after(async () => browser?.close());

test('WEB-038 and BASE-04 browser: five roles, cold link and reload at 1440/390, light/dark', async () => {
  const evidence = [];
  for (const [role, path] of Object.entries(dashboards)) for (const width of [1440, 390]) {
    const theme = width === 1440 ? 'light' : 'dark';
    const authResponse = Promise.withResolvers();
    const { page, context, requests, pageErrors, consoleErrors } = await scenario(browser, { role, beforeAuthResponse: () => authResponse.promise }, { width, theme });
    try {
      await page.goto(oldMessageUrl, { waitUntil: 'commit' });
      await expect(page.getByRole('progressbar', { name: 'Đang khôi phục phiên đăng nhập…', exact: true })).toBeVisible();
      authResponse.resolve();
      await expect(page).toHaveURL(url => url.pathname === path && !url.search);
      await expect(page.getByRole('button', { name: 'Mở cửa sổ trò chuyện' })).toHaveCount(0);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.reload();
      await expect(page).toHaveURL(url => url.pathname === path && !url.search);
      await expect(page.locator('body')).not.toContainText(/Internal server error|AUTH_ACCOUNT_CONTEXT_CHANGED/);
      assert.equal(await page.evaluate(() => window.innerWidth), width);
      assertNoChat(requests);
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
      if (output && role === 'learner') await page.screenshot({ path: resolve(output, `base-04-${theme}.png`) });
      evidence.push({ role, width, theme, pathname: new URL(page.url()).pathname, requests, pageErrors, consoleErrors });
    } finally {
      authResponse.resolve();
      await context.close();
    }
  }
  if (output) writeFileSync(resolve(output, 'web-038-baseline.json'), JSON.stringify(evidence, null, 2));
});

test('TF-DEFER-01 browser: frozen route inventory challenged in API mode with no chat network', async () => {
  const byRole = { Public: 'guest', 'Phiên Auth': 'learner', Admin: 'admin', 'Theo phiên': 'learner', Learner: 'learner', SuperAdmin: 'super_admin', Tutor: 'tutor' };
  assert.equal(manifest.uiRoutes.length, 68);
  const visited = [];
  for (const [role, _] of Object.entries(dashboards)) {
    const { page, context, requests } = await scenario(browser, { role });
    try {
      const routes = manifest.uiRoutes.filter(route => byRole[route.role] === role);
      for (const { route } of routes) {
        const path = route === '*' ? '/route-khong-ton-tai' : route.replace(/:[^/]+/g, webFixtureId);
        const start = requests.length;
        await page.goto(path);
        await expect.poll(() => requests.slice(start).some(item => item.path === '/api/auth/me')).toBe(true);
        await expect(page.locator('#root')).not.toBeEmpty();
        visited.push({ role, route, pathname: new URL(page.url()).pathname, requests: requests.slice(start) });
      }
      assertNoChat(requests);
    } finally { await context.close(); }
  }
  assert.equal(visited.length, 68);
  if (output) writeFileSync(resolve(output, 'flow-defer-01-route-scan.json'), JSON.stringify(visited, null, 2));
});

test('DV-31, CORE-06 and TF-DEFER-04 browser: old notification fallback, profile link and structured request action', async () => {
  const base = { created_at: '2026-12-07T00:00:00Z', read_at: null, body: 'Thông báo kiểm thử' };
  const state = { role: 'learner', notifications: [
    { ...base, id: 'legacy-notification', title: 'Liên kết cũ', action_url: oldMessageUrl },
    { ...base, id: 'profile-notification', title: 'Xem hồ sơ', action_url: '/learner/profile' },
  ] };
  const { page, context, requests, pageErrors } = await scenario(browser, state);
  try {
    await page.goto('/learner/dashboard');
    const trigger = page.getByRole('button', { name: 'Thông báo', exact: true });
    const panel = page.getByRole('region', { name: 'Thông báo của bạn' });
    await trigger.click();
    await panel.getByRole('button', { name: /Liên kết cũ/ }).click();
    await expect(page).toHaveURL(/\/learner\/dashboard$/);
    await expect(panel).toHaveCount(0);
    await trigger.click();
    await panel.getByRole('button', { name: /Xem hồ sơ/ }).click();
    await expect(page).toHaveURL(/\/learner\/profile$/);
    await page.goto(fixtureRequest);
    await expect(page.getByRole('heading', { name: 'Chi tiết yêu cầu học' })).toBeVisible();
    await page.getByRole('button', { name: 'Hủy yêu cầu', exact: true }).click();
    await expect.poll(() => state.requestStatus).toBe('cancelled');
    await expect(page.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
    assert.equal(requests.filter(item => item.method === 'PATCH' && item.path.startsWith('/api/notifications')).length, 2);
    assert.equal(requests.filter(item => item.method === 'POST' && item.path === '/api' + fixtureRequest + '/cancel').length, 1);
    assertNoChat(requests);
    assert.deepEqual(pageErrors, []);
    if (output) writeFileSync(resolve(output, 'web-notifications.json'), JSON.stringify(requests, null, 2));
  } finally { await context.close(); }
});

test('TF-DEFER-03 browser: two tabs reopen legacy path after three account switches', async () => {
  const state = { role: 'learner', authDelay: 130 };
  const { page, context, requests, pageErrors } = await scenario(browser, state);
  const other = await context.newPage();
  try {
    await Promise.all([page.goto(oldMessageUrl), other.goto(oldMessageUrl)]);
    await Promise.all([page, other].map(tab => expect(tab).toHaveURL(/\/learner\/dashboard$/)));
    for (const role of ['tutor', 'learner', 'tutor']) {
      await page.goto('/account/security');
      const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Chuyển tài khoản' }) });
      await form.getByRole('combobox').selectOption({ label: role === 'tutor' ? 'Gia sư' : 'Người học' });
      await form.getByRole('button', { name: 'Xác thực và chuyển', exact: true }).click();
      await expect.poll(() => state.role).toBe(role);
      await expect(page).not.toHaveURL(/\/account\/security$/);
      await Promise.all([page.goto(oldMessageUrl), other.goto(oldMessageUrl)]);
      await Promise.all([page, other].map(tab => expect(tab).toHaveURL(url => url.pathname === dashboards[role])));
    }
    assert.equal(requests.filter(item => item.method === 'POST' && item.path === '/api/auth/account/switch').length, 3);
    assertNoChat(requests);
    assert.deepEqual(pageErrors, []);
    if (output) writeFileSync(resolve(output, 'flow-defer-03-switch.json'), JSON.stringify(requests, null, 2));
  } finally { await context.close(); }
});
