import { test, expect } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';
import { DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';

test.beforeEach(async ({ page }) => resetDemo(page));

test('SCHED-001 offering weekly slots cancel and persist independently of profile duration', async ({ page }) => {
  await login(page, 'giabao', '/tutor/post-class');
  const originalSettings = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).settings, DOMAIN_STORAGE_KEY);
  await page.getByLabel('Tên lớp học', { exact: true }).fill('Lịch lớp kiểm thử');
  await page.getByRole('button', { name: 'Cấp 2', exact: true }).click();
  await page.getByLabel(/Học phí cố định/).fill('180000');
  await page.getByLabel(/Mục tiêu học tập cụ thể/).fill('Luyện phương trình và cách trình bày bài giải.');
  const open = () => page.getByRole('button', { name: 'Chỉnh sửa thời khóa biểu' }).click();
  await open();
  let dialog = page.getByRole('dialog', { name: 'Thời khóa biểu giảng dạy' });
  await dialog.getByRole('button', { name: 'Mở chi tiết 23:00' }).click();
  await expect(dialog.getByRole('button', { name: /Thêm lịch rảnh T2 23:40/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Thêm lịch rảnh T2 23:15', exact: true }).click();
  await expect(dialog.locator('.learner-schedule-slot-pill').filter({ hasText:'23:15 – 24:00' })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Hủy bỏ', exact: true }).click();
  await expect(page.locator('.learner-post-slot-badge').filter({ hasText:'23:15' })).toHaveCount(0);
  await open(); dialog = page.getByRole('dialog', { name: 'Thời khóa biểu giảng dạy' });
  await dialog.getByRole('button', { name: 'Mở chi tiết 08:00' }).click();
  await dialog.getByRole('button', { name: 'Thêm lịch rảnh T2 08:00', exact: true }).click();
  await dialog.getByRole('button', { name: 'Xác nhận lịch dạy', exact: true }).click();
  await expect(page.locator('.learner-post-slot-badge').filter({ hasText:'08:00' })).toHaveCount(1);
  await page.getByRole('button', { name:'Tiếp tục: Kiểm tra & Đăng tin' }).click();
  const review = page.getByRole('dialog', { name:'Kiểm tra thông tin trước khi đăng tin' });
  await review.getByRole('checkbox').check();
  await review.getByRole('button', { name:'Xác nhận & Đăng tin ngay' }).click();
  await expect(page).toHaveURL(/\/tutor\/classes\?tab=created/);
  const card = page.getByRole('article').filter({ has:page.getByRole('heading', { name:'Lịch lớp kiểm thử', exact:true }) });
  await expect(card).toContainText('08:00');
  await page.reload(); await expect(card).toContainText('08:00');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).settings, DOMAIN_STORAGE_KEY)).toEqual(originalSettings);
});

test('SCHED-002 overlapping weekly slots are rejected while retaining the draft dialog', async ({ page }) => {
  await login(page, 'giabao', '/tutor/post-class');
  await page.getByRole('button', { name:'Chỉnh sửa thời khóa biểu' }).click();
  const dialog = page.getByRole('dialog', { name:'Thời khóa biểu giảng dạy' });
  await dialog.getByRole('button', { name:'Mở chi tiết 18:00' }).click();
  await expect(dialog.getByRole('button', { name:'Thêm lịch rảnh T2 18:15', exact:true })).toBeDisabled();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'18:00'})).not.toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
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
