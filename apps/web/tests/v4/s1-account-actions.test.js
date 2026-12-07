import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

const learnerAccount = '10000000-0000-4000-8000-000000000001';
const operationId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

test('T-API-201-WEB-SYNC signs out the selected role with its session nonce', async () => {
  const browser = await browserFixture();
  const state = { role: 'learner' };
  try {
    const { context, page, requests } = await scenario(browser, state);
    let calls = 0;
    const requestId = '63fb83f0-6d98-463e-9278-bcc26ebbb04b';
    await context.route('**/api/auth/logout', route => {
      const call = route.request();
      assert.equal(call.method(), 'POST');
      assert.deepEqual(call.postDataJSON(), {});
      assert.equal(call.headers()['x-account-id'], learnerAccount);
      assert.equal(call.headers()['x-csrf-token'], 'fixture');
      calls++;
      if (calls === 1) return route.fulfill({ status: 503, headers: { 'X-Request-Id': requestId },
        json: { code: 'SERVICE_UNAVAILABLE', requestId } });
      state.role = 'guest';
      return route.fulfill({ status: 204 });
    });
    try {
      await page.goto('/learner/dashboard');
      const logout = page.getByRole('button', { name: 'Đăng xuất', exact: true }).filter({ visible: true });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await logout.click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(page).toHaveURL(url => url.pathname === '/learner/dashboard');
      await logout.click();
      await expect(page).toHaveURL(url => url.pathname === '/login');
      assert.equal(calls, 2);
      await page.goto('/account/security');
      await expect(page).toHaveURL(url => url.pathname === '/login');
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('T-API-197-WEB-SYNC and T-API-002-WEB-SYNC add and remove an account contact across reloads', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'learner' });
    const email = 'contact-evidence@example.test';
    const contactId = '94812bf7-6aa4-4499-a07b-0a29f19b01ca';
    const model = { primary: {}, methods: [], secondary: [] };
    const traffic = [];
    const requestId = '09b99094-b904-4e95-a85a-90bf14bd7f17';
    const failures = new Set(['POST', 'DELETE']);
    await context.route('**/api/auth/methods', route => route.fulfill({ json: model }));
    await context.route('**/api/auth/contacts', route => {
      const call = route.request();
      const { operationId: action, ...input } = call.postDataJSON();
      assert.match(action, operationId);
      assert.equal(call.headers()['x-account-id'], learnerAccount);
      assert.equal(call.headers()['x-csrf-token'], 'fixture');
      traffic.push(call.method());
      if (failures.delete(call.method())) return route.fulfill({ status: 503, headers: { 'X-Request-Id': requestId },
        json: { code: 'SERVICE_UNAVAILABLE', requestId } });
      if (call.method() === 'POST') {
        assert.deepEqual(input, { kind: 'email', value: email });
        model.secondary = [{ ...input, id: contactId }];
      } else {
        assert.equal(call.method(), 'DELETE');
        assert.deepEqual(input, { id: contactId });
        model.secondary = [];
      }
      return route.fulfill({ json: { state: 'updated', id: contactId } });
    });
    try {
      await page.goto('/account/security');
      const contacts = page.locator('.auth-security-panel').filter({
        has: page.getByRole('heading', { name: 'Thông tin liên hệ phụ', exact: true }),
      });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await contacts.getByLabel('Loại liên hệ phụ').selectOption('email');
      await contacts.getByLabel('Giá trị', { exact: true }).fill(email);
      const add = contacts.getByRole('button', { name: 'Thêm liên hệ phụ' });
      await add.click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(contacts.getByText(email, { exact: true })).toHaveCount(0);
      await expect(contacts.getByLabel('Giá trị', { exact: true })).toHaveValue(email);
      await add.click();
      await expect(contacts.getByText(email, { exact: true })).toBeVisible();
      await page.reload();
      await expect(contacts.getByText(email, { exact: true })).toBeVisible();
      const remove = contacts.getByRole('button', { name: 'Xóa', exact: true });
      await remove.click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(contacts.getByText(email, { exact: true })).toBeVisible();
      await remove.click();
      await expect(contacts.getByText(email, { exact: true })).toHaveCount(0);
      await page.reload();
      await expect(contacts.getByLabel('Giá trị', { exact: true })).toBeVisible();
      await expect(contacts.getByText(email, { exact: true })).toHaveCount(0);
      assert.deepEqual(traffic, ['POST', 'POST', 'DELETE', 'DELETE']);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('T-API-203-WEB-SYNC and T-API-003-WEB-SYNC reflect the selected role’s login grants after linking and removal', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'learner' });
    const email = { method: 'email_password', enabled: false };
    const google = { method: 'google', enabled: true, canRevoke: false };
    const model = { primary: { email: 'grant-fixture@example.test', emailVerified: true }, methods: [email, google], secondary: [] };
    const requestId = '8cee9039-779f-48c5-9ea3-52d668afbcb0';
    const currentPassword = 'Only a synthetic test password';
    const traffic = [];
    const first = new Set(['POST', 'DELETE']);
    await context.route('**/api/auth/methods', route => route.fulfill({ json: model }));
    await context.route(/\/api\/auth\/methods\/email_password(?:\/link)?$/, route => {
      const call = route.request();
      const method = call.method();
      const { operationId: operation, ...payload } = call.postDataJSON();
      assert.match(operation, operationId);
      assert.equal(call.headers()['x-account-id'], learnerAccount);
      assert.equal(call.headers()['x-csrf-token'], 'fixture');
      traffic.push(method);
      if (method === 'POST') assert.deepEqual(payload, { currentPassword });
      else assert.equal(method, 'DELETE');
      if (first.delete(method)) return route.fulfill({ status: 503, headers: { 'X-Request-Id': requestId },
        json: { code: 'SERVICE_UNAVAILABLE', requestId } });
      email.enabled = method === 'POST';
      google.canRevoke = email.enabled;
      return route.fulfill({ json: { state: email.enabled ? 'authenticated' : 'unlinked' } });
    });
    try {
      await page.goto('/account/security');
      const row = label => page.locator('.auth-method-row').filter({ hasText: label });
      const grant = row('Email và mật khẩu');
      await expect(row('Google').getByRole('button', { name: 'Gỡ liên kết' })).toBeDisabled();
      await expect(page.getByRole('alert')).toHaveCount(0);
      const link = grant.getByRole('button', { name: 'Liên kết và xác minh' });
      await page.getByLabel('Mật khẩu hiện tại để xác nhận thao tác').fill(currentPassword);
      await link.click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(grant.getByText('Chưa liên kết', { exact: true })).toBeVisible();
      await link.click();
      await expect(grant.getByText('Đã liên kết', { exact: true })).toBeVisible();
      await page.reload();
      await expect(grant.getByText('Đã liên kết', { exact: true })).toBeVisible();
      const unlink = grant.getByRole('button', { name: 'Gỡ liên kết' });
      await unlink.click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(grant.getByText('Đã liên kết', { exact: true })).toBeVisible();
      await unlink.click();
      await expect(grant.getByText('Chưa liên kết', { exact: true })).toBeVisible();
      await expect(row('Google').getByRole('button', { name: 'Gỡ liên kết' })).toBeDisabled();
      await page.reload();
      await expect(grant.getByText('Chưa liên kết', { exact: true })).toBeVisible();
      assert.deepEqual(traffic, ['POST', 'POST', 'DELETE', 'DELETE']);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});
