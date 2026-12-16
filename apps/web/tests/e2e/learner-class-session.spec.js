import { test, expect } from '@playwright/test';
import { resetDemo, login, fixedTime } from './demoHelpers.js';
import { createDemoState } from '../../src/features/domain/demoDomain.js';

test.describe('Learner Class Detail - DF-01..DF-06 Session Scrubber, Actions & Parity', () => {
  test('DF-01: Open class post (post-101) shows 0 sessions, no assigned tutor, and pending proposals', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-101');

    await expect(page.locator('h1')).toContainText('Toán – Lớp 8');
    await expect(page.locator('.session-milestone-node')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nhắn tin gia sư' })).toHaveCount(0);
    await expect(page.getByText('Chưa chốt gia sư')).toBeVisible();
    await expect(page.getByText(/Lớp đang chờ chọn gia sư/i)).toBeVisible();
  });

  test('DF-02 & DF-03: Learner can scrub post-104 (12 monotonic sessions), confirm completion, and rate a session', async ({ page }) => {
    const state = createDemoState(fixedTime);
    const lesson = state.lessons.find(item => item.classPostId === 'post-104' && item.sessionIndex === 8);
    expect(lesson).toBeTruthy();
    const midnight = new Date(`${lesson.date}T00:00:00+07:00`).getTime();
    const beforeStart = new Date(midnight + (lesson.start - 1) * 60000);
    const afterEnd = new Date(midnight + (lesson.end + 1) * 60000);
    await resetDemo(page, {state, referenceTime:beforeStart});
    await login(page, 'minhanh', '/learner/classes/post-104');

    await expect(page.locator('h1')).toContainText('Tiếng Anh – IELTS 6.5+');
    const slider = page.getByRole('slider', { name: 'Thanh trượt tiến độ' });
    await expect(slider).toBeVisible();
    await expect(page.locator('.session-milestone-node')).toHaveCount(12);
    await expect(page.locator('.session-scrubber-badge')).toContainText('7 / 12 buổi hoàn tất');

    // Select the eighth session explicitly; the initial selection follows the current lesson.
    await page.getByRole('button', { name: 'Buổi 8', exact: true }).click();
    await expect(page.getByRole('heading', {name:'Buổi học này chưa mở'})).toBeVisible();
    await expect(page.getByRole('button', {name:/Xác nhận hoàn thành buổi học/i})).toHaveCount(0);
    await page.clock.setFixedTime(afterEnd);
    await page.reload();
    await page.getByRole('button', { name: 'Buổi 8', exact: true }).click();
    await expect(page.locator('.session-lesson-title')).toContainText('Buổi 8 / 12');
    await expect(page.getByRole('heading', { name: 'Nội dung buổi học', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bài giảng & Tài liệu', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Tải bài giảng/ }).first()).toBeVisible();

    // Confirm completion on Buổi 8 -> 8 / 12 buổi hoàn tất
    await page.getByRole('button', { name: /Xác nhận hoàn thành buổi học/i }).click();
    await expect(page.locator('.session-scrubber-badge')).toContainText('8 / 12 buổi hoàn tất');

    // Submit 5-star review on Buổi 8
    await page.getByRole('button', { name: /5 sao/i }).first().click();
    await page.locator('.session-detail-panel textarea').first().fill('Gia sư giải thích chi tiết và bám sát mục tiêu IELTS.');
    await page.getByRole('button', { name: /Gửi đánh giá buổi học/i }).click();
    await expect(page.locator('.session-detail-panel')).toContainText('Gia sư giải thích chi tiết và bám sát mục tiêu IELTS.');
  });

  test('DF-02 & DF-04: Upcoming session (Buổi 11) hides lesson content, allows separate absence/reschedule, and keeps /appeals separate', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-104');

    await page.getByRole('button', { name: 'Buổi 11' }).click();
    await expect(page.locator('.session-locked-title')).toHaveText('Buổi học này chưa mở');
    await expect(page.locator('.session-locked-notice')).toContainText('sẽ tự động mở khi buổi học bắt đầu theo lịch');
    await expect(page.getByRole('heading', { name: 'Nội dung buổi học', exact: true })).toHaveCount(0);

    // Separate Hỗ trợ & Kháng cáo sidebar link to /appeals is always available
    await expect(page.getByRole('link', { name: /Gửi kháng cáo/i })).toBeVisible();

    // Per-session Báo vắng on Buổi 11 (no Xin đổi lịch)
    await page.locator('.session-absence-card').getByRole('button', { name: 'Báo vắng', exact: true }).click();
    await expect(page.locator('.session-absence-card')).not.toContainText('Xin đổi lịch');
    await page.locator('.session-absence-card textarea').fill('Em có lịch kiểm tra trùng giờ học tối Thứ 7.');
    await page.locator('.session-absence-card').getByRole('button', { name: /Gửi báo vắng/i }).click();
    await expect(page.locator('.session-absence-card')).toContainText('Em có lịch kiểm tra trùng giờ học tối Thứ 7.');
  });

  test('Learner can submit homework on post-108 Buổi 1 and see updated submission status', async ({ page }) => {
    const expectedLessons = createDemoState(fixedTime).lessons.filter(item => item.classPostId === 'post-108').length;
    expect(expectedLessons).toBeGreaterThan(0);
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-108');

    await page.getByRole('button', { name: 'Buổi 1', exact: true }).click();
    await expect(page.locator('.session-lesson-title')).toContainText(`Buổi 1 / ${expectedLessons}`);
    await expect(page.getByText('Chưa nộp bài')).toBeVisible();

    const fileInput = page.getByLabel(/Chọn tệp nộp cho bài tập/);
    await fileInput.setInputFiles({
      name: 'BaiLam_HinhHoc_Buoi2.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 submission')
    });

    await page.getByRole('button', { name: 'Nộp bài tập về nhà' }).click();
    await expect(page.getByText('Đã nộp bài tập về nhà thành công.')).toBeVisible();
    await expect(page.getByText('BaiLam_HinhHoc_Buoi2.pdf')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tải xuống' })).toBeVisible();
  });

  test('Layout is clean, no horizontal overflow on desktop (1440x850) and mobile (390x850)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 850 });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-104');
    await page.evaluate(() => document.fonts.ready);

    let scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    let innerWidth = await page.evaluate(() => window.innerWidth);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);

    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto('/learner/classes/post-104');
    await page.evaluate(() => document.fonts.ready);

    scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    innerWidth = await page.evaluate(() => window.innerWidth);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);

    await page.getByRole('button', { name: 'Buổi 11' }).click();
    await expect(page.locator('.session-locked-title')).toHaveText('Buổi học này chưa mở');
    scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    innerWidth = await page.evaluate(() => window.innerWidth);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
  });

  test('Tutor request detail page (/tutor/requests/req-1) does not contain online classroom section', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/requests/req-1');
    await expect(page.locator('h1')).toContainText('Chi tiết yêu cầu');
    await expect(page.getByText(/phòng học trực tuyến/i)).toHaveCount(0);
  });
});
