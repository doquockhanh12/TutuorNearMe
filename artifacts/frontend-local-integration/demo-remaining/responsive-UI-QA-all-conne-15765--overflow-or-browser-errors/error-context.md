# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: responsive.spec.js >> UI-QA all connected screens at 1440px without overflow or browser errors
- Location: tests\e2e\responsive.spec.js:17:3

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected: predicate to succeed
Received: "http://127.0.0.1:5174/register?role=tutor"
Timeout:  5000ms

```

# Page snapshot

```yaml
- generic [ref=f5e3]:
  - banner [ref=f5e4]:
    - generic [ref=f5e5]:
      - link "TutorNearMe — trang chủ" [ref=f5e6] [cursor=pointer]:
        - /url: /
        - generic [ref=f5e7]: TN
        - generic [ref=f5e8]:
          - strong [ref=f5e9]: TutorNearMe
          - generic [ref=f5e10]: Gia sư gần bạn
      - navigation "Điều hướng chính" [ref=f5e11]:
        - link "Tìm gia sư" [ref=f5e12] [cursor=pointer]:
          - /url: /#finder
        - link "Nhu cầu học" [ref=f5e13] [cursor=pointer]:
          - /url: /#needs
        - link "Gia sư nổi bật" [ref=f5e14] [cursor=pointer]:
          - /url: /#tutors
        - link "Ưu đãi" [ref=f5e15] [cursor=pointer]:
          - /url: /#offers
        - link "Góc học tập" [ref=f5e16] [cursor=pointer]:
          - /url: /#stories
      - generic [ref=f5e17]:
        - link "Trở thành gia sư" [ref=f5e18] [cursor=pointer]:
          - /url: /register?role=tutor
        - link "Đăng nhập" [ref=f5e19] [cursor=pointer]:
          - /url: /login
        - link "Đăng ký" [ref=f5e20] [cursor=pointer]:
          - /url: /register
  - main [ref=f5e21]:
    - generic [ref=f5e22]:
      - generic [ref=f5e23]:
        - generic [ref=f5e24]: TUTORNEARME · BẮT ĐẦU
        - heading [level=1] [ref=f5e28]:
          - text: Chủ động xây hồ sơ và nhận lớp
          - emphasis [ref=f5e29]: phù hợp với bạn.
        - paragraph [ref=f5e30]: Khai báo thông tin chuyên môn, khu vực và lịch dạy. Bạn có thể cập nhật hồ sơ sau.
        - generic [ref=f5e31]:
          - paragraph [ref=f5e37]:
            - strong [ref=f5e38]: Thông tin do bạn kiểm soát
            - generic [ref=f5e39]: Các trường provider gửi về vẫn có thể chỉnh sửa.
          - generic [ref=f5e40]:
            - generic [ref=f5e41]: →
            - paragraph [ref=f5e42]:
              - strong [ref=f5e43]: Mật khẩu TutorNearMe vẫn cần thiết
              - generic [ref=f5e44]: Provider chỉ hỗ trợ xác minh và điền thông tin có sẵn.
        - generic [ref=f5e45]:
          - text: Đã có tài khoản?
          - link "Đăng nhập ngay" [ref=f5e46] [cursor=pointer]:
            - /url: /login
      - region [ref=f5e47]:
        - generic [ref=f5e48]:
          - text: ĐĂNG KÝ TÀI KHOẢN
          - heading "Tạo tài khoản gia sư" [level=2] [ref=f5e49]
          - paragraph [ref=f5e50]: Tạo tài khoản gia sư để bắt đầu nhận lớp và kết nối học viên.
        - generic [ref=f5e51]:
          - paragraph [ref=f5e52]: ĐĂNG KÝ NHANH
          - generic "Phương thức đăng ký nhanh" [ref=f5e53]:
            - button "Tiếp tục với Google" [ref=f5e54] [cursor=pointer]
            - button "Tiếp tục với Facebook" [ref=f5e59] [cursor=pointer]
            - button "Tiếp tục với số điện thoại" [ref=f5e65] [cursor=pointer]
        - generic [ref=f5e69]: Hoặc điền thủ công
        - generic [ref=f5e71]:
          - generic [ref=f5e72]:
            - generic [ref=f5e73]:
              - generic [ref=f5e74]: Họ và tên *
              - textbox "Họ và tên *" [ref=f5e76]:
                - /placeholder: Họ và tên của bạn
            - generic [ref=f5e77]:
              - generic [ref=f5e78]: Bạn là *
              - combobox "Bạn là *" [ref=f5e80] [cursor=pointer]:
                - option "Chọn"
                - option "Người học"
                - option "Phụ huynh"
                - option "Gia sư" [selected]
            - generic [ref=f5e81]: Thông tin chuyên môn, môn dạy, học phí và lịch rảnh bạn có thể hoàn thiện sau trong bảng điều khiển gia sư.
            - generic [ref=f5e85]:
              - generic [ref=f5e86]: Username *
              - textbox "Username *" [ref=f5e88]:
                - /placeholder: 4–30 ký tự
              - generic [ref=f5e89]: Không khoảng trắng; chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.
            - generic [ref=f5e90]:
              - generic [ref=f5e91]: Số điện thoại *
              - textbox "Số điện thoại *" [ref=f5e93]:
                - /placeholder: 09xx xxx xxx
            - generic [ref=f5e94]:
              - generic [ref=f5e95]: Email *
              - textbox "Email *" [ref=f5e97]:
                - /placeholder: Email của bạn
            - generic [ref=f5e98]:
              - generic [ref=f5e99]: Địa chỉ đang sinh sống *
              - textbox "Địa chỉ đang sinh sống *" [ref=f5e101]:
                - /placeholder: Nhập địa chỉ của bạn
            - generic [ref=f5e102]:
              - generic [ref=f5e103]: Mật khẩu *
              - generic [ref=f5e105]:
                - textbox "Mật khẩu *" [ref=f5e106]:
                  - /placeholder: Tối thiểu 8 ký tự
                - button "Hiện mật khẩu" [ref=f5e107] [cursor=pointer]
            - generic [ref=f5e111]:
              - generic [ref=f5e112]: Xác nhận mật khẩu *
              - generic [ref=f5e114]:
                - textbox "Xác nhận mật khẩu *" [ref=f5e115]:
                  - /placeholder: Nhập lại mật khẩu
                - button "Hiện mật khẩu" [ref=f5e116] [cursor=pointer]
          - button "Tạo tài khoản gia sư" [ref=f5e120] [cursor=pointer]
          - paragraph [ref=f5e121]:
            - text: Đã có tài khoản?
            - link "Đăng nhập" [ref=f5e122] [cursor=pointer]:
              - /url: /login
  - contentinfo [ref=f5e123]:
    - generic [ref=f5e124]:
      - generic [ref=f5e125]:
        - link "TN TutorNearMe Gia sư gần bạn" [ref=f5e126] [cursor=pointer]:
          - /url: /
          - generic [ref=f5e127]: TN
          - generic [ref=f5e128]:
            - strong [ref=f5e129]: TutorNearMe
            - generic [ref=f5e130]: Gia sư gần bạn
        - paragraph [ref=f5e131]: Kết nối người học và gia sư theo môn học, khu vực, lịch rảnh và mục tiêu.
      - generic [ref=f5e132]:
        - strong [ref=f5e133]: Người học
        - link "Dành cho người học" [ref=f5e134] [cursor=pointer]:
          - /url: /learner
        - link "Tìm gia sư" [ref=f5e135] [cursor=pointer]:
          - /url: /learner/search
        - link "Yêu cầu học" [ref=f5e136] [cursor=pointer]:
          - /url: /requests
      - generic [ref=f5e137]:
        - strong [ref=f5e138]: Gia sư
        - link "Trở thành gia sư" [ref=f5e139] [cursor=pointer]:
          - /url: /tutor
        - link "Không gian gia sư" [ref=f5e140] [cursor=pointer]:
          - /url: /tutor/dashboard
        - link "Cơ hội dạy" [ref=f5e141] [cursor=pointer]:
          - /url: /tutor/requests
      - generic [ref=f5e142]:
        - strong [ref=f5e143]: Khám phá
        - link "Trang chủ" [ref=f5e144] [cursor=pointer]:
          - /url: /
        - link "Admin demo" [ref=f5e145] [cursor=pointer]:
          - /url: /admin/dashboard
    - generic [ref=f5e146]: © 2026 TutorNearMe · Giao diện tương tác với dữ liệu minh họa.
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { login, logout, resetDemo } from './demoHelpers.js';
  3  | 
  4  | test('UI-QA-001 mobile Tutor request text retains readable width beside status', async ({ page }, testInfo) => {
  5  |   await resetDemo(page);
  6  |   await page.setViewportSize({ width: 390, height: 900 });
  7  |   await login(page, 'giabao', '/tutor/requests');
  8  |   const title = page.getByText('Tiếng Anh · Nguyễn Minh Anh', { exact: true });
  9  |   await expect(title).toBeVisible();
  10 |   const bounds = await title.boundingBox();
  11 |   expect(bounds.width, 'status must not compress the subject/learner column to a few characters').toBeGreaterThanOrEqual(150);
  12 |   await expect(page.locator('.flow-row').first().getByText('Đã nhận', { exact: true })).toBeVisible();
  13 |   await page.screenshot({ path: testInfo.outputPath('mobile-request-rows.png'), fullPage: true });
  14 | });
  15 | 
  16 | for (const width of [1440, 1024, 390]) {
  17 |   test(`UI-QA all connected screens at ${width}px without overflow or browser errors`, async ({ page }, testInfo) => {
  18 |     test.setTimeout(120_000);
  19 |     await resetDemo(page);
  20 |     await page.setViewportSize({ width, height: 900 });
  21 |     const errors = []; const resources = [];
  22 |     page.on('pageerror', (error) => errors.push(error.message));
  23 |     page.on('console', (message) => {
  24 |       if (message.type() !== 'error') return;
  25 |       if (/Failed to load resource/.test(message.text()) && /images\.unsplash\.com/.test(message.location().url)) resources.push(message.text());
  26 |       else errors.push(message.text());
  27 |     });
  28 |     const check = async (route, expected = route) => {
  29 |       await page.goto(route);
  30 |       await expect(page.locator('main')).toBeVisible();
> 31 |       await expect(page).toHaveURL((url) => url.pathname === expected.split('?')[0]);
     |                          ^ Error: expect(page).toHaveURL(expected) failed
  32 |       await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `page overflow: ${route} at ${width}` }).toBeLessThanOrEqual(1);
  33 |       await page.screenshot({ path: testInfo.outputPath(route.replace(/[^a-z0-9]+/gi, '-') + '.png'), fullPage: true });
  34 |     };
  35 |     for (const route of ['/', '/learner', '/tutor', '/login', '/register', '/tutor/register']) await check(route);
  36 |     await page.goto('/login');
  37 |     await page.getByRole('button', { name: 'Tiếp tục với số điện thoại' }).click();
  38 |     const phone = page.getByRole('dialog');
  39 |     await expect(phone).toBeVisible();
  40 |     const bounds = await phone.boundingBox();
  41 |     expect(bounds.x).toBeGreaterThanOrEqual(0);
  42 |     expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  43 |     await page.screenshot({ path: testInfo.outputPath('phone-modal.png') });
  44 |     await page.keyboard.press('Escape');
  45 |     await login(page, 'minhanh', '/learner/search');
  46 |     for (const route of ['/learner/search','/learner/dashboard','/tutors/quoc-bao','/requests','/requests/demo-02']) await check(route);
  47 |     await check('/requests/new?tutor=quoc-bao', '/tutors/quoc-bao');
  48 |     await logout(page);
  49 |     await login(page, 'giabao', '/tutor/dashboard');
  50 |     for (const route of ['/tutor/dashboard','/tutor/income','/tutor/profile','/tutor/timetable','/tutor/find-students','/tutor/requests','/tutor/requests/req-1']) await check(route);
  51 |     await check('/tutor/availability', '/tutor/timetable');
  52 |     await check('/tutor/lessons', '/tutor/timetable');
  53 |     await page.getByRole('button', { name: /Toán.*N.M.A/ }).click();
  54 |     const lesson = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
  55 |     await expect(lesson).toBeVisible();
  56 |     const lessonBounds = await lesson.boundingBox();
  57 |     expect(lessonBounds.x).toBeGreaterThanOrEqual(0);
  58 |     expect(lessonBounds.x + lessonBounds.width).toBeLessThanOrEqual(width);
  59 |     expect(lessonBounds.y + lessonBounds.height).toBeLessThanOrEqual(900);
  60 |     await page.screenshot({ path: testInfo.outputPath('lesson-modal.png') });
  61 |     await page.keyboard.press('Escape');
  62 |     await testInfo.attach('external-image-errors', { body: JSON.stringify(resources), contentType: 'application/json' });
  63 |     expect(errors, 'uncaught errors or React/DOM console errors').toEqual([]);
  64 |   });
  65 | }
  66 | 
```