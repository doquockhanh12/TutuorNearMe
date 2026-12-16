import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';
// Current MVP: no chat launcher; learner class posting remains accessible.
test('UI-COMP-S02 mobile post-class primary action is usable without the deferred chat launcher', async ({ page }) => {
  await resetDemo(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await login(page, 'minhanh', '/learner/post-class');
  await expect(page.locator('.floating-chat-container')).toHaveCount(0);
  const primary = page.getByRole('button', { name: /Tiếp tục/ });
  await primary.scrollIntoViewIfNeeded();
  await expect(primary).toBeVisible();
  const usable = await primary.evaluate(button => {
    const r = button.getBoundingClientRect();
    return [.15, .5, .85, .97].every(fraction => [.15, .5, .85].every(vertical => {
      const hit = document.elementFromPoint(r.left + r.width * fraction, r.top + r.height * vertical);
      return hit === button || button.contains(hit);
    }));
  });
  expect(usable, 'Every section of the primary action should accept its own clicks, including the right edge').toBe(true);
});

test('UI-COMP-S02 mobile class form controls remain usable without the deferred chat launcher', async ({ page }, testInfo) => {
  await resetDemo(page); await page.setViewportSize({ width:390, height:844 });
  await login(page,'minhanh','/learner/post-class');
  await expect(page.locator('.floating-chat-container')).toHaveCount(0);
  for (const selector of ['#class-subject','#class-budget']) {
    const control=page.locator(selector); await control.scrollIntoViewIfNeeded();
    await expect.poll(() => control.evaluate(node => {
      const r=node.getBoundingClientRect();
      return [.15,.5,.85].every(horizontal => {
        const hit=document.elementFromPoint(r.left+r.width*horizontal,r.top+r.height/2);
        return hit===node||node.contains(hit);
      });
    })).toBe(true);
    await page.screenshot({path:testInfo.outputPath(selector.slice(1)+'-launcher.png')});
  }
  await expect(page.getByRole('heading',{name:/Học phí/})).toBeVisible();
  await expect(page.getByRole('spinbutton',{name:'Học phí cố định (đ / buổi) *'})).toBeVisible();
});

test('UI-COMP-S02 mobile class form footer navigation remains usable without chat', async ({ page }) => {
  await resetDemo(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'minhanh', '/learner/post-class');
  await expect(page.locator('.floating-chat-container')).toHaveCount(0);
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'Cổng dành cho Gia sư', exact: true });
  await expect.poll(async () => {
    try {
      await link.scrollIntoViewIfNeeded({ timeout: 1000 });
      return await link.evaluate(element => {
        const r = element.getBoundingClientRect();
        return [.15, .5, .85].every(horizontal => {
          const hit = document.elementFromPoint(r.left + r.width * horizontal, r.top + r.height / 2);
          return hit === element || element.contains(hit);
        });
      });
    } catch (error) {
      if (String(error).includes('not attached')) return false;
      throw error;
    }
  }).toBe(true);
});

for (const height of [844, 900]) {
  test(`UI-COMP-S02 Tutor wallet remains unobstructed and mobile menu links to class discovery at 390x${height}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await resetDemo(page);
    await page.setViewportSize({ width: 390, height });
    await login(page, 'giabao', '/tutor/wallet');
    await page.evaluate(() => document.fonts.ready);
    const explanation = page.getByText(/^Thực nhận \d+% sau phí sàn \d+%\.$/);
    const launcher = page.locator('.floating-chat-container');
    await expect(explanation).toBeVisible();
    await expect(launcher).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('wallet-launcher.png') });
    await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
    const menu = page.getByRole('dialog', { name: 'Điều hướng gia sư' });
    await expect(menu.getByRole('link', { name: 'Tin nhắn', exact: true })).toHaveCount(0);
    await menu.getByRole('link', { name: 'Tìm lớp mới', exact: true }).click();
    await expect(page).toHaveURL(/\/tutor\/find-students$/);
    await expect(page.getByRole('heading', { name: /Tìm lớp/ })).toBeVisible();
  });
}
