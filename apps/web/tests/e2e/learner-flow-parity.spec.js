import { test, expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { resetDemo, login, logout } from './demoHelpers.js';

const fixedNow = new Date('2026-11-23T09:00:00+07:00');

test.describe('Learner Flow Parity & Cross-Role Sync (DF-01..DF-06 + Gate 10)', () => {
  test('DF-01 & DF-05: /learner/my-classes KPIs, status badges, and distinct Toán classes match 100%', async ({ page }) => {
    await resetDemo(page, { referenceTime: fixedNow });
    await login(page, 'minhanh', '/learner/my-classes');

    // KPI #1: 3 matched/active (post-104, post-107, post-108), KPI #2: 2 open/pending (post-101, demo-01), KPI #4: 23 completed (7+8+8)
    const stats = page.locator('.learner-classes-stat-card');
    await expect(stats.nth(0)).toContainText('3');
    await expect(stats.nth(1)).toContainText('2');
    await expect(stats.nth(3)).toContainText('23');

    // Distinct class cards & status parity
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Toán – Lớp 8' }).first()).toContainText('Đang tìm gia sư');
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Toán – Lớp 8 (Nâng cao)' })).toContainText('Sắp khai giảng');
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Toán – Lớp 9 (Luyện đề trọng tâm)' })).toContainText('Sắp khai giảng');
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Tiếng Anh – IELTS 6.5+' })).toContainText('7 / 12 buổi');
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Ngữ văn – Lớp 9' })).toContainText('Hoàn tất');
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Vật lý – Lớp 10' })).toContainText('Hoàn tất');
    await expect(page.locator('.learner-owned-card').filter({ hasText: 'Vật lý – Lớp 10' })).toContainText('8 / 8 buổi');
  });

  test('DF-03 & DF-04: Learner confirms Buổi 8, rates 5★, reports Xin đổi lịch on Buổi 11, and Tutor sees all 3 live', async ({ page }) => {
    await resetDemo(page, { referenceTime: fixedNow });
    await login(page, 'minhanh', '/learner/classes/post-104');

    // Confirm Buổi 8 -> 8 / 12
    await page.getByRole('button', { name: 'Buổi 8' }).click();
    await page.getByRole('button', { name: /Xác nhận hoàn thành buổi học/i }).click();
    await expect(page.locator('.session-scrubber-badge')).toContainText('8 / 12 buổi hoàn tất');

    // Submit 5★ review on Buổi 8
    await page.getByRole('button', { name: /5 sao/i }).first().click();
    await page.locator('.session-detail-panel textarea').first().fill('Thầy Gia Bảo sửa Writing Task 2 rất chi tiết.');
    await page.getByRole('button', { name: /Gửi đánh giá buổi học/i }).click();
    await expect(page.locator('.session-detail-panel')).toContainText('Thầy Gia Bảo sửa Writing Task 2 rất chi tiết.');

    // Report Báo vắng on Buổi 11
    await page.getByRole('button', { name: 'Buổi 11' }).click();
    await page.locator('.session-absence-card').getByRole('button', { name: 'Báo vắng', exact: true }).click();
    await page.locator('.session-absence-card textarea').fill('Em trùng lịch thi học kỳ tối Thứ 7 nên báo vắng.');
    await page.locator('.session-absence-card').getByRole('button', { name: /Gửi báo vắng/i }).click();
    await expect(page.locator('.session-absence-card')).toContainText('Em trùng lịch thi học kỳ tối Thứ 7 nên báo vắng.');

    // Switch to Tutor (giabao) preserving shared localStorage
    await logout(page);
    await login(page, 'giabao', '/tutor/classes/post-104');

    // Tutor sees 8/12, Learner confirmation + review text on Buổi 8, and absence report on Buổi 11
    await expect(page.locator('main')).toContainText('8/12');
    await page.getByRole('tab', { name: 'Buổi 8', exact: true }).click();
    await expect(page.locator('main')).toContainText('Thầy Gia Bảo sửa Writing Task 2 rất chi tiết.');
    await page.getByRole('tab', { name: 'Buổi 11', exact: true }).click();
    await expect(page.locator('main')).toContainText('Em trùng lịch thi học kỳ tối Thứ 7 nên báo vắng.');
  });

  test('Gate 10: Real prior-version legacy localStorage snapshot migrates cleanly preserving runtime notes', async ({ page }) => {
    const base = createDemoState(fixedNow);
    const legacy = structuredClone(base);
    delete legacy.classFlowSeedVersion;
    legacy.classPosts = legacy.classPosts
      .filter((p) => !['post-107', 'post-108'].includes(p.id))
      .map((p) => (p.id === 'post-101' ? { ...p, requestId: 'demo-01' } : p.id === 'post-106' ? { ...p, status: 'matched', totalSessions: 8 } : p));
    legacy.lessons = [
      ...legacy.lessons.map((l) =>
        l.id === 'seed-0'
          ? { ...l, classPostId: 'post-101', requestId: 'demo-01', courseId: 'course-4w-toan-upcoming', notes: 'Ghi chú runtime được giữ lại' }
          : l
      ),
      {
        id: 'sched-post104-11',
        tutorId: 'quoc-bao',
        learnerId: 'demo-learner',
        classPostId: 'post-104',
        requestId: 'demo-02',
        courseId: 'course-4w-ielts-active',
        date: '2026-11-21',
        start: 540,
        end: 585,
        status: 'confirmed',
        subject: 'Tiếng Anh',
        notes: 'Đã khóa học phí vào két Escrow-001.',
      },
    ];

    await resetDemo(page, { state: legacy, referenceTime: fixedNow });
    await login(page, 'minhanh', '/learner/classes/post-101');
    await expect(page.locator('.session-milestone-node')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nhắn tin gia sư' })).toHaveCount(0);

    await page.goto('/learner/classes/post-104');
    await expect(page.locator('.session-milestone-node')).toHaveCount(12);
    await expect(page.locator('.session-scrubber-badge')).toContainText('7 / 12 buổi hoàn tất');

    const migrated = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), DOMAIN_STORAGE_KEY);
    expect(migrated.classFlowSeedVersion).toBe(6);
    expect(migrated.lessons.find((l) => l.id === 'seed-0')?.notes).toBe('Ghi chú runtime được giữ lại');
    expect(migrated.lessons.some((l) => l.id === 'sched-post104-11')).toBe(false);
  });
});
