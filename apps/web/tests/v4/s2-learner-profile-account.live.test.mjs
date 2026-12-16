import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const profilePath = '/api/learners/me/profile';
const registrantName = 'Phụ huynh đăng ký tổng hợp';
const displayName = 'Tên hiển thị hồ sơ tổng hợp';
const studentName = 'Người học có hồ sơ riêng';

test('LRN-09 desktop persists the display name and parent type and preserves verified registrant and separately declared student', { timeout: 120_000 }, async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Profile fixture denied an outbound request');
    }
    return originalFetch(input, options);
  };
  let live, browser, context;
  try {
    live = await startLiveBackend(startPortableAuthProfile);
    const db = live.profile.operator;
    await seedPolicies(db);
    const account = await seedAccount(db, 'learner', registrantName, 638);
    await db.query('UPDATE tnm_private.learner_student_profiles SET full_name=$2 WHERE account_id=$1', [account.id, studentName]);
    browser = await browserFixture();
    context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const headers = await signIn(page, account, 'learner', '/learner/profile');
    const getProfile = async () => {
      const result = await page.request.get(profilePath, { headers });
      expect(result.status()).toBe(200);
      return result.json();
    };
    const original = await getProfile();
    expect(original.registrantName).toBe(registrantName);
    expect(original.studentProfile.fullName).toBe(studentName);

    const identity = page.getByRole('region', { name: registrantName });
    await expect(identity.getByText('Người học', { exact: true }).first()).toBeVisible();
    await identity.getByRole('button', { name: 'Chỉnh sửa' }).click();
    await expect(identity.getByRole('alert')).toHaveCount(0);
    for (const [field, hint] of [
      [/Email/, 'Thay đổi email được xác minh tại trang Bảo mật tài khoản.'],
      [/Số điện thoại/, 'Thay đổi số điện thoại được xác minh tại trang Bảo mật tài khoản.'],
    ]) {
      await expect(identity.getByRole('textbox', { name: field })).not.toBeEditable();
      await expect(identity.getByText(hint, { exact: true })).toBeVisible();
    }
    const legalName = identity.getByRole('textbox', { name: /Họ và tên/ });
    await expect(legalName).toHaveValue(registrantName);
    await expect(legalName).toHaveJSProperty('readOnly', true);
    await identity.getByRole('textbox', { name: /Tên hiển thị/ }).fill(displayName);
    await identity.getByRole('combobox', { name: /Loại tài khoản/ }).selectOption('parent');
    const save = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profilePath);
    await identity.getByRole('button', { name: 'Lưu thay đổi' }).click();
    const saved = await save;
    expect(saved.status()).toBe(200);
    expect(saved.request().postDataJSON()).toEqual({ displayName, accountType: 'parent' });
    await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
    await page.reload();
    const updatedIdentity = page.getByRole('region', { name: displayName });
    await expect(updatedIdentity.getByText('Phụ huynh', { exact: true }).first()).toBeVisible();
    await expect(updatedIdentity.getByText(registrantName, { exact: true })).toBeVisible();
    expect(await getProfile()).toMatchObject({
      id: account.id, display_name: displayName, email: original.email, phone_e164: original.phone_e164,
      learner_profiles: { account_type: 'parent' }, registrantName, studentProfile: original.studentProfile,
    });
    await page.goto('/learner/post-class');
    await expect(page.locator('.learner-registrant-strip')).toContainText(registrantName);
    await page.getByTestId('autofill-student-profile-btn').click();
    await expect(page.getByRole('textbox', { name: /Họ tên học viên thực tế/ })).toHaveValue(studentName);
    await expect(page.locator('.learner-registrant-strip')).toContainText(registrantName);
    console.log('LRN-09 desktop verified editable display name/type, read-only contact fields, and separate verified registrant and student records after F5');
  } finally {
    await context?.close();
    await browser?.close();
    await live?.stop();
    globalThis.fetch = originalFetch;
  }
});
