# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: responsive.spec.js >> UI-QA-001 mobile Tutor request text retains readable width beside status
- Location: tests\e2e\responsive.spec.js:4:1

# Error details

```
Error: status must not compress the subject/learner column to a few characters

expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 150
Received:    79.375
```

# Page snapshot

```yaml
- generic [ref=e2]:
  - generic [ref=e3]:
    - banner [ref=e4]:
      - generic [ref=e5]:
        - link "TutorNearMe" [ref=e7] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=e14]:
          - button "Thông báo" [ref=e16] [cursor=pointer]:
            - generic [ref=e20]: "1"
          - link [ref=e21] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=e23]:
              - generic [aria-hidden] [ref=e24]: GB
          - button "Mở menu" [ref=e25] [cursor=pointer]
    - main [ref=e27]:
      - navigation "Đường dẫn trang" [ref=e28]:
        - link "Bàn làm việc" [ref=e29] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=e35]: Hộp thư yêu cầu học
      - generic [ref=e37]:
        - heading "Hộp thư yêu cầu học" [level=1] [ref=e38]
        - paragraph [ref=e39]: Theo dõi các yêu cầu học, phân bổ buổi dạy và cập nhật nhật ký học tập
      - generic [ref=e40]:
        - generic [ref=e42]:
          - generic [ref=e43]:
            - button "Tất cả" [pressed] [ref=e44] [cursor=pointer]
            - button "Chờ phản hồi" [ref=e45] [cursor=pointer]
            - button "Đã nhận" [ref=e46] [cursor=pointer]
            - button "Đã từ chối" [ref=e47] [cursor=pointer]
          - textbox "Tìm yêu cầu học" [ref=e49]:
            - /placeholder: Tìm kiếm môn, học sinh...
        - generic [ref=e50]:
          - link "Xem yêu cầu Tiếng Anh của Nguyễn Minh Anh" [ref=e51] [cursor=pointer]:
            - /url: /tutor/requests/demo-02
            - article [ref=e52]:
              - generic [ref=e53]:
                - generic [ref=e58]:
                  - generic [ref=e59]:
                    - strong [ref=e60]: Tiếng Anh
                    - generic [ref=e61]: •
                    - generic [ref=e62]: Nguyễn Minh Anh
                  - paragraph [ref=e63]: Thứ 7 · 09:00 •
                - generic [ref=e64]: Đã nhận
          - link "Xem yêu cầu Toán lớp 8 của Phụ huynh bé An" [ref=e68] [cursor=pointer]:
            - /url: /tutor/requests/req-1
            - article [ref=e69]:
              - generic [ref=e70]:
                - generic [ref=e75]:
                  - generic [ref=e76]:
                    - strong [ref=e77]: Toán lớp 8
                    - generic [ref=e78]: •
                    - generic [ref=e79]: Phụ huynh bé An
                  - paragraph [ref=e80]: Tối thứ 3, 5 • 2 giờ trước
                - generic [ref=e81]: Chờ phản hồi
          - link "Xem yêu cầu Vật lý lớp 10 của Nguyễn Khánh Linh" [ref=e85] [cursor=pointer]:
            - /url: /tutor/requests/req-2
            - article [ref=e86]:
              - generic [ref=e87]:
                - generic [ref=e92]:
                  - generic [ref=e93]:
                    - strong [ref=e94]: Vật lý lớp 10
                    - generic [ref=e95]: •
                    - generic [ref=e96]: Nguyễn Khánh Linh
                  - paragraph [ref=e97]: Chiều cuối tuần • 5 giờ trước
                - generic [ref=e98]: Chờ phản hồi
          - link "Xem yêu cầu Toán lớp 9 của Phụ huynh bé Nam" [ref=e102] [cursor=pointer]:
            - /url: /tutor/requests/req-3
            - article [ref=e103]:
              - generic [ref=e104]:
                - generic [ref=e109]:
                  - generic [ref=e110]:
                    - strong [ref=e111]: Toán lớp 9
                    - generic [ref=e112]: •
                    - generic [ref=e113]: Phụ huynh bé Nam
                  - paragraph [ref=e114]: Tối thứ 2, 4 • Hôm qua
                - generic [ref=e115]: Chờ phản hồi
          - link "Xem yêu cầu Toán của Học sinh lớp 9" [ref=e119] [cursor=pointer]:
            - /url: /tutor/requests/ref-1
            - article [ref=e120]:
              - generic [ref=e121]:
                - generic [ref=e126]:
                  - generic [ref=e127]:
                    - strong [ref=e128]: Toán
                    - generic [ref=e129]: •
                    - generic [ref=e130]: Học sinh lớp 9
                  - paragraph [ref=e131]: Thứ 2, 4, 6 (19:00 - 21:00) • 2 giờ trước
                - generic [ref=e132]: Chờ phản hồi
          - link "Xem yêu cầu Tiếng Anh của Học sinh lớp 7" [ref=e136] [cursor=pointer]:
            - /url: /tutor/requests/ref-2
            - article [ref=e137]:
              - generic [ref=e138]:
                - generic [ref=e143]:
                  - generic [ref=e144]:
                    - strong [ref=e145]: Tiếng Anh
                    - generic [ref=e146]: •
                    - generic [ref=e147]: Học sinh lớp 7
                  - paragraph [ref=e148]: Thứ 3, 5 (18:00 - 20:00) • 4 giờ trước
                - generic [ref=e149]: Chờ phản hồi
          - link "Xem yêu cầu Vật lý của Học sinh lớp 11" [ref=e153] [cursor=pointer]:
            - /url: /tutor/requests/ref-3
            - article [ref=e154]:
              - generic [ref=e155]:
                - generic [ref=e160]:
                  - generic [ref=e161]:
                    - strong [ref=e162]: Vật lý
                    - generic [ref=e163]: •
                    - generic [ref=e164]: Học sinh lớp 11
                  - paragraph [ref=e165]: Thứ 7, Chủ nhật (14:00 - 16:00) • 6 giờ trước
                - generic [ref=e166]: Chờ phản hồi
    - contentinfo [ref=e170]:
      - generic [ref=e171]:
        - link "TutorNearMe" [ref=e172] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=e173]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=e174]:
        - link "Trợ giúp & an toàn" [ref=e175] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=e176] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=e177] [cursor=pointer]:
          - /url: /tutor/requests
        - link "Thu nhập" [ref=e178] [cursor=pointer]:
          - /url: /tutor/income
      - generic [ref=e179]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh"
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
  8  |   const request = page.getByRole('link', { name: 'Xem yêu cầu Tiếng Anh của Nguyễn Minh Anh', exact: true });
  9  |   const title = request.getByText('Tiếng Anh', { exact: true });
  10 |   await expect(title).toBeVisible();
  11 |   const bounds = await title.boundingBox();
> 12 |   expect(bounds.width, 'status must not compress the subject/learner column to a few characters').toBeGreaterThanOrEqual(150);
     |                                                                                                   ^ Error: status must not compress the subject/learner column to a few characters
  13 |   await expect(request.getByText('Đã nhận', { exact: true })).toBeVisible();
  14 |   await page.screenshot({ path: testInfo.outputPath('mobile-request-rows.png'), fullPage: true });
  15 | });
  16 | 
  17 | for (const width of [1440, 1024, 390]) {
  18 |   test(`UI-QA all connected screens at ${width}px without overflow or browser errors`, async ({ page }, testInfo) => {
  19 |     test.setTimeout(120_000);
  20 |     await resetDemo(page);
  21 |     await page.setViewportSize({ width, height: 900 });
  22 |     const errors = []; const resources = [];
  23 |     page.on('pageerror', (error) => errors.push(error.message));
  24 |     page.on('console', (message) => {
  25 |       if (message.type() !== 'error') return;
  26 |       if (/Failed to load resource/.test(message.text()) && /images\.unsplash\.com/.test(message.location().url)) resources.push(message.text());
  27 |       else errors.push(message.text());
  28 |     });
  29 |     const check = async (route, expected = route) => {
  30 |       await page.goto(route);
  31 |       await expect(page.locator('main')).toBeVisible();
  32 |       await expect(page).toHaveURL((url) => url.pathname === expected.split('?')[0]);
  33 |       await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `page overflow: ${route} at ${width}` }).toBeLessThanOrEqual(1);
  34 |       await page.screenshot({ path: testInfo.outputPath(route.replace(/[^a-z0-9]+/gi, '-') + '.png'), fullPage: true });
  35 |     };
  36 |     for (const route of ['/', '/learner', '/tutor', '/login', '/register']) await check(route);
  37 |     await check('/tutor/register', '/register');
  38 |     await expect(page).toHaveURL(/\/register\?role=tutor$/);
  39 |     await page.goto('/login');
  40 |     await page.getByRole('button', { name: 'Tiếp tục với số điện thoại' }).click();
  41 |     const phone = page.getByRole('dialog');
  42 |     await expect(phone).toBeVisible();
  43 |     const bounds = await phone.boundingBox();
  44 |     expect(bounds.x).toBeGreaterThanOrEqual(0);
  45 |     expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  46 |     await page.screenshot({ path: testInfo.outputPath('phone-modal.png') });
  47 |     await page.keyboard.press('Escape');
  48 |     await login(page, 'minhanh', '/learner/search');
  49 |     for (const route of ['/learner/search','/learner/dashboard','/tutors/quoc-bao','/requests','/requests/demo-02']) await check(route);
  50 |     await check('/requests/new?tutor=quoc-bao', '/tutors/quoc-bao');
  51 |     await logout(page);
  52 |     await login(page, 'giabao', '/tutor/dashboard');
  53 |     for (const route of ['/tutor/dashboard','/tutor/income','/tutor/profile','/tutor/timetable','/tutor/find-students','/tutor/requests','/tutor/requests/req-1']) await check(route);
  54 |     await check('/tutor/availability', '/tutor/timetable');
  55 |     await check('/tutor/lessons', '/tutor/timetable');
  56 |     await page.getByRole('button', { name: /Toán.*N.M.A/ }).click();
  57 |     const lesson = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
  58 |     await expect(lesson).toBeVisible();
  59 |     const lessonBounds = await lesson.boundingBox();
  60 |     expect(lessonBounds.x).toBeGreaterThanOrEqual(0);
  61 |     expect(lessonBounds.x + lessonBounds.width).toBeLessThanOrEqual(width);
  62 |     expect(lessonBounds.y + lessonBounds.height).toBeLessThanOrEqual(900);
  63 |     await page.screenshot({ path: testInfo.outputPath('lesson-modal.png') });
  64 |     await page.keyboard.press('Escape');
  65 |     await testInfo.attach('external-image-errors', { body: JSON.stringify(resources), contentType: 'application/json' });
  66 |     expect(errors, 'uncaught errors or React/DOM console errors').toEqual([]);
  67 |   });
  68 | }
  69 | 
```