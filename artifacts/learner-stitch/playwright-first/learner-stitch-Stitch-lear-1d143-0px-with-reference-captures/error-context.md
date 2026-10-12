# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: learner-stitch.spec.js >> Stitch learner screens fit 320px with reference captures
- Location: tests\e2e\learner-stitch.spec.js:68:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator:  locator('main')
Expected: visible
Received: hidden
Timeout:  5000ms

Call log:
  - Expect "toBeVisible" locator('main') with timeout 5000ms
  - waiting for locator('main')
    13 × locator resolved to <main id="main-content" class="chat-conversation-area ">…</main>
       - unexpected value "hidden"

```

```yaml
- link "Chuyển đến nội dung chính":
  - /url: "#main-content"
- banner:
  - link "TutorNearMe — trang chủ":
    - /url: /
    - text: TutorNearMe
  - button "Thông báo": "1"
  - link "Hồ sơ Nguyễn Minh Anh":
    - /url: /learner/dashboard
    - img "Ảnh đại diện của Nguyễn Minh Anh"
  - button "Mở menu"
- complementary:
  - heading "Tin nhắn" [level=2]
  - textbox "Tìm kiếm cuộc trò chuyện":
    - /placeholder: Tìm đoạn chat...
  - list:
    - listitem:
      - 'button "Ảnh đại diện của Trần Gia Bảo Trần Gia Bảo 15:10 Gia sư vừa gửi đề xuất học phí: 220.000 đ/buổi (2 buổi/tuần) 1"':
        - img "Ảnh đại diện của Trần Gia Bảo"
        - text: Trần Gia Bảo 15:10
        - paragraph: "Gia sư vừa gửi đề xuất học phí: 220.000 đ/buổi (2 buổi/tuần)"
        - text: "1"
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
  43 |   expect(post.learnerId).toBe('demo-learner'); expect(post.budgetMode).toBe('fixed'); expect(post.budgetAmount).toBe(250000); expect(post.allowNegotiation).toBe(false);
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
> 72 |       await page.goto(route); await expect(page.locator('main')).toBeVisible();
     |                                                                  ^ Error: expect(locator).toBeVisible() failed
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