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
