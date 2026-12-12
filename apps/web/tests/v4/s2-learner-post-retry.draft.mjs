import assert from 'node:assert/strict';
import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const title = 'Luyện phương trình sau khi mất phản hồi';
const goal = 'Luyện cách trình bày lời giải bằng các tình huống tổng hợp.';
const disciplineId = 'cb330000-0000-4000-8000-000000000101';
const educationLevelId = 'cb330000-0000-4000-8000-000000000102';
const postPath = '/learner/post-class';

async function review(page) {
  await page.getByLabel('Tên lớp học', { exact: true }).fill(title);
  await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: 'Đại số tổng hợp' });
  await page.getByRole('combobox', { name: /Khối lớp học viên/ }).selectOption({ label: 'Bậc học tổng hợp' });
  await page.getByLabel(/Họ tên học viên thực tế/).fill('Học viên tổng hợp');
  await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
  await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  await page.getByLabel(/Học phí cố định/).fill('180000');
  await page.getByLabel(/Mục tiêu học tập cụ thể/).fill(goal);
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const confirmation = page.getByRole('dialog').filter({ hasText: title });
  await confirmation.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
  return confirmation.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' });
}

test('LRN-15 desktop preserves one operation after a lost acknowledgement, reload, and retry in another tab', { timeout: 45000 }, async () => {
  const browser = await browserFixture();
  const settled = Promise.withResolvers();
  const retry = Promise.withResolvers();
  try {
    const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
    await context.route('**/api/catalog/disciplines', route => route.fulfill({ json: [{
      id: disciplineId, name: 'Đại số tổng hợp', level_scheme: 'academic', isActive: true,
    }] }));
    await context.route('**/api/catalog/education-levels', route => route.fulfill({ json: [{
      id: educationLevelId, name: 'Bậc học tổng hợp', is_selectable: true,
    }] }));
    await context.route('**/api/catalog/skill-levels', route => route.fulfill({ json: [] }));

    const rows = new Map();
    const attempts = [];
    await context.route('**/api/classes', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const request = route.request().postDataJSON();
      attempts.push(request);
      if (!rows.has(request.operationId)) {
        rows.set(request.operationId, { id: 'cb330000-0000-4000-8000-' + String(rows.size + 1).padStart(12, '0') });
      }
      if (attempts.length === 1) {
        settled.resolve();
        await retry.promise;
        return route.abort('connectionreset');
      }
      await route.fulfill({ status: 201, json: rows.get(request.operationId) });
    });

    await page.goto(postPath);
    const submit = await review(page);
    await submit.click();
    await expect.poll(() => attempts.length).toBe(1);
    await settled.promise;
    const saving = page.getByRole('button', { name: 'Đang lưu...', exact: true });
    await expect(saving).toBeDisabled();
    await saving.focus();
    await page.keyboard.press('Enter');
    assert.equal(attempts.length, 1);
    retry.resolve();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === postPath);
    await expect(page.getByLabel('Tên lớp học', { exact: true })).toHaveValue(title);
    await expect(page.getByLabel(/Mục tiêu học tập cụ thể/)).toHaveValue(goal);
    await page.reload();

    const second = await context.newPage();
    await second.goto(postPath);
    await (await review(second)).click();
    await expect.poll(() => attempts.length).toBe(2);
    assert.equal(attempts[1].operationId, attempts[0].operationId, 'same submission after F5 must send the original operationId');
    assert.equal(rows.size, 1);
    await expect(second).toHaveURL(url => url.pathname === '/learner/classes/' + rows.get(attempts[0].operationId).id);
    assert.deepEqual(pageErrors, []);
  } finally {
    retry.resolve();
    await browser.close();
  }
});
