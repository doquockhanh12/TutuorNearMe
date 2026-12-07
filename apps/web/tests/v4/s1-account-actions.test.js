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
    await context.route('**/api/auth/logout', route => {
      const call = route.request();
      assert.equal(call.method(), 'POST');
      assert.deepEqual(call.postDataJSON(), {});
      assert.equal(call.headers()['x-account-id'], learnerAccount);
      assert.equal(call.headers()['x-csrf-token'], 'fixture');
      calls++;
      state.role = 'guest';
      return route.fulfill({ status: 204 });
    });
    try {
      await page.goto('/learner/dashboard');
      await page.getByRole('button', { name: 'Đăng xuất', exact: true }).filter({ visible: true }).click();
      await expect(page).toHaveURL(url => url.pathname === '/login');
      assert.equal(calls, 1);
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
    await context.route('**/api/auth/methods', route => route.fulfill({ json: model }));
    await context.route('**/api/auth/contacts', route => {
      const call = route.request();
      const { operationId: action, ...input } = call.postDataJSON();
      assert.match(action, operationId);
      assert.equal(call.headers()['x-account-id'], learnerAccount);
      assert.equal(call.headers()['x-csrf-token'], 'fixture');
      traffic.push(call.method());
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
      await contacts.getByRole('button', { name: 'Thêm liên hệ phụ' }).click();
      await expect(contacts.getByText(email, { exact: true })).toBeVisible();
      await page.reload();
      await expect(contacts.getByText(email, { exact: true })).toBeVisible();
      await contacts.getByRole('button', { name: 'Xóa', exact: true }).click();
      await expect(contacts.getByText(email, { exact: true })).toHaveCount(0);
      await page.reload();
      await expect(contacts.getByLabel('Giá trị', { exact: true })).toBeVisible();
      await expect(contacts.getByText(email, { exact: true })).toHaveCount(0);
      assert.deepEqual(traffic, ['POST', 'DELETE']);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});
