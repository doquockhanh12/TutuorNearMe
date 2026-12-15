import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

const operationId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

test('T-API-208/209/210-WEB-SYNC TF-METHOD-04 shows the verified primary phone in security and profile', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'learner' });
    const flowId = 'a45a4632-d90f-4300-817d-beace21b3fc2';
    const currentPassword = 'Only a synthetic test password';
    const before = '+12025550121', after = '+12025550122';
    const primary = { phone: before, phoneVerified: true };
    const model = { primary, methods: [], secondary: [] };
    const waiting = { flowId, kind: 'primary', state: 'waiting_role_consents', nextStep: 'role_consents',
      requiredAccounts: [{ id: '10000000-0000-4000-8000-000000000002', role: 'tutor' }] };
    const verification = { flowId, kind: 'primary', state: 'verification_required', nextStep: 'phone_verification', verificationTarget: 'new_primary' };
    let flow = waiting;
    const sent = [];
    let methodsReads = 0;
    await context.route('**/api/auth/methods', route => {
      methodsReads++;
      return route.fulfill({ json: model });
    });
    await context.route('**/api/users/me/profile', route => route.fulfill({ json: {
      id: '10000000-0000-4000-8000-000000000001', role: 'learner', status: 'active',
      display_name: 'Học viên kiểm thử', phone_e164: primary.phone, phone_verified_at: '2026-12-08T00:00:00.000Z',
    } }));
    await context.route('**/api/auth/flows/' + flowId, route => route.fulfill({ json: flow }));
    await context.route('**/api/auth/primary/*', route => {
      const request = route.request();
      const step = new URL(request.url()).pathname.split('/').at(-1);
      assert.equal(request.method(), 'POST');
      assert.equal(request.headers()['x-csrf-token'], 'fixture');
      const { operationId: operation, ...payload } = request.postDataJSON();
      assert.match(operation, operationId);
      sent.push(step);
      if (step === 'start') {
        assert.deepEqual(payload, { kind: 'phone', value: after, currentPassword });
        return route.fulfill({ json: flow });
      }
      if (step === 'consent') {
        assert.deepEqual(payload, { flowId, currentPassword });
        flow = verification;
        return route.fulfill({ json: flow });
      }
      assert.equal(step, 'verify');
      assert.deepEqual(payload, { flowId, otp: '654321' });
      flow = { flowId, kind: 'primary', state: 'primary_updated' };
      primary.phone = after;
      return route.fulfill({ json: { state: 'primary_updated' } });
    });
    try {
      await page.goto('/learner/profile');
      await expect(page.getByText(before, { exact: true }).first()).toBeVisible();
      const securityLink = () => page.locator('a[href="/account/security"]:visible').first();
      await securityLink().click();
      const form = page.locator('.auth-security-panel').filter({
        has: page.getByRole('heading', { name: 'Thay đổi thông tin đăng nhập chính' }),
      });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.getByText(before, { exact: true })).toBeVisible();
      await page.getByLabel('Mật khẩu hiện tại để xác nhận thao tác').fill(currentPassword);
      await form.getByLabel('Loại').selectOption('phone');
      await form.getByLabel('Thông tin chính mới').fill(after);
      await form.getByRole('button', { name: 'Bắt đầu xác minh thay đổi' }).click();
      await expect(page.getByText('Cần xác nhận tại Gia sư.')).toBeVisible();
      const pendingState = await page.getByText('waiting_role_consents', { exact: true }).count();
      const flowRead = page.waitForResponse(response =>
        response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/auth/flows/' + flowId);
      await page.getByRole('link', { name: 'Phiên thay đổi đang chờ' }).click();
      const response = await flowRead;
      assert.equal(response.status(), 200);
      assert.equal((await response.json()).flowId, flowId);
      await expect(page).toHaveURL(url => url.searchParams.get('consent') === flowId);
      await expect(page.getByText('Cần xác nhận tại Gia sư.')).toBeVisible();
      const password = page.getByLabel('Mật khẩu hiện tại để xác nhận thao tác');
      await password.click();
      await password.fill(currentPassword);
      await expect(password).toHaveValue(currentPassword);
      await page.getByRole('button', { name: 'Tôi xác nhận cho vai trò hiện tại' }).click();
      const digits = page.getByRole('textbox', { name: 'Mã xác minh SĐT chính mới' });
      await digits.fill('654321');
      await page.getByRole('button', { name: 'Xác minh mã' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Máy chủ đã xác nhận' })).toBeVisible();
      await expect.poll(async () => ({
        internalStateLabels: pendingState,
        oldPrimary: await page.getByText(before, { exact: true }).count(),
        confirmedPrimary: await page.getByText(after, { exact: true }).count(),
      }), { message: 'Localized consent and updated primary contact without reload' })
        .toEqual({ internalStateLabels: 0, oldPrimary: 0, confirmedPrimary: 1 });

      await page.evaluate(() => history.go(-2));
      await expect(page).toHaveURL(/\/learner\/profile$/);
      await expect(page.getByText(after, { exact: true }).first(), 'Profile uses the newly verified primary without a page reload').toBeVisible();
      await expect(page.getByText(before, { exact: true })).toHaveCount(0);
      await securityLink().click();
      await page.reload();
      await expect(page.getByText(after, { exact: true })).toBeVisible();
      assert.deepEqual(sent, ['start', 'consent', 'verify']);
      assert.ok(methodsReads >= 3);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('AV-22/26/40 retains the primary settings form when either contact belongs to a different UID', async () => {
  const browser = await browserFixture();
  try {
    const { page, context, requests } = await scenario(browser, { role: 'learner' });
    const signedInEmail = 'current-primary@example.test';
    const occupied = [
      { kind: 'email', value: 'occupied-primary@example.test', code: 'AUTH_PRIMARY_EMAIL_EXISTS', message: /Email này đã tồn tại/ },
      { kind: 'phone', value: '+12025550144', code: 'AUTH_PRIMARY_PHONE_EXISTS', message: /Số điện thoại này đã tồn tại/ },
    ];
    await context.route('**/api/auth/methods', route => route.fulfill({
      json: { primary: { email: signedInEmail, emailVerified: true }, methods: [], secondary: [] },
    }));
    const starts = [];
    await context.route('**/api/auth/primary/start', async route => {
      const { kind, value } = route.request().postDataJSON();
      starts.push({ kind, value });
      const { code } = occupied.find(contact => contact.kind === kind);
      await route.fulfill({ status: 409, json: { code, message: 'Private provider test detail' } });
    });
    try {
      await page.goto('/account/security');
      const form = page.locator('.auth-security-panel').filter({
        has: page.getByRole('heading', { name: 'Thay đổi thông tin đăng nhập chính' }),
      });
      await expect(page.getByRole('alert')).toHaveCount(0);
      for (const { kind, value, message } of occupied) {
        await page.getByLabel('Mật khẩu hiện tại để xác nhận thao tác').fill('Synthetic alternate contact password');
        await form.getByLabel('Loại').selectOption(kind);
        await form.getByLabel('Thông tin chính mới').fill(value);
        await form.getByRole('button', { name: 'Bắt đầu xác minh thay đổi' }).click();
        await expect(page.getByRole('alert')).toContainText(message);
        await expect(form.getByLabel('Thông tin chính mới')).toHaveValue(value);
        await expect(page.getByText(signedInEmail, { exact: true })).toBeVisible();
        await expect(page.getByText('Private provider test detail')).toHaveCount(0);
      }
      assert.deepEqual(starts, occupied.map(({ kind, value }) => ({ kind, value })));
      assert.equal(requests.some(({ path }) => path === '/api/auth/primary/verify'), false);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});
