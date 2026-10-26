import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';

test.describe('Learner Class Detail - Session Scrubber & Tutor Request Cleanup', () => {

  test('Learner can view session scrubber, completed lesson details, materials, and graded homework', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-101');

    // Page title and subject
    await expect(page.locator('h1')).toContainText('Toán');

    // Session Scrubber presence
    const slider = page.getByRole('slider', { name: 'Thanh trượt tiến độ' });
    await expect(slider).toBeVisible();

    // Milestones check
    await expect(page.getByRole('button', { name: 'Buổi 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buổi 2' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buổi 3' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buổi 4' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buổi 5' })).toBeVisible();

    // Buổi 1 is active by default
    await expect(page.locator('.session-lesson-title')).toContainText('Buổi 1: Đại số - Ôn tập phương trình bậc nhất và căn bậc hai');

    // Section "Học cái gì"
    await expect(page.getByRole('heading', { name: 'Học cái gì', exact: true })).toBeVisible();
    await expect(page.locator('.session-progress-box')).toContainText('Đã hoàn thành 100% nội dung buổi 1');
    await expect(page.locator('.session-notes-box')).toContainText('Học viên tiếp thu nhanh');

    // Section "Bài giảng & Tài liệu"
    await expect(page.getByRole('heading', { name: 'Bài giảng & Tài liệu', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Tải bài giảng/ }).first()).toBeVisible();

    // Section "Bài tập về nhà đã nộp"
    await expect(page.getByRole('heading', { name: 'Bài tập về nhà đã nộp', exact: true })).toBeVisible();
    await expect(page.getByText('Bài tập ôn tập phương trình và rút gọn biểu thức')).toBeVisible();
    await expect(page.getByText('BaiLam_NguyenMinhAnh_Buoi1.pdf')).toBeVisible();
    await expect(page.getByText('9.0 / 10')).toBeVisible();
    await expect(page.getByText(/Bài làm rất tốt, trình bày mạch lạc và lập luận chặt chẽ/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tải bài làm' })).toBeVisible();
  });

  test('Learner navigating to unopened sessions (Buổi 3, 4, 5) sees notice and cannot preview content', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-101');

    // Click milestone Buổi 3
    await page.getByRole('button', { name: 'Buổi 3' }).click();

    // Verify unopened notice
    await expect(page.locator('.session-locked-title')).toHaveText('Buổi học này chưa mở');
    await expect(page.locator('.session-locked-notice')).toContainText('Chỉ có học viên là không xem trước được buổi học');

    // Verify materials and homework are hidden for unopened sessions
    await expect(page.getByRole('heading', { name: 'Học cái gì', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Bài giảng & Tài liệu', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Bài tập về nhà đã nộp', exact: true })).toHaveCount(0);

    // Click "Buổi kế tiếp" to step to Buổi 4
    await page.getByRole('button', { name: /Buổi kế tiếp/ }).click();
    await expect(page.locator('.session-locked-title')).toHaveText('Buổi học này chưa mở');

    // Move slider to Buổi 5
    const slider = page.getByRole('slider', { name: 'Thanh trượt tiến độ' });
    await slider.fill('5');
    await expect(page.locator('.session-locked-title')).toHaveText('Buổi học này chưa mở');

    // Back to Buổi 1 - content appears again
    await page.getByRole('button', { name: 'Buổi 1' }).click();
    await expect(page.locator('.session-lesson-title')).toContainText('Buổi 1');
    await expect(page.getByRole('heading', { name: 'Học cái gì', exact: true })).toBeVisible();
  });

  test('Learner can submit homework for Buổi 2 and see updated submission status', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-101');

    // Navigate to Buổi 2
    await page.getByRole('button', { name: 'Buổi 2' }).click();
    await expect(page.locator('.session-lesson-title')).toContainText('Buổi 2');

    // Homework in Buổi 2 is initially not submitted
    await expect(page.getByText('Chưa nộp bài')).toBeVisible();

    // File input and submit button
    const fileInput = page.getByLabel(/Chọn tệp nộp cho bài tập/);
    await fileInput.setInputFiles({
      name: 'BaiLam_HinhHoc_Buoi2.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 demo submission')
    });

    await page.getByRole('button', { name: 'Nộp bài tập về nhà' }).click();

    // Verify submission success and state change
    await expect(page.getByText('Đã nộp bài tập về nhà thành công!')).toBeVisible();
    await expect(page.getByText('Đã nộp bài', { exact: true })).toBeVisible();
    await expect(page.getByText('BaiLam_HinhHoc_Buoi2.pdf')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tải bài làm' })).toBeVisible();
  });

  test('Layout is clean, no horizontal overflow or clipped content on desktop (1440x850) and mobile (390x760)', async ({ page }) => {
    // Desktop Viewport
    await page.setViewportSize({ width: 1440, height: 850 });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/classes/post-101');
    await page.evaluate(() => document.fonts.ready);

    let scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    let innerWidth = await page.evaluate(() => window.innerWidth);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);

    await expect(page.locator('.session-scrubber-panel')).toBeVisible();
    await expect(page.locator('.session-detail-panel')).toBeVisible();

    // Mobile Viewport
    await page.setViewportSize({ width: 390, height: 760 });
    await page.goto('/learner/classes/post-101');
    await page.evaluate(() => document.fonts.ready);

    scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    innerWidth = await page.evaluate(() => window.innerWidth);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);

    await expect(page.locator('.session-scrubber-panel')).toBeVisible();
    await expect(page.locator('.session-detail-panel')).toBeVisible();

    // Step to unopened session on mobile
    await page.getByRole('button', { name: 'Buổi 3' }).click();
    await expect(page.locator('.session-locked-title')).toHaveText('Buổi học này chưa mở');
    scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    innerWidth = await page.evaluate(() => window.innerWidth);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
  });

  test('Tutor request detail page (/tutor/requests/req-1) does not contain online classroom section', async ({ page }) => {
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/requests/req-1');

    // Page loads tutor request detail
    await expect(page.locator('h1')).toContainText('Chi tiết yêu cầu');

    // Check that "Phòng học trực tuyến" / "Phòng Học Trực Tuyến" does NOT exist
    const onlineRoomMatches = page.getByText(/phòng học trực tuyến/i);
    await expect(onlineRoomMatches).toHaveCount(0);
  });

});
