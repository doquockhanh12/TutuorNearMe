import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';

test('Discovery sorts actual tutor cards and preserves profile targets without fabricated maps', async ({ page }) => {
  await resetDemo(page); await login(page,'minhanh','/learner/search');
  await expect(page.locator('.tutor-results-grid .tutor-card')).toHaveCount(6);
  const targets=await page.locator('.tutor-card__bottom a').evaluateAll(links=>links.map(link=>link.getAttribute('href')).sort());
  await page.getByLabel('Sắp xếp',{exact:true}).selectOption('price');
  expect(await page.locator('.tutor-card__bottom a').evaluateAll(links=>links.map(link=>link.getAttribute('href')).sort())).toEqual(targets);
  await expect(page.getByLabel('Bán kính')).toBeDisabled();
  await expect(page.locator('.tutor-map')).toHaveCount(0);
  await page.locator('#tutor-search').fill('Trần Gia Bảo'); await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click(); await expect(page.locator('.tutor-card')).toHaveCount(1);
  await page.locator('#tutor-search').fill('no-tutor-matches'); await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click(); await expect(page.getByRole('heading',{name:'Chưa tìm thấy gia sư phù hợp'})).toBeVisible();
});

test('Tutor class radius is explicitly unavailable without approved distance data', async ({ page }) => {
  await resetDemo(page); await login(page, 'giabao', '/tutor/find-students');
  await expect(page.getByText('Lọc bán kính chưa khả dụng: chưa có dữ liệu tọa độ được xác minh.', { exact: true })).toBeVisible();
});

for (const width of [1440,1024,390]) {
  test(`Discovery profile targets fit ${width}px while geography remains blocked`, async ({page}) => {
    await page.setViewportSize({width,height:900}); await resetDemo(page); await login(page,'minhanh','/learner/search');
    await page.evaluate(()=>document.fonts.ready);
    for(const link of await page.locator('.tutor-card__bottom a').all()){
      const linkBox=await link.boundingBox(),cardBox=await link.locator('xpath=ancestor::article').boundingBox();
      expect(linkBox.x+linkBox.width).toBeLessThanOrEqual(cardBox.x+cardBox.width+1);
    }
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(page.getByLabel('Bán kính')).toBeDisabled();
    await page.screenshot({path:`../../artifacts/learner-stitch/discovery-${width}.png`,fullPage:true});
  });
}
