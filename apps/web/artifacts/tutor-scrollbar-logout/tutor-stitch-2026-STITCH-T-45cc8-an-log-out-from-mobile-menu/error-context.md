# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tutor-stitch-2026.spec.js >> STITCH Tutor fits 305px usable width with classic scrollbar and can log out from mobile menu
- Location: tests\e2e\tutor-stitch-2026.spec.js:76:1

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/login$/
Received string:  "http://127.0.0.1:5173/login?redirect=%2Ftutor%2Fmap"
Timeout: 5000ms

Call log:
  - Expect "toHaveURL" with timeout 5000ms
    13 × locator resolved to <html lang="vi">…</html>
       - unexpected value "http://127.0.0.1:5173/login?redirect=%2Ftutor%2Fmap"

```

```yaml
- banner:
  - link "TutorNearMe — trang chủ":
    - /url: /
    - text: TN
    - strong: TutorNearMe
    - text: Gia sư gần bạn
  - button "Mở menu"
- main:
  - text: TUTORNEARME · MỘT TÀI KHOẢN
  - heading "Chào mừng bạn trở lại TutorNearMe." [level=1]:
    - text: Chào mừng bạn trở lại
    - emphasis: TutorNearMe.
  - paragraph: Không cần chọn vai trò. Tài khoản demo sẽ đưa bạn tới đúng không gian phù hợp.
  - paragraph:
    - strong: Một cửa đăng nhập
    - text: Username, email hoặc số điện thoại đều dùng chung.
  - text: →
  - paragraph:
    - strong: Tự chuyển đúng không gian
    - text: Người học, gia sư và admin vào đúng khu vực.
  - text: Chưa có tài khoản?
  - link "Đăng ký tài khoản":
    - /url: /register?redirect=%2Ftutor%2Fmap
  - region "Đăng nhập tài khoản":
    - text: ĐĂNG NHẬP TUTORNEARME
    - heading "Đăng nhập tài khoản" [level=2]
    - paragraph: Dùng tài khoản đã đăng ký để tiếp tục.
    - text: Username / Email / Số điện thoại *
    - textbox "Username / Email / Số điện thoại *":
      - /placeholder: Nhập thông tin tài khoản
    - text: Mật khẩu *
    - textbox "Mật khẩu * Hiện mật khẩu":
      - /placeholder: Nhập mật khẩu
    - button "Hiện mật khẩu"
    - checkbox "Ghi nhớ đăng nhập trên thiết bị này" [checked]
    - text: Ghi nhớ đăng nhập trên thiết bị này
    - button "Quên mật khẩu?"
    - button "Đăng nhập"
    - paragraph:
      - text: Tài khoản bị khóa hoặc cần giải trình?
      - link "Gửi kháng cáo":
        - /url: /appeals
    - text: Hoặc tiếp tục với
    - button "Tiếp tục với Google"
    - button "Tiếp tục với Facebook"
    - button "Tiếp tục với số điện thoại"
    - paragraph:
      - text: Chưa có tài khoản?
      - link "Đăng ký người học":
        - /url: /register?redirect=%2Ftutor%2Fmap
      - text: ·
      - link "Đăng ký gia sư":
        - /url: /register?role=tutor?redirect=%2Ftutor%2Fmap
    - paragraph: "Demo: minhanh, giabao hoặc admin / demo1234"
- contentinfo:
  - link "TN TutorNearMe Gia sư gần bạn":
    - /url: /
    - text: TN
    - strong: TutorNearMe
    - text: Gia sư gần bạn
  - paragraph: Kết nối người học và gia sư theo môn học, khu vực, lịch rảnh và mục tiêu.
  - strong: Người học
  - link "Dành cho người học":
    - /url: /learner
  - link "Tìm gia sư":
    - /url: /learner/search
  - link "Yêu cầu học":
    - /url: /requests
  - strong: Gia sư
  - link "Trở thành gia sư":
    - /url: /tutor
  - link "Không gian gia sư":
    - /url: /tutor/dashboard
  - link "Cơ hội dạy":
    - /url: /tutor/requests
  - strong: Khám phá
  - link "Trang chủ":
    - /url: /
  - link "Admin demo":
    - /url: /admin/dashboard
  - text: © 2026 TutorNearMe · Giao diện tương tác với dữ liệu minh họa.
```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | import { mkdir } from 'node:fs/promises';
  3   | import path from 'node:path';
  4   | import { resetDemo, login, fixedTime } from './demoHelpers.js';
  5   | import { createDemoState } from '../../src/features/domain/demoDomain.js';
  6   | 
  7   | const artifacts = path.resolve('../../artifacts/tutor-stitch-2026-10-15/verified');
  8   | const owned = createDemoState(fixedTime).lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  9   | const routes = [
  10  |   ['dashboard', '/tutor/dashboard'], ['profile', '/tutor/profile'],
  11  |   ['profile-preview', '/tutor/profile?view=preview'], ['search', '/tutor/find-students'],
  12  |   ['classes', '/tutor/classes'], ['class-detail', `/tutor/classes/${owned[0].id}`],
  13  |   ['timetable', '/tutor/timetable'], ['wallet', '/tutor/wallet'],
  14  |   ['requests', '/tutor/requests'], ['request-detail', '/tutor/requests/req-3'],
  15  |   ['messages', '/messages'], ['income', '/tutor/income'], ['map', '/tutor/map'],
  16  | ];
  17  | 
  18  | for (const width of [1440, 1024, 390, 320]) {
  19  |   test(`STITCH Tutor route matrix, readable content and screenshots at ${width}px`, async ({ page }) => {
  20  |     test.setTimeout(180000);
  21  |     await mkdir(artifacts, { recursive: true });
  22  |     const errors = [];
  23  |     page.on('pageerror', error => errors.push(error.message));
  24  |     await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
  25  |     await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
  26  |     for (const [name, route] of routes) {
  27  |       await page.goto(route);
  28  |       await expect(page.locator('.tutor-stitch')).toBeVisible();
  29  |       await expect(page.getByRole('heading').first()).toBeVisible();
  30  |       await page.evaluate(async () => { await document.fonts.load('400 14px "Plus Jakarta Sans"'); await document.fonts.ready; });
  31  |       const state = await page.evaluate(() => ({
  32  |         viewport: document.documentElement.clientWidth,
  33  |         content: document.documentElement.scrollWidth,
  34  |         text: document.querySelector('.tutor-stitch').textContent,
  35  |         font: document.fonts.check('400 14px "Plus Jakarta Sans"'),
  36  |         brokenImages: [...document.querySelectorAll('.tutor-stitch img')].filter(image => image.complete && !image.naturalWidth).map(image => image.src),
  37  |       }));
  38  |       expect(state.content, `${route} page overflow`).toBeLessThanOrEqual(state.viewport);
  39  |       expect(state.font, `${route} reference font loaded`).toBeTruthy();
  40  |       expect(state.text, `${route} Vietnamese replacement glyphs`).not.toContain('�');
  41  |       expect(state.brokenImages, `${route} broken images`).toEqual([]);
  42  |       await page.screenshot({ path: path.join(artifacts, `${name}-${width}.png`), fullPage: true });
  43  |       await page.screenshot({ path: path.join(artifacts, `${name}-${width}-viewport.png`) });
  44  |     }
  45  |     expect(errors).toEqual([]);
  46  |   });
  47  | }
  48  | 
  49  | test('STITCH profile preview exposes only own lesson history and keeps private content hidden', async ({ page }) => {
  50  |   const state = createDemoState(fixedTime);
  51  |   const own = state.lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  52  |   own[0].notes = 'PRIVATE_NOTE_CANARY'; own[0].learner = 'PRIVATE_LEARNER_CANARY';
  53  |   state.lessons.push({ ...own[0], id: 'other-tutor-private', tutorId: 'mai-anh', subject: 'OTHER_TUTOR_CANARY' });
  54  |   await resetDemo(page, { state }); await login(page, 'giabao', '/tutor/profile');
  55  |   await page.getByRole('link', { name: 'Xem trước & lịch sử', exact: true }).click();
  56  |   const history = page.locator('section[aria-labelledby="tutor-preview-history"]');
  57  |   await expect(history.locator('article')).toHaveCount(own.length);
  58  |   await expect(page.locator('main')).not.toContainText(/PRIVATE_NOTE_CANARY|PRIVATE_LEARNER_CANARY|OTHER_TUTOR_CANARY/);
  59  |   await page.getByRole('link', { name: 'Chỉnh sửa hồ sơ', exact: true }).first().click();
  60  |   await expect(page.getByRole('heading', { name: 'Hồ sơ gia sư', exact: true })).toBeVisible();
  61  | });
  62  | 
  63  | test('STITCH request search tolerates incomplete legacy records without a blank page', async ({ page }) => {
  64  |   const state = createDemoState(fixedTime);
  65  |   const existing = state.requests.find(request => request.tutorId === 'quoc-bao');
  66  |   state.requests.push({ ...existing, id: 'legacy-missing-person', subject: 'Hóa học thiếu thông tin', learner: undefined, area: null });
  67  |   const errors = []; page.on('pageerror', error => errors.push(error.message));
  68  |   await resetDemo(page, { state }); await login(page, 'giabao', '/tutor/requests');
  69  |   await page.getByRole('textbox', { name: 'Tìm yêu cầu học', exact: true }).fill('khong-co-yeu-cau');
  70  |   await expect(page.getByText('Không có yêu cầu học nào khớp với bộ lọc.', { exact: true })).toBeVisible();
  71  |   await page.getByRole('textbox', { name: 'Tìm yêu cầu học', exact: true }).fill('Hóa học');
  72  |   await expect(page.getByRole('link', { name: 'Xem yêu cầu Hóa học thiếu thông tin của người học chưa cập nhật tên', exact: true })).toBeVisible();
  73  |   expect(errors).toEqual([]);
  74  | });
  75  | 
  76  | test('STITCH Tutor fits 305px usable width with classic scrollbar and can log out from mobile menu', async ({ page }) => {
  77  |   await page.setViewportSize({ width: 305, height: 844 });
  78  |   await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
  79  |   for (const [,route] of routes) {
  80  |     await page.goto(route); await expect(page.locator('.tutor-stitch')).toBeVisible();
  81  |     const size = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
  82  |     expect(size.page, `${route} 305px usable width`).toBeLessThanOrEqual(size.width);
  83  |   }
  84  |   await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  85  |   await page.getByRole('dialog', { name: 'Điều hướng gia sư' }).getByRole('button', { name: 'Đăng xuất', exact: true }).click();
> 86  |   await expect(page).toHaveURL(/\/login$/);
      |                      ^ Error: expect(page).toHaveURL(expected) failed
  87  |   await page.goto('/tutor/dashboard'); await expect(page).toHaveURL(/\/login\?redirect=/);
  88  | });
  89  | 
  90  | test('STITCH Tutor messages search, unread empty state, mobile navigation and keyboard dialog', async ({ page }) => {
  91  |   await resetDemo(page); await login(page, 'giabao', '/messages');
  92  |   await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('không-có-hội-thoại');
  93  |   await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  94  |   await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('');
  95  |   await page.getByRole('button', { name: 'Chưa đọc (0)', exact: true }).click();
  96  |   await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  97  |   await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  98  |   await page.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).click();
  99  |   await expect(page.getByRole('dialog')).toContainText('Không dùng để thương lượng');
  100 |   await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  101 |   await page.setViewportSize({ width: 320, height: 844 });
  102 |   await page.locator('.chat-thread-item').click();
  103 |   await page.getByLabel('Nội dung tin nhắn').fill('Kiểm thử hội thoại cục bộ');
  104 |   await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  105 |   await expect(page.getByText('Kiểm thử hội thoại cục bộ', { exact: true }).last()).toBeVisible();
  106 |   await page.getByRole('button', { name: 'Trở lại danh sách hội thoại' }).click();
  107 |   await expect(page.getByRole('heading', { name: 'Đoạn chat' })).toBeVisible();
  108 |   await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  109 |   await expect(page.getByRole('dialog', { name: 'Điều hướng gia sư' })).toBeVisible();
  110 |   await page.keyboard.press('Tab');
  111 |   expect(await page.evaluate(() => Boolean(document.activeElement.closest('.tutor-sidebar')))).toBeTruthy();
  112 |   await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  113 | });
  114 | 
```