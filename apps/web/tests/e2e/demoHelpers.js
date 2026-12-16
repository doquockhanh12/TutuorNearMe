import { expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';

export const fixedTime = new Date('2026-10-05T06:00:00+07:00');

export async function resetDemo(page, options = {}) {
  const referenceTime = options.referenceTime || fixedTime;
  await page.clock.install({ time: referenceTime });
  const workspace = options.state || createDemoState(referenceTime);
  if (options.lessons) workspace.lessons = options.lessons;
  if (options.savedByAccount) workspace.savedByAccount = options.savedByAccount;
  await page.addInitScript(({ seed, key: domainKey, options }) => {
    if (sessionStorage.getItem('tnm.e2e.initialized')) return;
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('tnm.') || key === 'tutornearme.demo-auth.v1') localStorage.removeItem(key);
    }
    sessionStorage.removeItem('tutornearme.demo-auth.v1');
    localStorage.setItem(domainKey, JSON.stringify(seed));
    if (options.user) localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({ user: options.user, accounts: [] }));
    if (options.legacySaved) localStorage.setItem('tnm.savedTutors', JSON.stringify(options.legacySaved));
    sessionStorage.setItem('tnm.e2e.initialized', 'true');
  }, { seed: workspace, key: DOMAIN_STORAGE_KEY, options });
}

export async function login(page, username, destination) {
  await page.goto(`/login?redirect=${encodeURIComponent(destination)}`);
  await page.getByLabel('Username / Email / Số điện thoại *').fill(username);
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const atDestination = (url) => url.pathname + url.search === destination;
  await page.waitForURL((url) => url.pathname === '/auth/select-role' || atDestination(url));
  if (new URL(page.url()).pathname === '/auth/select-role') {
    const role = username === 'giabao' ? 'Gia sư' : username === 'minhanh' ? 'Học viên' : null;
    const submit = role
      ? page.getByRole('button', { name: `Mở hồ sơ ${role}`, exact: true })
      : page.getByTestId('role-select-submit');
    // The router updates location before the outgoing login animation unmounts.
    await expect(page.getByRole('button', { name: 'Đăng nhập thành công', exact: true })).toHaveCount(0, { timeout: 15_000 });
    await submit.click();
  }
  await expect(page).toHaveURL(atDestination);
  await expect(page.getByTestId('role-select-submit')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toHaveCount(0);
}

export async function logout(page) {
  const signOut = page.getByRole('button', { name: 'Đăng xuất', exact: true });
  const openMenu = page.getByRole('button', { name: /^Mở menu(?: điều hướng)?$/ });
  await expect(signOut.or(openMenu).first()).toBeVisible();
  if (await openMenu.isVisible() && !(await signOut.evaluateAll(
    (items) => items.some(item => {
      const box = item.getBoundingClientRect();
      return box.width > 0 && box.right > 0 && box.left >= 0 && box.left < window.innerWidth;
    }),
  ))) await openMenu.click();
  await signOut.click();
}

export async function confirmLearnerPost(page) {
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay', exact: true }).click();
  await expect(page).toHaveURL(/\/learner\/classes\/[^/]+$/);
}
