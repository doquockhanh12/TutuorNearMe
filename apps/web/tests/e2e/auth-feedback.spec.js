import { expect, test } from '@playwright/test';

test('credential rejection clears and re-hides the password; success flies both ticks before redirect', async ({ page }) => {
  await page.goto('/login?redirect=%2Flearner%2Fprofile');
  const identity = page.getByLabel('Username / Email / Số điện thoại *');
  const password = page.getByLabel('Mật khẩu *', { exact: true });
  const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await identity.fill('minhanh');
  await password.fill('invalid-demo-password');
  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click();
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Tài khoản hoặc mật khẩu đã sai.');
  await expect(identity).toHaveValue('minhanh');
  await expect(password).toHaveValue('');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(password).toHaveCSS('border-top-color', 'rgb(227, 72, 94)');
  await password.fill('demo1234');
  await expect(password).not.toHaveAttribute('aria-invalid');
  await submit.click();
  await expect(page.locator('.login-field-tick')).toHaveCount(2);
  await page.waitForFunction(() => {
    const ticks = [...document.querySelectorAll('.login-field-tick')];
    return ticks.length === 2 && ticks.every(tick =>
      tick.offsetWidth <= 45 && new DOMMatrix(getComputedStyle(tick).transform).m42 < -3
    );
  });
  await expect(page).toHaveURL(/\/auth\/select-role\?redirect=%2Flearner%2Fprofile$/);
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/learner\/profile$/);
});

test('reduced motion keeps validation and login redirect without the flight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  const password = page.getByLabel('Mật khẩu *', { exact: true });
  const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await page.getByLabel('Username / Email / Số điện thoại *').fill('minhanh');
  await password.fill('invalid-demo-password');
  await submit.click();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  expect(await page.locator('.auth-card').evaluate(card => card.getAnimations().length)).toBe(0);
  await password.fill('demo1234');
  await submit.click();
  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/learner\/search$/);
});

test('registration summary moves focus, marks corrected inputs and retains mandatory consent', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/register');
  const submit = page.getByTestId('register-continue-consent-btn');
  const summary = page.locator('.register244-summary');
  await expect(summary).toHaveAttribute('data-open', 'false');
  await submit.click();
  await expect(summary.getByRole('status')).toHaveText('!8 mục cần kiểm tra');
  await expect(page.locator('#auth-fullName')).toBeFocused();
  const emailLink = summary.getByRole('link', { name: 'Email', exact: true });
  await emailLink.click();
  await expect(page.locator('#auth-email')).toBeFocused();
  for (const [key, value] of Object.entries({
    email: 'feedback@example.test', fullName: 'Nguyễn Văn Kiểm Thử', username: 'feedback_244',
    phone: '0938472056', address: 'Địa chỉ kiểm thử', password: 'test24499', confirmPassword: 'test24499',
  })) {
    await page.locator(`#auth-${key}`).fill(value);
    if (key === 'email') {
      await expect(summary.getByRole('status')).toHaveText('!7 mục cần kiểm tra');
      await expect(emailLink.locator('..')).toHaveAttribute('data-fixed', 'true');
      await expect(page.locator('#auth-email + .register244-check')).toHaveCSS('transform', 'none');
    }
  }
  await page.locator('#auth-accountType').selectOption('learner');
  await expect(summary).toHaveAttribute('data-open', 'false');
  await submit.click();
  await expect(page.getByTestId('sequential-consent-modal')).toBeVisible();
  const scroll = page.getByTestId('consent-scroll-container');
  for (const [checkbox, next] of [
    ['consent-terms-checkbox', 'consent-next-step-btn'],
    ['consent-commitment-checkbox', 'consent-final-confirm-btn'],
  ]) {
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
    await page.getByTestId(checkbox).check();
    await page.getByTestId(next).click();
  }
  await expect(page).toHaveURL(/\/learner\/search$/);
});

test('Super Admin keeps its separate immediate handoff', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username / Email / Số điện thoại *').fill('superadmin');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/super-admin$/);
});
