import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

for (const role of ['guest', 'learner', 'tutor']) {
  test(`PUB-02 ${role} opens Help and official policy groups, with one policy link in the charity content`, async () => {
    const { context, page, pageErrors } = await scenario(browser, { role });
    try {
      await page.goto('/help');
      await expect(page.getByRole('heading', { level: 1, name: /Trung tâm Trợ giúp/ })).toBeVisible();
      const main = page.getByRole('main');
      await main.locator('a[href="/policies"]').first().click();
      await expect(page).toHaveURL(url => url.pathname === '/policies');
      for (const [id, name] of [
        ['terms', /Điều khoản sử dụng 15 điều/], ['policies', /Chính sách vận hành/],
        ['commitments', /Bản cam kết và Biểu mẫu/], ['rewards', /Thể lệ Khen thưởng Gia sư/],
        ['laws', /Văn bản pháp luật tham chiếu/],
      ]) {
        const tab = page.locator(`[data-policy-tab="${id}"]`);
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await expect(page).toHaveURL(url => url.searchParams.get('tab') === id);
        await expect(main.getByRole('region', { name })).toBeVisible();
      }
      await page.goBack();
      await expect(page).toHaveURL(url => url.pathname === '/help');
      const charity = role === 'guest' ? '/charity' : `/${role}/charity`;
      await page.goto(charity);
      const policy = main.locator('a[href="/policies?tab=rewards"]');
      await expect(policy).toHaveCount(1);
      await expect(main.locator('.chf-article-card')).toHaveCount(0);
      await policy.click();
      await expect(page).toHaveURL(url => url.pathname === '/policies' && url.searchParams.get('tab') === 'rewards');
      await expect(page.locator('[data-policy-tab="rewards"]')).toHaveAttribute('aria-selected', 'true');
      assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
  });
}

test('TF-PUBLIC-04 API landings label the real catalog and start onboarding without claiming to save a sample profile', async () => {
  const { context, page } = await scenario(browser, { role: 'guest' });
  try {
    await page.goto('/learner');
    await expect(page.getByRole('main')).not.toContainText('Xem hồ sơ mẫu');
    await page.goto('/tutor');
    const profile = page.locator('#profile');
    await expect(profile.getByRole('table')).toHaveCount(0);
    await expect(profile).not.toContainText('Lưu hồ sơ mẫu');
    await profile.getByRole('link', { name: 'Đăng ký hồ sơ gia sư' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/register/start' && url.searchParams.get('role') === 'tutor');
  } finally { await context.close(); }
});
