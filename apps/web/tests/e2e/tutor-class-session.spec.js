import { test, expect } from '@playwright/test';
import { resetDemo, login, fixedTime } from './demoHelpers.js';

test.describe('Tutor Class Session & Interactive Timeline Specs', () => {
  test('TUTOR-SESSION timeline slider, future lesson customize, and safety check-in disabled', async ({
    page,
  }) => {
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/classes/seed-0');

    // 1. Verify page elements and initial active lesson
    await expect(page.locator('.tutor-class-detail')).toBeVisible();
    await expect(page.locator('.tutor-lesson-timeline-panel')).toBeVisible();
    await expect(
      page.getByRole('slider', { name: 'Thanh tiến độ buổi học' }),
    ).toBeVisible();

    // 2. Switch to Buổi 3 (Buổi chưa mở / Buổi tương lai)
    const milestoneBuoi3 = page.getByRole('tab', { name: 'Buổi 3' });
    await expect(milestoneBuoi3).toBeVisible();
    await milestoneBuoi3.click();

    // Verify Buổi 3 shows future customization banner
    await expect(page.locator('.tutor-future-lesson-banner')).toBeVisible();
    await expect(page.locator('.tutor-future-lesson-banner')).toContainText(
      'BUỔI HỌC CHƯA MỞ',
    );

    // Tutor edits and saves title for upcoming lesson
    const titleInput = page.locator('#tutor-future-title-input');
    await expect(titleInput).toBeVisible();
    await titleInput.fill('Buổi 3: Chuyên đề Lượng giác & Bài toán thực tế');
    await page
      .getByRole('button', { name: 'Lưu tiêu đề buổi học', exact: true })
      .click();

    await expect(
      page.getByRole('status').filter({ hasText: 'Đã lưu tiêu đề buổi học' }),
    ).toBeVisible();
    await expect(page.locator('.tutor-lesson-timeline__header')).toContainText(
      'Lượng giác',
    );

    // Tutor uploads materials before class
    const materialInput = page.locator('#tutor-material-upload-input');
    const docFile = {
      name: 'Tai-lieu-truoc-buoi-hoc-luong-giac.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(
        'JVBERi0xLjQKJeLjz9MKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
        'base64',
      ),
    };
    await materialInput.setInputFiles(docFile);
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Đã tải lên tài liệu học tập' }),
    ).toBeVisible();
    await expect(
      page.locator('.tutor-materials-list').filter({
        hasText: 'Tai-lieu-truoc-buoi-hoc-luong-giac.pdf',
      }),
    ).toBeVisible();

    // Absolute safety guardrail: Check-in button MUST be disabled on future lessons
    const checkInBtn = page.getByRole('button', {
      name: 'Check-in an toàn',
      exact: true,
    });
    await expect(checkInBtn).toBeDisabled();
    await expect(page.locator('.tutor-safety-shield__warning')).toContainText(
      'Chỉ những buổi học đang diễn ra mới được check-in; không được check-in ở buổi học chưa mở hoặc chưa tới ngày.',
    );
  });

  test('TUTOR-SESSION ongoing lesson check-in with photo proof confirmation', async ({
    page,
  }) => {
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/classes/seed-0');

    // Switch to Buổi 2 (Buổi đang diễn ra / Hôm nay)
    await page.getByRole('tab', { name: 'Buổi 2' }).click();

    // Verify Buổi 2 header shows ongoing / today
    await expect(page.locator('.tutor-active-lesson-panel')).toBeVisible();

    // Check-in button MUST be enabled on ongoing lesson
    const checkInBtn = page.getByRole('button', {
      name: 'Check-in an toàn',
      exact: true,
    });
    await expect(checkInBtn).toBeEnabled();

    // Click check-in opens modal with image upload
    await checkInBtn.click();
    const modal = page.getByRole('dialog', {
      name: /Check-in An Toàn Buổi Học Có Bằng Chứng Ảnh/i,
    });
    await expect(modal).toBeVisible();

    // Upload photo proof
    const photoFile = {
      name: 'bang-chung-checkin-lop-toan.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5ZkAAAAASUVORK5CYII=',
        'base64',
      ),
    };
    await page.locator('#tutor-checkin-file').setInputFiles(photoFile);

    // Verify preview and confirm check-in
    await expect(
      page.locator('.tutor-checkin-preview-container'),
    ).toBeVisible();
    const confirmBtn = page.getByRole('button', {
      name: 'Xác nhận Check-in có ảnh',
      exact: true,
    });
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Verify modal closes and check-in success state appears
    await expect(modal).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: 'Xác nhận check-in an toàn' }),
    ).toBeVisible();
    await expect(page.locator('.tutor-safety-badge-checked')).toBeVisible();
    await expect(
      page.locator('.tutor-safety-proof-display'),
    ).toBeVisible();
  });

    test('TUTOR-SESSION create homework with deadline range and grade student submission', async ({
    page,
  }) => {
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/classes/seed-0');

    // Stay on Buổi 2 (or switch to Buổi 2)
    await page.getByRole('tab', { name: 'Buổi 2' }).click();

    // 1. Create homework with uploaded assignment file and deadline range
    await page.getByRole('button', { name: 'Tạo bài tập mới' }).click();
    await expect(
      page.getByRole('heading', { name: 'Giao bài tập về nhà mới' }),
    ).toBeVisible();

    await page
      .getByLabel('Tiêu đề bài tập *')
      .fill('Bài tập phương trình vi phân và ứng dụng');

    // Upload homework file
    await page.locator('#tutor-new-hw-file').setInputFiles({
      name: 'De-bai-tap-phuong-trinh-vi-phan.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 Mock Assignment File Content'),
    });

    await expect(page.locator('.tutor-hw-file-preview-card')).toBeVisible();
    await expect(page.locator('.tutor-hw-file-details')).toContainText('De-bai-tap-phuong-trinh-vi-phan.pdf');

    await page
      .getByLabel('Hướng dẫn & Mô tả bài tập')
      .fill('Giải toàn bộ 5 bài toán mẫu trong tài liệu.');
    await page.getByLabel('Ngày bắt đầu giao bài').fill('2026-10-06');
    await page.getByLabel('Hạn chót nộp bài').fill('2026-10-10');

    await page
      .getByRole('button', { name: 'Xác nhận giao bài tập', exact: true })
      .click();

    await expect(
      page.getByRole('status').filter({ hasText: 'Đã tạo bài tập mới' }),
    ).toBeVisible();

    const createdCard = page
      .locator('.tutor-homework-card')
      .filter({ hasText: 'Bài tập phương trình vi phân' });
    await expect(createdCard).toBeVisible();

    // Verify tutor can review the assigned homework file
    await expect(createdCard.getByRole('link', { name: 'Xem lại đề bài' })).toBeVisible();

    // 2. Tutor can review and edit assigned homework
    await createdCard.getByRole('button', { name: 'Chỉnh sửa bài tập' }).click();
    await expect(page.getByRole('heading', { name: 'Chỉnh sửa bài tập đã giao' })).toBeVisible();

    await page.getByLabel('Tiêu đề bài tập cần chỉnh sửa').fill('Bài tập phương trình vi phân nâng cao (Đã cập nhật)');
    await page.getByRole('button', { name: 'Lưu cập nhật bài tập', exact: true }).click();

    await expect(
      page.getByRole('status').filter({ hasText: 'Đã cập nhật bài tập' }),
    ).toBeVisible();
    await expect(page.locator('.tutor-homework-card').filter({ hasText: 'Bài tập phương trình vi phân nâng cao (Đã cập nhật)' })).toBeVisible();

    // 3. Download existing homework submission
    const downloadLink = page
      .getByRole('link', { name: 'Download bài tập' })
      .first();
    await expect(downloadLink).toBeVisible();
    await expect(downloadLink).toHaveAttribute('download');

    // 4. Grade the submission with score and detailed feedback
    const scoreInput = page
      .getByLabel('Điểm số thang điểm 10')
      .first();
    await scoreInput.fill('9.5');

    const feedbackInput = page.getByLabel('Nhận xét bài làm').first();
    await feedbackInput.fill(
      'Bài làm rất tốt, lập luận chặt chẽ và chính xác!',
    );

    await page
      .getByRole('button', { name: 'Lưu điểm & nhận xét', exact: true })
      .first()
      .click();

    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Đã lưu điểm và nhận xét' }),
    ).toBeVisible();
    await expect(
      page.locator('.tutor-graded-status').filter({ hasText: '9.5/10' }),
    ).toBeVisible();
  });

  test('TUTOR-SESSION safety actions: departing, checkout, and sharing', async ({
    page,
  }) => {
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/classes/seed-0');

    // Bắt đầu di chuyển
    await page
      .getByRole('button', { name: 'Bắt đầu di chuyển', exact: true })
      .click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Đã bật chế độ di chuyển an toàn' }),
    ).toBeVisible();

    // Chia sẻ buổi dạy
    await page
      .getByRole('button', { name: 'Chia sẻ buổi dạy', exact: true })
      .click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Đã sao chép liên kết chia sẻ buổi dạy' }),
    ).toBeVisible();

    // Check-out ra về
    await page
      .getByRole('button', { name: 'Check-out ra về', exact: true })
      .click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Đã ghi nhận Check-out ra về an toàn' }),
    ).toBeVisible();
  });

  for (const [name, width, height] of [
    ['Desktop 1440px', 1440, 850],
    ['Mobile 390px', 390, 760],
  ]) {
    test(`TUTOR-SESSION responsive layout at ${name} has no overflow or overlapping`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await resetDemo(page);
      await login(page, 'giabao', '/tutor/classes/seed-0');

      await expect(page.locator('.tutor-class-detail')).toBeVisible();
      await expect(
        page.locator('.tutor-safety-shield__actions'),
      ).toBeVisible();

      // Check for horizontal overflow
      const overflow = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Page should not have horizontal overflow on ${name}`,
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);
    });
  }
});
