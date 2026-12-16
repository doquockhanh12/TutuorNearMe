import { test, expect } from '@playwright/test';
import { resetDemo, login, logout } from './demoHelpers.js';
import { demoReferenceData } from '../../src/data/demoReferenceData.js';
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetDemo(page);
});

test('AUTH-001 protected navigation keeps redirect through shared login and registration', async ({ page }) => {
  await page.goto('/tutors/quoc-bao');
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Nhập tên đăng nhập, email hoặc số điện thoại chính và mật khẩu.');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await page.getByRole('link', { name: 'Đăng ký người học', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('redirect')).toBe('/tutors/quoc-bao');
  await login(page, 'minhanh', '/tutors/quoc-bao');
  await expect(page.getByRole('heading', { name: 'Trần Gia Bảo', exact: true })).toBeVisible();
  await logout(page);
  await page.goto('/login?redirect=https://example.com');
  await page.getByLabel('Username / Email / Số điện thoại *').fill('minhanh');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/learner\/search$/);
});

for (const route of ['/register','/tutor/register']) {
  for (const provider of ['google','facebook']) {
    test(`AUTH-002 ${route} ${provider} follows the supported registration and linked-login flow`, async ({ page }) => {
      await page.goto(route);
      if (route === '/tutor/register') {
        await expect(page).toHaveURL(/\/register\/start\?role=tutor/);
        await page.getByRole('button', { name: 'Tiếp tục đăng ký tài khoản mới' }).click();
      }
      if (provider === 'facebook') {
        await expect(page.getByRole('button', { name: 'Tiếp tục với Facebook' })).toHaveCount(0);
        await expect(page.getByText('Facebook chỉ dùng để đăng nhập cho tài khoản đã chủ động liên kết trong Cài đặt bảo mật.', { exact: true })).toBeVisible();

        const linkedAccount = demoReferenceData.accounts.find(account => account.username === 'minhanh');
        await page.addInitScript(account => {
          localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({
            user: null,
            accounts: [{ ...account, linkedProviders: ['facebook'] }],
          }));
        }, linkedAccount);
        await page.goto('/login');
        await page.getByRole('button', { name: 'Tiếp tục với Facebook', exact: true }).click();
        await expect(page).toHaveURL(/\/auth\/select-role$/);
        await page.getByTestId('role-select-submit').click();
        await expect(page).toHaveURL(/\/learner\/search$/);
      } else {
        await page.getByRole('button', { name: 'Tiếp tục với Google', exact: true }).click();
        const payload = demoReferenceData.providerPayloads.google;
        await expect(page.getByLabel('Họ và tên đầy đủ *', { exact: true })).toHaveValue(payload.fullName);
        await expect(page.getByLabel(/^Email \*/)).toHaveValue(payload.email || '');
        await expect(page.getByLabel('Số điện thoại *', { exact: true })).toHaveValue(payload.phone || '');
        await expect(page.getByRole('button', { name: /Tiếp tục với/ })).toHaveCount(0);
        await expect(page.getByText('Hoặc điền thủ công', { exact: true })).toHaveCount(0);
        await expect(page.getByLabel('Mật khẩu *', { exact: true })).toHaveAttribute('required', '');
        await expect(page.getByLabel('Xác nhận mật khẩu *', { exact: true })).toHaveAttribute('required', '');
        await expect(page.getByText('Đã xác minh', { exact: true })).toBeVisible();
        await page.getByLabel(/^Email \*/).fill(demoReferenceData.accounts[0].email);
        await expect(page.getByText('Giá trị đã thay đổi — cần xác minh lại', { exact: true })).toBeVisible();
      }
    });
  }
}

test('AUTH-003 registration locks role to entry flow while learner keeps only Người học / Phụ huynh and redirects old tutor register', async ({ page }) => {
  await page.goto('/tutor/register');
  await expect(page).toHaveURL(/\/register\/start\?role=tutor/);
  await page.getByRole('button', { name: 'Tiếp tục đăng ký tài khoản mới' }).click();
  const lockedRole = page.getByTestId('register-role-locked');
  await expect(lockedRole).toBeVisible();
  await expect(lockedRole.locator('input')).toHaveValue('Gia sư');
  await expect(page.locator('#auth-accountType')).toHaveCount(0);

  await page.goto('/register');
  const accountTypeSelect = page.getByLabel('Bạn là *', { exact: true });
  await expect(accountTypeSelect).toBeVisible();
  await expect(accountTypeSelect.locator('option[value="learner"]')).toContainText('Người học');
  await expect(accountTypeSelect.locator('option[value="parent"]')).toContainText('Phụ huynh');
  await expect(accountTypeSelect.locator('option[value="tutor"]')).toHaveCount(0);
});

test('AUTH-004 phone validation invalid OTP success and ESC close', async ({ page }) => {
  await page.goto('/login');
  const trigger = page.getByRole('button', { name: 'Tiếp tục với số điện thoại' });
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('dialog').getByLabel('Số điện thoại', { exact: true }).fill('123');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('hợp lệ');
  await page.getByRole('dialog').getByLabel('Số điện thoại', { exact: true }).fill(demoReferenceData.accounts[0].phone);
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.getByLabel('Mã OTP 6 chữ số').fill('000000');
  await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Mã OTP chưa đúng');
  await page.getByLabel('Mã OTP 6 chữ số').fill('123456');
  await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/learner\/search$/);
});
