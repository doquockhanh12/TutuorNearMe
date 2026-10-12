# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: learner-stitch.spec.js >> Fixed-fee post confirmation persists an owned class and preserves form errors
- Location: tests\e2e\learner-stitch.spec.js:28:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: false
Received: undefined
```

# Page snapshot

```yaml
- generic [ref=e2]:
  - generic [ref=e3]:
    - link "Chuyển đến nội dung chính" [ref=e4] [cursor=pointer]:
      - /url: "#main-content"
    - banner [ref=e5]:
      - generic [ref=e6]:
        - link "TutorNearMe — trang chủ" [ref=e7] [cursor=pointer]:
          - /url: /
          - generic [aria-hidden] [ref=e8]: TN
          - generic [ref=e9]: TutorNearMe
        - navigation "Điều hướng người học" [ref=e10]:
          - link "Tìm gia sư" [ref=e11] [cursor=pointer]:
            - /url: /learner/search
          - link "Lớp học" [ref=e12] [cursor=pointer]:
            - /url: /learner/my-classes
          - link "Thời khóa biểu" [ref=e13] [cursor=pointer]:
            - /url: /learner/schedule
          - link "Ví của tôi" [ref=e14] [cursor=pointer]:
            - /url: /learner/wallet
          - link "Tin nhắn" [ref=e15] [cursor=pointer]:
            - /url: /messages
        - generic [ref=e16]:
          - button "Thông báo" [ref=e18] [cursor=pointer]:
            - generic [ref=e22]: "1"
          - link "Đăng tin tìm lớp" [ref=e23] [cursor=pointer]:
            - /url: /learner/post-class
          - link "Hồ sơ Nguyễn Minh Anh" [ref=e25] [cursor=pointer]:
            - /url: /learner/dashboard
            - img "Ảnh đại diện của Nguyễn Minh Anh" [ref=e26]:
              - generic [aria-hidden] [ref=e27]: MA
          - button "Mở menu" [ref=e28] [cursor=pointer]
    - main [ref=e30]:
      - link "Lớp học của tôi" [ref=e31] [cursor=pointer]:
        - /url: /learner/my-classes
      - generic [ref=e34]:
        - generic [ref=e35]:
          - img "Ảnh đại diện của Toán" [ref=e36]:
            - generic [aria-hidden] [ref=e37]: T
          - generic [ref=e38]:
            - generic [ref=e39]:
              - generic [ref=e40]: Chờ kiểm duyệt
              - generic [ref=e41]: "Mã lớp: post-1791154804343-r84b"
            - heading "Toán – Lớp 8" [level=1] [ref=e42]
            - paragraph [ref=e43]: Chưa chốt gia sư
            - generic [ref=e44]: Trực tuyến
        - link "Xem lịch học" [ref=e49] [cursor=pointer]:
          - /url: /learner/schedule
      - paragraph [ref=e52]: Lớp trong sandbox demo. Tiến độ lấy từ buổi học đã lưu; chưa xác minh danh tính thật, chưa kết nối video hay thanh toán.
      - generic [ref=e56]:
        - generic [ref=e57]:
          - generic [ref=e58]:
            - generic [ref=e59]:
              - heading "Tiến độ học tập khóa học" [level=2] [ref=e60]
              - generic [ref=e61]: 0 / 0 buổi
            - paragraph [ref=e62]: Chưa có buổi học liên kết. Lịch và tiến độ xuất hiện sau khi lớp được chốt.
            - generic [ref=e63]:
              - generic [ref=e64]:
                - strong [ref=e68]: 0 buổi
                - generic [ref=e69]: Đã hoàn tất
              - generic [ref=e70]:
                - strong [ref=e73]: 0 buổi
                - generic [ref=e74]: Sắp tới
              - generic [ref=e75]:
                - strong [ref=e79]: 0 buổi
                - generic [ref=e80]: Đã hủy
            - heading "Chi tiết các buổi học" [level=3] [ref=e81]
            - paragraph [ref=e82]: "Lịch mong muốn: Hai buổi mỗi tuần, tối thứ ba và thứ sáu."
          - generic [ref=e87]:
            - heading "Phòng học trực tuyến" [level=2] [ref=e88]
            - paragraph [ref=e89]: Gia sư chưa cung cấp đường dẫn cho buổi học tiếp theo.
          - generic [ref=e90]:
            - heading "Kho tài liệu học tập của lớp" [level=2] [ref=e91]
            - paragraph [ref=e92]: Tài liệu do gia sư lưu cho các buổi học liên kết với lớp này.
            - paragraph [ref=e93]: Chưa có tài liệu cho lớp này.
          - generic [ref=e94]:
            - heading "Bài tập & Ghi chú học tập" [level=2] [ref=e95]
            - paragraph [ref=e96]: Chưa có ghi chú hoặc bài tập cho lớp này.
            - link "Mở lịch để nộp bài hoặc quản lý buổi học" [ref=e97] [cursor=pointer]:
              - /url: /learner/schedule
        - complementary [ref=e100]:
          - generic [ref=e101]:
            - heading "Ứng viên gia sư" [level=2] [ref=e102]
            - paragraph [ref=e103]: 0 hồ sơ ứng tuyển trong demo.
            - link "Xem hồ sơ ứng tuyển" [ref=e104] [cursor=pointer]:
              - /url: /learner/my-classes
          - generic [ref=e107]:
            - heading "Thông tin lớp học" [level=2] [ref=e108]
            - generic [ref=e109]:
              - generic [ref=e110]:
                - term [ref=e111]: Môn học
                - definition [ref=e112]: Toán
              - generic [ref=e113]:
                - term [ref=e114]: Khối lớp
                - definition [ref=e115]: Lớp 8
              - generic [ref=e116]:
                - term [ref=e117]: Học phí cố định
                - definition [ref=e118]: 250.000 đ / buổi
              - generic [ref=e119]:
                - term [ref=e120]: Lịch mong muốn
                - definition [ref=e121]: Hai buổi mỗi tuần, tối thứ ba và thứ sáu.
            - heading "Mục tiêu học tập" [level=3] [ref=e122]
            - paragraph [ref=e123]: Củng cố kiến thức và ôn tập cuối kỳ.
          - generic [ref=e124]:
            - heading "Báo vắng & Xin dời lịch" [level=2] [ref=e125]
            - paragraph [ref=e126]: Quản lý từng buổi học trong thời khóa biểu. Các thay đổi chỉ được mô phỏng trên dữ liệu demo.
            - link "Quản lý lịch học" [ref=e127] [cursor=pointer]:
              - /url: /learner/schedule
    - contentinfo [ref=e130]:
      - generic [ref=e131]:
        - generic [ref=e132]:
          - link "TN TutorNearMe Gia sư gần bạn" [ref=e133] [cursor=pointer]:
            - /url: /
            - generic [ref=e134]: TN
            - generic [ref=e135]:
              - strong [ref=e136]: TutorNearMe
              - generic [ref=e137]: Gia sư gần bạn
          - paragraph [ref=e138]: Kết nối người học và gia sư theo môn học, khu vực, lịch rảnh và mục tiêu.
        - generic [ref=e139]:
          - strong [ref=e140]: Người học
          - link "Dành cho người học" [ref=e141] [cursor=pointer]:
            - /url: /learner
          - link "Tìm gia sư" [ref=e142] [cursor=pointer]:
            - /url: /learner/search
          - link "Yêu cầu học" [ref=e143] [cursor=pointer]:
            - /url: /requests
        - generic [ref=e144]:
          - strong [ref=e145]: Gia sư
          - link "Trở thành gia sư" [ref=e146] [cursor=pointer]:
            - /url: /tutor
          - link "Không gian gia sư" [ref=e147] [cursor=pointer]:
            - /url: /tutor/dashboard
          - link "Cơ hội dạy" [ref=e148] [cursor=pointer]:
            - /url: /tutor/requests
        - generic [ref=e149]:
          - strong [ref=e150]: Khám phá
          - link "Trang chủ" [ref=e151] [cursor=pointer]:
            - /url: /
          - link "Admin demo" [ref=e152] [cursor=pointer]:
            - /url: /admin/dashboard
      - generic [ref=e153]: © 2026 TutorNearMe · Giao diện tương tác với dữ liệu minh họa.
  - complementary "Widget nhắn tin nhanh" [ref=e154]:
    - button "Mở cửa sổ trò chuyện" [ref=e155] [cursor=pointer]:
      - generic [ref=e158]: "1"
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test';
  2  | import { createDemoState } from '../../src/features/domain/demoDomain.js';
  3  | import { login, resetDemo, fixedTime } from './demoHelpers.js';
  4  | 
  5  | test('Stitch search filters, empty state, keyboard dialog and blocked geography', async ({ page }) => {
  6  |   await resetDemo(page); await login(page, 'minhanh', '/learner/search');
  7  |   await expect(page.locator('.tutor-results-grid .tutor-card')).toHaveCount(6);
  8  |   await expect(page.getByLabel('Bán kính')).toBeDisabled();
  9  |   await expect(page.locator('.tutor-map')).toHaveCount(0);
  10 |   await expect(page.locator('main')).not.toContainText('Đã xác minh');
  11 |   await page.locator('#tutor-search').fill('Trần Gia Bảo');
  12 |   await expect(page.locator('.tutor-card')).toHaveCount(1);
  13 |   await page.locator('#tutor-search').fill('Thủ Đức');
  14 |   await expect(page.getByRole('heading', { name: 'Chưa tìm thấy gia sư phù hợp' })).toBeVisible();
  15 |   await page.getByRole('button', { name: 'Đặt lại bộ lọc' }).click();
  16 |   await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  17 |   const dialog = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
  18 |   await expect(dialog).toBeVisible();
  19 |   await dialog.getByLabel('Toán', { exact: true }).check();
  20 |   await dialog.getByLabel('Tiếng Anh', { exact: true }).check();
  21 |   await page.keyboard.press('Tab');
  22 |   expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  23 |   await page.keyboard.press('Escape');
  24 |   await expect(dialog).toHaveCount(0);
  25 |   expect(await page.locator('.tutor-card').count()).toBeGreaterThan(1);
  26 | });
  27 | 
  28 | test('Fixed-fee post confirmation persists an owned class and preserves form errors', async ({ page }) => {
  29 |   await resetDemo(page); await login(page, 'minhanh', '/learner/post-class');
  30 |   await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  31 |   await page.locator('#class-goal').fill('Củng cố kiến thức và ôn tập cuối kỳ.');
  32 |   await page.locator('#class-schedule').fill('Hai buổi mỗi tuần, tối thứ ba và thứ sáu.');
  33 |   await page.locator('#class-budget').fill('250000');
  34 |   await expect(page.getByText('Thương lượng', { exact: true })).toHaveCount(0);
  35 |   await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin' }).click();
  36 |   const dialog = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  37 |   await expect(dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' })).toBeDisabled();
  38 |   await dialog.getByRole('checkbox').check();
  39 |   await dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
  40 |   await expect(page).toHaveURL(/\/learner\/classes\/[^/]+$/);
  41 |   const id = new URL(page.url()).pathname.split('/').at(-1);
  42 |   const post = await page.evaluate(id => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).classPosts.find(post => post.id === id), id);
> 43 |   expect(post.learnerId).toBe('demo-learner'); expect(post.budgetMode).toBe('fixed'); expect(post.budgetAmount).toBe(250000); expect(post.allowNegotiation).toBe(false);
     |                                                                                                                                                             ^ Error: expect(received).toBe(expected) // Object.is equality
  44 |   await page.reload();
  45 |   await expect(page.locator('main')).toContainText('250.000');
  46 | });
  47 | 
  48 | test('Learner wallet deposits are explicit local demo actions', async ({ page }) => {
  49 |   await resetDemo(page); await login(page, 'minhanh', '/learner/wallet');
  50 |   const balance = () => page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).wallets['demo-learner'].availableBalance);
  51 |   const before = await balance();
  52 |   await page.getByRole('button', { name: 'Nạp tiền demo', exact: true }).click();
  53 |   await page.clock.fastForward(8000);
  54 |   expect(await balance()).toBe(before);
  55 |   await expect(page.getByRole('dialog')).not.toContainText('9704');
  56 |   await page.getByRole('button', { name: 'Xác nhận nạp tiền demo', exact: true }).click();
  57 |   expect(await balance()).toBe(before + 500000);
  58 | });
  59 | 
  60 | const state = createDemoState(fixedTime);
  61 | const ownedClass = state.classPosts.find(post => post.learnerId === 'demo-learner');
  62 | const routes = [
  63 |   ['search','/learner/search'], ['profile','/tutors/quoc-bao'], ['post','/learner/post-class'],
  64 |   ['classes','/learner/my-classes'], ['class-detail', `/learner/classes/${ownedClass.id}`],
  65 |   ['dashboard','/learner/dashboard'], ['schedule','/learner/schedule'], ['wallet','/learner/wallet'], ['messages','/messages'],
  66 | ];
  67 | for (const width of [1440,1024,390,320]) {
  68 |   test(`Stitch learner screens fit ${width}px with reference captures`, async ({ page }) => {
  69 |     await page.setViewportSize({ width, height: 900 }); await resetDemo(page); await login(page, 'minhanh', '/learner/search');
  70 |     const errors = []; page.on('pageerror', error => errors.push(error.message));
  71 |     for (const [name, route] of routes) {
  72 |       await page.goto(route); await expect(page.locator('main')).toBeVisible();
  73 |       await page.evaluate(() => document.fonts.ready);
  74 |       await expect(page.locator('.learner-stitch')).toHaveCount(1);
  75 |       expect(await page.locator('.learner-stitch').evaluate(node => getComputedStyle(node).fontFamily)).toContain('Plus Jakarta Sans');
  76 |       const dimensions = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
  77 |       expect(dimensions.content, `${route} overflows at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
  78 |       await page.screenshot({ path: `../../artifacts/learner-stitch/${name}-${width}.png`, fullPage: true });
  79 |       if (name === 'schedule') {
  80 |         const scroll = page.locator('.weekly-timeline-scroll');
  81 |         if (await scroll.count()) { await scroll.evaluate(node => { node.scrollTop = node.scrollHeight; node.scrollLeft = node.scrollWidth; }); await page.screenshot({ path: `../../artifacts/learner-stitch/schedule-evening-${width}.png`, fullPage: true }); }
  82 |       }
  83 |     }
  84 |     expect(errors).toEqual([]);
  85 |   });
  86 | }
  87 | 
  88 | test('Stitch does not style public, Auth or other role pages', async ({ page }) => {
  89 |   await resetDemo(page);
  90 |   for (const route of ['/','/learner','/tutor','/login','/register']) { await page.goto(route); await expect(page.locator('.learner-stitch')).toHaveCount(0); }
  91 |   await login(page, 'giabao', '/tutor/dashboard');
  92 |   for (const route of ['/tutor/dashboard','/tutor/profile','/tutor/wallet','/messages']) { await page.goto(route); await expect(page.locator('.learner-stitch')).toHaveCount(0); }
  93 | });
  94 | 
```