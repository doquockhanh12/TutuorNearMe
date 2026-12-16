import { test, expect } from '@playwright/test';
import { demoReferenceData } from '../../src/data/demoReferenceData.js';
import { resetDemo } from './demoHelpers.js';
import { login, logout } from './demoHelpers.js';

test('BUG-011 private saved tutors and requests are scoped by account ID', async ({ page }) => {
  // Synthetic ownership ID only; identity fields come from the approved fixture.
  // Setup is deterministic; no storage edits between user actions.
  await resetDemo(page, { user: { ...demoReferenceData.accounts[0], id: 'isolation-test-learner' },
    savedByAccount: { 'demo-learner': ['quoc-bao'] }, legacySaved: ['quoc-bao'] });
  await page.goto('/tutors/quoc-bao');
  await expect(page.getByRole('button', { name: 'Lưu hồ sơ', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.goto('/learner/dashboard');
  await expect(page.locator('#saved-tutors').getByRole('heading', { name: 'Gia sư đã lưu 0', exact: true })).toBeVisible();
  await page.goto('/requests');
  await expect(page.getByRole('heading', { name: 'Chưa có lớp hoặc yêu cầu trong nhóm này', exact: true })).toBeVisible();
  await page.goto('/requests/demo-02');
  await expect(page.getByRole('heading', { name: 'Không tìm thấy yêu cầu', exact: true })).toBeVisible();
});

test('BUG-011 newly registered tutor owns the Offering and sees no canonical tutor lessons', async ({ page }) => {
  const source = demoReferenceData.tutorProfiles[0];
  const offeringTitle = 'Luyện đại số lớp 8 sáng thứ Hai';
  const createdClasses = '/tutor/classes?tab=created';
  await resetDemo(page, { user: {
    ...demoReferenceData.accounts[1],
    id: 'registered-tutor-test',
    username: 'registered-tutor-test',
    email: 'registered-tutor-test@example.invalid',
    phone: '0900000001',
    tutorProfileId: 'registered-tutor-test',
    fullName: source.name,
    area: source.location,
    subjects: source.subjects,
    fee: source.price,
    university: source.university,
    duration: '90',
  } });
  await page.goto('/tutor/dashboard');
  await expect(page.locator('#tutor-profile-summary')).toContainText('Chưa có đánh giá');
  await page.goto('/tutor/profile');
  await page.getByLabel('THCS', { exact: true }).check();
  await page.getByRole('button', { name: 'Lưu hồ sơ demo' }).click();
  await page.goto('/tutor/timetable');
  await expect(page.locator('.weekly-timeline-block.lesson')).toHaveCount(0);
  await page.goto('/tutor/post-class');
  await page.getByLabel('Tên lớp học', { exact: true }).fill(offeringTitle);
  await page.getByRole('button', { name: 'Cấp 2', exact: true }).click();
  const grades = page.getByRole('group', { name: 'Các lớp thuộc Cấp 2' });
  for (const grade of ['Lớp 6', 'Lớp 7', 'Lớp 9']) {
    await grades.getByRole('button', { name: grade, exact: true }).click();
  }
  await expect(grades.getByRole('button', { name: 'Lớp 8', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel(/Học phí cố định/).fill('180000');
  await page.getByLabel(/Mục tiêu học tập cụ thể/).fill('Luyện phương trình và kỹ năng trình bày bài giải.');
  await page.getByRole('button', { name: 'Chỉnh sửa thời khóa biểu' }).click();
  const timetable = page.getByRole('dialog', { name: 'Thời khóa biểu giảng dạy' });
  await timetable.getByLabel('Thời lượng buổi học (phút):').fill('90');
  await timetable.getByRole('button', { name: 'Xóa buổi T2 lúc 18:00', exact: true }).click();
  await timetable.getByRole('button', { name: 'Xóa buổi T5 lúc 18:00', exact: true }).click();
  await timetable.getByRole('button', { name: 'Mở chi tiết 08:00' }).click();
  await timetable.getByRole('button', { name: 'Thêm lịch rảnh T2 08:00', exact: true }).click();
  await timetable.getByRole('button', { name: 'Xác nhận lịch dạy', exact: true }).click();
  await expect(page.locator('.learner-post-slot-badge')).toHaveCount(1);
  await expect(page.locator('.learner-post-slot-badge')).toContainText(/08:00\s*[–-]\s*09:30/);
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin' }).click();
  const review = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  const publish = review.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' });
  await expect(review).toContainText('180.000 đ / buổi');
  await expect(publish).toBeDisabled();
  await review.getByRole('checkbox').check();
  await publish.click();
  await expect(page).toHaveURL(url => url.pathname + url.search === createdClasses);
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: offeringTitle, exact: true }) });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(/08:00\s*[–-]\s*09:30/);
  await expect(card).toContainText('180.000');
  await page.reload();
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(/08:00\s*[–-]\s*09:30/);
  await expect(card).toContainText('180.000');

  await logout(page);
  await login(page, 'giabao', '/tutor/classes');
  await expect.poll(() => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('tutornearme.demo-auth.v1') || '{}');
    return saved.user?.id ?? null;
  })).toBe(demoReferenceData.accounts[1].id);
  await page.goto(createdClasses);
  await expect(page.getByRole('heading', { name: offeringTitle, exact: true })).toHaveCount(0);
  await logout(page);
  await login(page, 'minhanh', '/learner/search');
  const search = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
  await search.getByLabel('Tên môn học', { exact: true }).fill(offeringTitle);
  await search.getByRole('button', { name: 'Tìm gia sư', exact: true }).click();
  const discovered = page.getByRole('article').filter({ has: page.getByRole('heading', { name: offeringTitle, exact: true }) });
  await expect(discovered).toHaveCount(1);
  await expect(discovered).toContainText(/08:00\s*[–-]\s*09:30/);
  await expect(discovered).toContainText('180.000');
  await discovered.getByRole('link', { name: offeringTitle, exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/tutors/registered-tutor-test' && Boolean(url.searchParams.get('offering')));
  await expect(page.getByRole('heading', { name: source.name, exact: true })).toBeVisible();
  await expect(page.locator('.profile-identity')).toContainText('Chưa có đánh giá');
  await expect(page.locator('.profile-identity')).toContainText('180.000');
});
