import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { resetDemo, login, fixedTime } from './demoHelpers.js';
import { createDemoState } from '../../src/features/domain/demoDomain.js';

const artifacts = path.resolve('../../artifacts/tutor-stitch-2026-10-15/verified');
const owned = createDemoState(fixedTime).lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
const routes = [
  ['dashboard', '/tutor/dashboard'], ['profile', '/tutor/profile'],
  ['profile-preview', '/tutor/profile?view=preview'], ['search', '/tutor/find-students'],
  ['classes', '/tutor/classes'], ['class-detail', `/tutor/classes/${owned[0].id}`],
  ['timetable', '/tutor/timetable'], ['wallet', '/tutor/wallet'],
  ['requests', '/tutor/requests'], ['request-detail', '/tutor/requests/req-3'],
  ['income', '/tutor/income'],
];

for (const width of [1440, 1024, 390, 320]) {
  test(`STITCH Tutor route matrix, readable content and screenshots at ${width}px`, async ({ page }) => {
    test.setTimeout(180000);
    await mkdir(artifacts, { recursive: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
    await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
    for (const [name, route] of routes) {
      await page.goto(route);
      await expect(page.locator('.tutor-stitch')).toBeVisible();
      await expect(page.getByRole('heading').first()).toBeVisible();
      await page.evaluate(async () => { await document.fonts.load('400 14px "Plus Jakarta Sans"'); await document.fonts.ready; });
      const state = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
        text: document.querySelector('.tutor-stitch').textContent,
        font: document.fonts.check('400 14px "Plus Jakarta Sans"'),
        brokenImages: [...document.querySelectorAll('.tutor-stitch img')].filter(image => image.complete && !image.naturalWidth).map(image => image.src),
      }));
      expect(state.content, `${route} page overflow`).toBeLessThanOrEqual(state.viewport);
      expect(state.font, `${route} reference font loaded`).toBeTruthy();
      expect(state.text, `${route} Vietnamese replacement glyphs`).not.toContain('�');
      expect(state.brokenImages, `${route} broken images`).toEqual([]);
      await page.screenshot({ path: path.join(artifacts, `${name}-${width}.png`), fullPage: true });
      await page.screenshot({ path: path.join(artifacts, `${name}-${width}-viewport.png`) });
    }
    expect(errors).toEqual([]);
  });
}

test('STITCH profile preview exposes only own lesson history and keeps private content hidden', async ({ page }) => {
  const state = createDemoState(fixedTime);
  const own = state.lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  own[0].notes = 'PRIVATE_NOTE_CANARY'; own[0].learner = 'PRIVATE_LEARNER_CANARY';
  state.lessons.push({ ...own[0], id: 'other-tutor-private', tutorId: 'mai-anh', subject: 'OTHER_TUTOR_CANARY' });
  await resetDemo(page, { state }); await login(page, 'giabao', '/tutor/profile');
  await page.getByRole('link', { name: 'Xem trước & lịch sử', exact: true }).click();
  const history = page.locator('section[aria-labelledby="tutor-preview-history"]');
  await expect(history.locator('article')).toHaveCount(own.length);
  await expect(page.locator('main')).not.toContainText(/PRIVATE_NOTE_CANARY|PRIVATE_LEARNER_CANARY|OTHER_TUTOR_CANARY/);
  await page.getByRole('link', { name: 'Chỉnh sửa hồ sơ', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Hồ sơ gia sư', exact: true })).toBeVisible();
});

test('STITCH request search tolerates incomplete legacy records without a blank page', async ({ page }) => {
  const state = createDemoState(fixedTime);
  const existing = state.requests.find(request => request.tutorId === 'quoc-bao');
  state.requests.push({ ...existing, id: 'legacy-missing-person', subject: 'Hóa học thiếu thông tin', learner: undefined, area: null });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await resetDemo(page, { state }); await login(page, 'giabao', '/tutor/requests');
  await page.getByRole('textbox', { name: 'Tìm yêu cầu học', exact: true }).fill('khong-co-yeu-cau');
  await expect(page.getByText('Không có yêu cầu học nào khớp với bộ lọc.', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Tìm yêu cầu học', exact: true }).fill('Hóa học');
  await expect(page.getByRole('link', { name: 'Xem yêu cầu Hóa học thiếu thông tin của người học chưa cập nhật tên', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('STITCH Tutor fits 305px usable width with classic scrollbar and can log out from mobile menu', async ({ page }) => {
  await page.setViewportSize({ width: 305, height: 844 });
  await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
  for (const [,route] of routes) {
    await page.goto(route); await expect(page.locator('.tutor-stitch')).toBeVisible();
    const size = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
    expect(size.page, `${route} 305px usable width`).toBeLessThanOrEqual(size.width);
    await expect(page.locator('.tutor-chat-widget .floating-chat-fab')).toBeHidden();
  }
  await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  await page.getByRole('dialog', { name: 'Điều hướng gia sư' }).getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
  await page.goto('/tutor/dashboard'); await expect(page).toHaveURL(/\/login\?redirect=/);
});

test('STITCH Tutor messages search, unread empty state, mobile navigation and keyboard dialog', async ({ page }) => {
  test.skip(true, 'The inbox is deferred to the later MVP with AI Core V2.');
  await resetDemo(page); await login(page, 'giabao', '/messages');
  await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('không-có-hội-thoại');
  await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('');
  await page.getByRole('button', { name: 'Chưa đọc (0)', exact: true }).click();
  await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await page.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Không dùng để thương lượng');
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('.chat-thread-item').click();
  await page.getByLabel('Nội dung tin nhắn').fill('Kiểm thử hội thoại cục bộ');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(page.getByText('Kiểm thử hội thoại cục bộ', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Trở lại danh sách hội thoại' }).click();
  await expect(page.getByRole('heading', { name: 'Đoạn chat' })).toBeVisible();
  await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Điều hướng gia sư' })).toBeVisible();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('.tutor-sidebar')))).toBeTruthy();
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
});
