# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tutor-stitch-2026.spec.js >> STITCH Tutor route matrix, readable content and screenshots at 320px
- Location: tests\e2e\tutor-stitch-2026.spec.js:19:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.tutor-stitch')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('.tutor-stitch') with timeout 5000ms
  - waiting for locator('.tutor-stitch')

```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { mkdir } from 'node:fs/promises';
  3  | import path from 'node:path';
  4  | import { resetDemo, login, fixedTime } from './demoHelpers.js';
  5  | import { createDemoState } from '../../src/features/domain/demoDomain.js';
  6  | 
  7  | const artifacts = path.resolve('../../artifacts/tutor-stitch-2026-10-15/verified');
  8  | const owned = createDemoState(fixedTime).lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  9  | const routes = [
  10 |   ['dashboard', '/tutor/dashboard'], ['profile', '/tutor/profile'],
  11 |   ['profile-preview', '/tutor/profile?view=preview'], ['search', '/tutor/find-students'],
  12 |   ['classes', '/tutor/classes'], ['class-detail', `/tutor/classes/${owned[0].id}`],
  13 |   ['timetable', '/tutor/timetable'], ['wallet', '/tutor/wallet'],
  14 |   ['requests', '/tutor/requests'], ['request-detail', '/tutor/requests/req-3'],
  15 |   ['messages', '/messages'], ['income', '/tutor/income'], ['map', '/tutor/map'],
  16 | ];
  17 | 
  18 | for (const width of [1440, 1024, 390, 320]) {
  19 |   test(`STITCH Tutor route matrix, readable content and screenshots at ${width}px`, async ({ page }) => {
  20 |     test.setTimeout(180000);
  21 |     await mkdir(artifacts, { recursive: true });
  22 |     const errors = [];
  23 |     page.on('pageerror', error => errors.push(error.message));
  24 |     await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
  25 |     await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
  26 |     for (const [name, route] of routes) {
  27 |       await page.goto(route);
> 28 |       await expect(page.locator('.tutor-stitch')).toBeVisible();
     |                                                   ^ Error: expect(locator).toBeVisible() failed
  29 |       await expect(page.getByRole('heading').first()).toBeVisible();
  30 |       await page.evaluate(async () => { await document.fonts.load('400 14px "Plus Jakarta Sans"'); await document.fonts.ready; });
  31 |       const state = await page.evaluate(() => ({
  32 |         viewport: document.documentElement.clientWidth,
  33 |         content: document.documentElement.scrollWidth,
  34 |         text: document.querySelector('.tutor-stitch').textContent,
  35 |         font: document.fonts.check('400 14px "Plus Jakarta Sans"'),
  36 |         brokenImages: [...document.querySelectorAll('.tutor-stitch img')].filter(image => image.complete && !image.naturalWidth).map(image => image.src),
  37 |       }));
  38 |       expect(state.content, `${route} page overflow`).toBeLessThanOrEqual(state.viewport);
  39 |       expect(state.font, `${route} reference font loaded`).toBeTruthy();
  40 |       expect(state.text, `${route} Vietnamese replacement glyphs`).not.toContain('�');
  41 |       expect(state.brokenImages, `${route} broken images`).toEqual([]);
  42 |       await page.screenshot({ path: path.join(artifacts, `${name}-${width}.png`), fullPage: true });
  43 |       await page.screenshot({ path: path.join(artifacts, `${name}-${width}-viewport.png`) });
  44 |     }
  45 |     expect(errors).toEqual([]);
  46 |   });
  47 | }
  48 | 
  49 | test('STITCH profile preview exposes only own lesson history and keeps private content hidden', async ({ page }) => {
  50 |   const state = createDemoState(fixedTime);
  51 |   const own = state.lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  52 |   own[0].notes = 'PRIVATE_NOTE_CANARY'; own[0].learner = 'PRIVATE_LEARNER_CANARY';
  53 |   state.lessons.push({ ...own[0], id: 'other-tutor-private', tutorId: 'mai-anh', subject: 'OTHER_TUTOR_CANARY' });
  54 |   await resetDemo(page, { state }); await login(page, 'giabao', '/tutor/profile');
  55 |   await page.getByRole('link', { name: 'Xem trước & lịch sử', exact: true }).click();
  56 |   const history = page.locator('section[aria-labelledby="tutor-preview-history"]');
  57 |   await expect(history.locator('article')).toHaveCount(own.length);
  58 |   await expect(page.locator('main')).not.toContainText(/PRIVATE_NOTE_CANARY|PRIVATE_LEARNER_CANARY|OTHER_TUTOR_CANARY/);
  59 |   await page.getByRole('link', { name: 'Chỉnh sửa hồ sơ', exact: true }).first().click();
  60 |   await expect(page.getByRole('heading', { name: 'Hồ sơ gia sư', exact: true })).toBeVisible();
  61 | });
  62 | 
  63 | test('STITCH Tutor messages search, unread empty state, mobile navigation and keyboard dialog', async ({ page }) => {
  64 |   await resetDemo(page); await login(page, 'giabao', '/messages');
  65 |   await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('không-có-hội-thoại');
  66 |   await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  67 |   await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('');
  68 |   await page.getByRole('button', { name: 'Chưa đọc (0)', exact: true }).click();
  69 |   await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  70 |   await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  71 |   await page.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).click();
  72 |   await expect(page.getByRole('dialog')).toContainText('Không dùng để thương lượng');
  73 |   await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  74 |   await page.setViewportSize({ width: 320, height: 844 });
  75 |   await page.locator('.chat-thread-item').click();
  76 |   await page.getByLabel('Nội dung tin nhắn').fill('Kiểm thử hội thoại cục bộ');
  77 |   await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  78 |   await expect(page.getByText('Kiểm thử hội thoại cục bộ', { exact: true }).last()).toBeVisible();
  79 |   await page.getByRole('button', { name: 'Trở lại danh sách hội thoại' }).click();
  80 |   await expect(page.getByRole('heading', { name: 'Đoạn chat' })).toBeVisible();
  81 |   await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  82 |   await expect(page.getByRole('dialog', { name: 'Điều hướng gia sư' })).toBeVisible();
  83 |   await page.keyboard.press('Tab');
  84 |   expect(await page.evaluate(() => Boolean(document.activeElement.closest('.tutor-sidebar')))).toBeTruthy();
  85 |   await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  86 | });
  87 | 
```