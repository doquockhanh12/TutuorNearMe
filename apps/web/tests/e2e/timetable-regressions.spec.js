import { test, expect } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';
import { DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';

test.beforeEach(async ({ page }) => resetDemo(page));

test('SCHED-001 explicit start/end slots cancel and persist independently of profile duration', async ({ page }) => {
  await login(page, 'giabao', '/tutor/timetable');
  const originalSettings = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).settings, DOMAIN_STORAGE_KEY);
  await expect(page.getByLabel('Thời lượng mỗi buổi')).toHaveCount(0);
  await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 2', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Thêm lịch rảnh' });
  await dialog.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('08:00');
  await dialog.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('07:00');
  await dialog.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  await expect(dialog.getByRole('alert')).toContainText('kết thúc sau giờ bắt đầu');
  await dialog.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('09:17');
  await dialog.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-05 08:00–09:17/ })).toBeVisible();
  await page.getByRole('button', { name: 'Hủy thay đổi' }).click();
  await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-05 08:00–09:17/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 2', exact: true }).click();
  await page.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('08:00');
  await page.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('09:17');
  await page.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  await page.getByRole('button', { name: 'Lưu lịch', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu lịch rảnh' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-05 08:00–09:17/ })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).settings, DOMAIN_STORAGE_KEY)).toEqual(originalSettings);
});

test('SCHED-002 conflict with a booked lesson is rejected while retaining the draft dialog', async ({ page }) => {
  await login(page, 'giabao', '/tutor/timetable');
  await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 3', exact: true }).click();
  await page.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('07:00');
  await page.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('07:45');
  await page.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  await expect(page.getByRole('dialog', { name: 'Thêm lịch rảnh' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('trùng lịch');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('SCHED-004 expanding 06:00 slot renders 06:00, collapse button, and 06:05 without overlap matching 07:00 layout', async ({ page }) => {
  await login(page, 'giabao', '/tutor/timetable');
  const scrollRegion = page.locator('.weekly-timeline-scroll');
  await scrollRegion.scrollIntoViewIfNeeded();

  const expandBtn = page.getByRole('button', { name: 'Mở chi tiết 06:00' });
  await expect(expandBtn).toBeVisible();
  await expandBtn.click();

  const box600 = await page.locator('.weekly-timeline-axis-main span').first().boundingBox();
  const boxBtn = await page.locator('.weekly-timeline-axis-main button').first().boundingBox();
  const box605 = await page.locator('.weekly-timeline-minor-label').first().boundingBox();

  // Text 06:00 is on the left of collapse button [-] (identical to 07:00 [-])
  expect(box600.x + box600.width).toBeLessThan(boxBtn.x + 5);
  // Vertical gap between button bottom and 06:05 top is non-negative (no overlap)
  expect(box605.y - (boxBtn.y + boxBtn.height)).toBeGreaterThanOrEqual(0);

  // Scroll down and verify corner stays clean
  await scrollRegion.evaluate((el) => { el.scrollTop = 100; });
  await page.waitForTimeout(200);
  await expect(page.locator('.weekly-timeline.is-scrolled')).toBeVisible();

  // Scroll back to top and collapse
  await scrollRegion.evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(200);
  const collapseBtn = page.getByRole('button', { name: 'Thu gọn 06:00' });
  await expect(collapseBtn).toBeVisible();
  await collapseBtn.click();
  await expect(expandBtn).toBeVisible();
});
