import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const flowId = 'c39d5883-2578-49c2-80aa-cb098a918706';
const tokenHash = 'synthetic_recovery_proof_for_desktop_only';
const email = 's1-recovery@example.test';
const password = 'Synthetic-recovery-password!';
let browser;

before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('T-API-206-WEB-SYNC and T-API-207-WEB-SYNC show generic recovery and reject an expired proof cleanly', async () => {
  const { page, context } = await scenario(browser, { role: 'guest' });
  const resets = [];
  let requests = 0;
  await page.route('**/api/auth/password/forgot', async route => {
    requests++;
    assert.deepEqual(route.request().postDataJSON(), { email, role: 'learner' });
    await route.fulfill({ status: 202, json: { flowId, state: 'verification_required', nextStep: 'email_verification' } });
  });
  await page.route('**/api/auth/password/reset', async route => {
    const body = route.request().postDataJSON();
    resets.push({ ...body, operationId: Boolean(body.operationId) });
    const accepted = resets.length === 2;
    await route.fulfill({ status: accepted ? 200 : 401, json: accepted ? { state: 'password_changed' } : {
      code: 'AUTH_RECOVERY_LINK_INVALID', message: 'Synthetic upstream detail',
    } });
  });
  try {
    await page.goto('/login');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(email);
    const forgot = page.getByRole('button', { name: 'Quên mật khẩu?' });
    await forgot.click();
    await expect(page.getByRole('alert')).toContainText('Chọn vai trò cần khôi phục mật khẩu');
    assert.equal(requests, 0);
    await page.getByLabel('Vai trò (bắt buộc khi khôi phục)').selectOption('learner');
    await forgot.click();
    await expect(page.getByText(/Nếu tài khoản đủ điều kiện/)).toBeVisible();
    assert.equal(requests, 1);

    const link = `/reset-password?flow=${flowId}&token_hash=${tokenHash}&type=recovery`;
    const openReset = async () => {
      await page.goto(link);
      await expect(page).toHaveURL(url => url.pathname === '/reset-password' && !url.search && !url.hash);
      await expect(page.getByRole('alert')).toHaveCount(0);
    };
    const submit = page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true });
    await openReset();
    await page.getByPlaceholder('Từ 12 đến 128 ký tự').fill('abc');
    await page.getByPlaceholder('Nhập lại mật khẩu mới').fill('abc');
    await submit.click();
    await expect(page.getByText('Mật khẩu phải dài từ 12 đến 128 ký tự.', { exact: true }).first()).toBeVisible();
    assert.equal(resets.length, 0);
    await page.getByPlaceholder('Từ 12 đến 128 ký tự').fill(password);
    await page.getByPlaceholder('Nhập lại mật khẩu mới').fill(password);
    await submit.click();
    await expect(page.getByRole('alert')).toContainText('Liên kết khôi phục đã hết hạn');
    await expect(page.getByText('Synthetic upstream detail')).toHaveCount(0);

    await openReset();
    await page.getByPlaceholder('Từ 12 đến 128 ký tự').fill(password);
    await page.getByPlaceholder('Nhập lại mật khẩu mới').fill(password);
    await submit.click();
    await expect(page.getByText(/Mật khẩu đã được cập nhật/)).toBeVisible();
    await page.getByRole('link', { name: 'Đến trang đăng nhập' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/login');
    assert.deepEqual(resets, Array(2).fill({ flowId, tokenHash, operationId: true, newPassword: password }));
  } finally {
    await context.close();
  }
});

for (const [provider, title] of [['google', 'Google'], ['facebook', 'Facebook']]) {
  test(`T-API-211-WEB-SYNC T-API-212-WEB-SYNC starts ${title} from the common login and shows provider eligibility before role selection`, async () => {
    const { context, page } = await scenario(browser, { role: 'guest' });
    const authorization = `https://oauth-fixture.example.test/${provider}`;
    const account = { id: '10000000-0000-4000-8000-000000000002', role: 'tutor', selectable: true };
    const proof = 'synthetic-oauth-proof';
    const origin = 'http://127.0.0.1:47550';
    let callbackCount = 0;
    const starts = [];
    const paths = [];
    context.on('response', response => {
      const url = new URL(response.url());
      if (url.pathname.startsWith('/api/auth/')) paths.push({ path: url.pathname.replace(/\/flows\/[^/]+$/, '/flows/:id'), status: response.status() });
    });
    await context.route(`**/api/auth/providers/${provider}/start`, route => {
      const request = route.request();
      assert.equal(request.method(), 'POST');
      assert.equal(request.headers()['x-csrf-token'], 'fixture');
      const { operationId, ...intent } = request.postDataJSON();
      assert.match(operationId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(intent, { intent: 'login' });
      starts.push(operationId);
      return route.fulfill({ json: { flowId: operationId, authorizationUrl: `${authorization}?flow=${operationId}` } });
    });
    await context.route(`${authorization}?**`, route => route.fulfill({ status: 302, headers: {
      Location: `${origin}/auth/callback?${new URLSearchParams({ flow: new URL(route.request().url()).searchParams.get('flow'), code: proof })}`,
      'Cache-Control': 'no-store',
    } }));
    await context.route('**/api/auth/flows/*', route => route.fulfill({ json: {
      kind: 'oauth', state: 'account_selection_required', flowId: starts.at(-1), accounts: [account],
    } }));
    await context.route('**/api/auth/providers/callback', route => {
      const request = route.request();
      assert.equal(request.method(), 'POST');
      assert.equal(request.headers()['x-csrf-token'], 'fixture');
      assert.deepEqual(request.postDataJSON(), { flowId: starts.at(-1), code: proof });
      callbackCount++;
      return route.fulfill(callbackCount === 1 ? { status: 401, json: { code: 'AUTH_METHOD_NOT_LINKED' } }
        : { json: { state: 'account_selection_required', flowId: starts.at(-1), accounts: [account] } });
    });
    try {
      // Finish the guest session check before starting a new sign-in. The 401
      // clears the previous account context, invalidating any in-flight action.
      const guestRefresh = page.waitForResponse(response =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/refresh');
      await page.goto('/login');
      const refresh = await guestRefresh;
      assert.equal(refresh.status(), 401);
      assert.equal(await refresh.finished(), null);
      await expect(page.getByRole('alert')).toHaveCount(0);
      const cta = page.getByRole('button', { name: `Tiếp tục với ${title}`, exact: true });
      await cta.click();
      await expect(page.getByRole('alert')).toContainText(/chưa được liên kết/i);
      await page.getByRole('link', { name: 'Quay lại đăng nhập' }).click();
      const secondCallback = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/providers/callback');
      await cta.click();
      assert.equal((await secondCallback).status(), 200);
      await expect(page, JSON.stringify(paths)).toHaveURL(url => url.pathname === '/auth/select-role');
      await expect(page.getByTestId('role-card-tutor')).toBeVisible();
      await page.reload();
      await expect(page.getByTestId('role-card-tutor')).toBeVisible();
      assert.equal(starts.length, 2);
      assert.notEqual(starts[0], starts[1]);
      assert.equal(callbackCount, 2);
    } finally { await context.close(); }
  });
}

test('AUTH-08 AUTH-15 keeps a cancelled Google sign-in out of the account chooser', async () => {
  const { page, context, requests } = await scenario(browser, { role: 'guest' });
  try {
    const returned = new URLSearchParams({ flow: flowId, error: 'access_denied', error_description: 'Synthetic provider detail' });
    await page.goto(`/auth/callback?${returned}`);
    await expect(page.getByRole('alert')).toContainText('Hãy bắt đầu lại từ trang đăng nhập');
    await expect(page.getByText('Synthetic provider detail')).toHaveCount(0);
    assert.equal(requests.some(({ path }) => path === '/api/auth/providers/callback'
      || path === '/api/auth/account/select' || path.startsWith('/api/auth/flows/')), false);
    await page.getByRole('link', { name: 'Quay lại đăng nhập' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/login');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { await context.close(); }
});
