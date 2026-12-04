import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';
test.skip(true, 'The chat launcher is deferred to the later MVP with AI Core V2.');
test('UI-COMP-S02 mobile chat launcher does not cover the post-class primary action', async ({ page }) => {
  await resetDemo(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await login(page, 'minhanh', '/learner/post-class');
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

test('UI-COMP-S02 mobile chat launcher avoids controls while scrolling the form', async ({ page }, testInfo) => {
  await resetDemo(page); await page.setViewportSize({ width:390, height:844 });
  await login(page,'minhanh','/learner/post-class');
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
  await expect(page.getByRole('heading',{name:/Mức học phí cố định đề xuất/})).toBeVisible();
});

test('UI-COMP-S02 mobile chat launcher does not obstruct footer navigation', async ({ page }) => {
  await resetDemo(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'minhanh', '/learner/post-class');
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'Không gian gia sư', exact: true });
  await link.scrollIntoViewIfNeeded();
  await expect.poll(() => link.evaluate(element => {
    const r = element.getBoundingClientRect();
    return [.15, .5, .85].every(horizontal => {
      const hit = document.elementFromPoint(r.left + r.width * horizontal, r.top + r.height / 2);
      return hit === element || element.contains(hit);
    });
  })).toBe(true);
});

for (const height of [844, 900]) {
  test(`UI-COMP-S02 Tutor wallet content stays unobstructed and mobile menu provides chat at 390x${height}`, async ({ page }, testInfo) => {
    await resetDemo(page);
    await page.setViewportSize({ width: 390, height });
    await login(page, 'giabao', '/tutor/wallet');
    await page.evaluate(() => document.fonts.ready);
    const explanation = page.getByText(/^Thực nhận \d+% sau phí sàn \d+%\.$/);
    const launcher = page.locator('.tutor-chat-widget .floating-chat-fab');
    await expect(explanation).toBeVisible();
    await expect(launcher).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('wallet-launcher.png') });
    await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
    await page.getByRole('dialog', { name: 'Điều hướng gia sư' }).getByRole('link', { name: 'Tin nhắn', exact: true }).click();
    await expect(page).toHaveURL(/\/messages$/);
    await expect(page.getByLabel('Tìm kiếm cuộc trò chuyện')).toBeVisible();
  });
}
