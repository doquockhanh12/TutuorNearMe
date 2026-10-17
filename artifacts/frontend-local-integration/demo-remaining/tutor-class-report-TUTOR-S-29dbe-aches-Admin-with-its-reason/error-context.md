# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tutor-class-report.spec.js >> TUTOR-SAFETY suspicious class report persists once and reaches Admin with its reason
- Location: tests\e2e\tutor-class-report.spec.js:5:1

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByRole('dialog', { name: 'Báo cáo tin lớp đáng ngờ' }).getByRole('alert')
Expected substring: "Vui lòng"
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toContainText" getByRole('dialog', { name: 'Báo cáo tin lớp đáng ngờ' }).getByRole('alert') with timeout 5000ms
  - waiting for getByRole('dialog', { name: 'Báo cáo tin lớp đáng ngờ' }).getByRole('alert')

```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
  3  | import { resetDemo, login, logout, fixedTime } from './demoHelpers.js';
  4  | 
  5  | test('TUTOR-SAFETY suspicious class report persists once and reaches Admin with its reason', async ({ page }) => {
  6  |   const state = createDemoState(fixedTime);
  7  |   const post = state.classPosts.find(item => item.status === 'open' && item.moderationStatus === 'approved');
  8  |   const reason = 'Tin đăng yêu cầu chuyển phí giữ chỗ ngoài ứng dụng. Đề nghị kiểm tra.';
  9  |   await resetDemo(page, { state });
  10 |   await login(page, 'giabao', '/tutor/find-students');
  11 |   const card = page.locator('.tutor-find__class').filter({ hasText: `Mã #${post.id}` });
  12 |   const trigger = card.getByRole('button', { name: 'Báo cáo tin đáng ngờ', exact: true });
  13 |   await trigger.click();
  14 |   const dialog = page.getByRole('dialog', { name: 'Báo cáo tin lớp đáng ngờ' });
  15 |   expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  16 |   await page.keyboard.press('Escape');
  17 |   await expect(dialog).toHaveCount(0);
  18 |   await expect(trigger).toBeFocused();
  19 |   await trigger.click();
  20 |   await dialog.getByRole('button', { name: 'Gửi báo cáo demo', exact: true }).click();
> 21 |   await expect(dialog.getByRole('alert')).toContainText('Vui lòng');
     |                                           ^ Error: expect(locator).toContainText(expected) failed
  22 |   await dialog.getByLabel('Lý do báo cáo *').fill(reason);
  23 |   await dialog.getByRole('button', { name: 'Gửi báo cáo demo', exact: true }).click();
  24 |   await expect(dialog).toHaveCount(0);
  25 |   await expect(page.getByRole('status').filter({ hasText: 'Đã gửi báo cáo' })).toContainText('CLASS-REPORT-');
  26 |   await expect(card.getByRole('button', { name: 'Đã gửi báo cáo', exact: true })).toBeDisabled();
  27 |   await page.reload();
  28 |   await expect(card.getByRole('button', { name: 'Đã gửi báo cáo', exact: true })).toBeDisabled();
  29 |   const after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  30 |   const reports = after.issues.filter(issue => issue.relatedClassPostId === post.id && issue.reporterId === 'demo-tutor');
  31 |   expect(reports).toHaveLength(1);
  32 |   expect(reports[0].description).toContain(reason);
  33 |   await logout(page);
  34 |   await login(page, 'admin', '/admin/issues');
  35 |   await page.getByRole('searchbox', { name: 'Tìm kiếm sự cố' }).fill(reports[0].id);
  36 |   await page.getByRole('button', { name: `Xử lý sự cố ${reports[0].id}` }).click();
  37 |   await expect(page.getByRole('dialog')).toContainText(reason);
  38 |   await expect(page.getByRole('dialog')).toContainText('Trần Gia Bảo');
  39 | });
  40 | 
  41 | for (const width of [1440, 1024, 390]) {
  42 |   test(`TUTOR-SAFETY report dialog is usable at ${width}px`, async ({ page }) => {
  43 |     const errors = [];
  44 |     page.on('pageerror', error => errors.push(String(error)));
  45 |     await page.setViewportSize({ width, height: 900 });
  46 |     await resetDemo(page);
  47 |     await login(page, 'giabao', '/tutor/find-students');
  48 |     await page.getByRole('button', { name: 'Báo cáo tin đáng ngờ', exact: true }).first().click();
  49 |     const dialog = page.getByRole('dialog', { name: 'Báo cáo tin lớp đáng ngờ' });
  50 |     const bounds = await dialog.boundingBox();
  51 |     expect(bounds.x).toBeGreaterThanOrEqual(0);
  52 |     expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  53 |     const title = await dialog.getByRole('heading', { level: 2 }).boundingBox();
  54 |     const close = await dialog.getByRole('button', { name: 'Đóng báo cáo' }).boundingBox();
  55 |     expect(title.x + title.width).toBeLessThanOrEqual(close.x);
  56 |     await expect(dialog.getByLabel('Lý do báo cáo *')).toBeVisible();
  57 |     await expect(dialog.getByRole('button', { name: 'Gửi báo cáo demo' })).toBeVisible();
  58 |     await page.screenshot({ path: `playwright-report/completion-tutor/report/${width}-report-dialog.png` });
  59 |     await page.keyboard.press('Escape');
  60 |     expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  61 |     expect(errors).toEqual([]);
  62 |   });
  63 | }
  64 | 
```