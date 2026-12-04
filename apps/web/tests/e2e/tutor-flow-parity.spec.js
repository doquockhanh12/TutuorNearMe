import { test, expect } from '@playwright/test';
import { resetDemo, login } from './demoHelpers.js';

test.describe('Tutor Flow Parity (SSOT post-104 / post-107 / post-108 / no post-101)', () => {
  test('TUTOR-PARITY /tutor/classes shows post-104 (7/12), post-107 (0/8), post-108 (0/12) and NO post-101 in teaching', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetDemo(page, { referenceTime: new Date('2026-11-21T19:00:00+07:00') });
    await login(page, 'giabao', '/tutor/classes');

    const teachingSection = page.locator('[data-class-section="teaching"]');
    await expect(teachingSection).toBeVisible({ timeout: 20000 });
    await expect(teachingSection.locator('article')).toHaveCount(3);

    const post104Card = teachingSection
      .locator('article')
      .filter({ hasText: 'Tiếng Anh – IELTS 6.5+' });
    await expect(post104Card).toHaveCount(1);
    await expect(post104Card).toContainText('7/12 buổi');
    await expect(post104Card).toContainText('Đang diễn ra');

    const post107Card = teachingSection
      .locator('article')
      .filter({ hasText: 'Toán – Lớp 8 (Nâng cao)' });
    await expect(post107Card).toHaveCount(1);
    await expect(post107Card).toContainText('0/8 buổi');
    await expect(post107Card).toContainText('Sắp khai giảng');

    const post108Card = teachingSection
      .locator('article')
      .filter({ hasText: 'Toán – Lớp 9 (Luyện đề trọng tâm)' });
    await expect(post108Card).toHaveCount(1);
    await expect(post108Card).toContainText('0/12 buổi');
    await expect(post108Card).toContainText('Sắp khai giảng');

    // post-101 (open Toán – Lớp 8) must NOT appear in Đang giảng dạy
    await expect(
      teachingSection.getByRole('heading', { name: 'Toán – Lớp 8', exact: true }),
    ).toHaveCount(0);

    // Detail page of post-104 lists Buổi 1..12 with first 7 Hoàn tất
    await post104Card
      .getByRole('link', { name: 'Quản lý lớp & Nhật ký học tập', exact: true })
      .click();
    await expect(page).toHaveURL(/\/tutor\/classes\/[^/]+$/, { timeout: 20000 });
    await expect(page.locator('.tutor-class-detail')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.tutor-class-detail__metrics')).toContainText('7/12 buổi');

    const tabs = page.locator('.tutor-lesson-milestones [role="tab"]');
    await expect(tabs).toHaveCount(12);
    for (let i = 0; i < 12; i += 1) {
      const tab = tabs.nth(i);
      await expect(tab).toContainText(`Buổi ${i + 1}`);
      if (i < 7) {
        await expect(tab).toContainText('Hoàn tất');
      }
    }
    await expect(tabs.nth(7)).toContainText('Đang diễn ra');
    await expect(tabs.nth(8)).toContainText('Đã xác nhận');
    await expect(tabs.nth(9)).toContainText('Đã xác nhận');
    await expect(tabs.nth(10)).toContainText('Sắp diễn ra');
    await expect(tabs.nth(11)).toContainText('Sắp diễn ra');

    // Desktop 1440px: main container must clear the 224px left sidebar with zero overlap
    const containerBox = await page
      .locator('.tutor-stitch-container')
      .first()
      .boundingBox();
    expect(containerBox.x).toBeGreaterThanOrEqual(224);

    // Buổi 7 displays Learner's seeded 5-star review comment verbatim
    await tabs.nth(6).click();
    await expect(page.locator('.tutor-review-card--learner')).toContainText(
      'Thầy Gia Bảo hướng dẫn cấu trúc Speaking Part 2 rất dễ hiểu và sửa phát âm chi tiết.',
    );
  });

  test('TUTOR-PARITY /tutor/classes and post-104 detail have zero horizontal overflow at 390px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 850 });
    await resetDemo(page, { referenceTime: new Date('2026-11-21T19:00:00+07:00') });
    await login(page, 'giabao', '/tutor/classes');

    await expect(page.locator('[data-class-section="teaching"] article')).toHaveCount(3, {
      timeout: 20000,
    });
    const classesOverflow = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(classesOverflow.scrollWidth).toBeLessThanOrEqual(classesOverflow.clientWidth);

    await page.goto('/tutor/classes/post-104');
    await expect(page.locator('.tutor-lesson-milestones [role="tab"]')).toHaveCount(12, {
      timeout: 20000,
    });
    const detailOverflow = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(detailOverflow.scrollWidth).toBeLessThanOrEqual(detailOverflow.clientWidth);
  });
});
