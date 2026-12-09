import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const route = '/learner/post-class';
const title = 'Trình tự giải đại số trong một tuần';
const registrant = 'Người đăng ký đã xác minh tổng hợp';
const student = 'Học viên tổng hợp khác người đăng ký';
const goal = 'Ôn phép biến đổi tương đương và giải thích từng bước.';
const revisedGoal = 'Luyện áp dụng phép biến đổi vào các bài hoàn chỉnh.';
const subject = 'Đại số và hình học tổng hợp';
const level = 'Cấp độ đại số tổng hợp';
const learnerId = '10000000-0000-4000-8000-000000000001';
const disciplineId = 'f8700000-0000-4000-8000-000000000001';
const levelId = 'f8700000-0000-4000-8000-000000000002';
const addressId = 'f8700000-0000-4000-8000-000000000003';
const postId = 'f8700000-0000-4000-8000-000000000004';
const address = 'Địa chỉ học tổng hợp';
const slots = [{ weekday: 1, startsAt: '18:00' }, { weekday: 5, startsAt: '19:00' }, { weekday: 7, startsAt: '23:00' }];
const schoolProfile = {
  fullName: student, ageCategory: 'adult', schoolAttendance: 'not_enrolled', educationLevelId: levelId,
  authorizedToEnroll: true, voluntaryParticipation: true,
};
const sources = {
  '/api/catalog/disciplines': [{ id: disciplineId, name: subject, slug: 's2-lrn14-algebra', level_scheme: 'academic', isActive: true }],
  '/api/catalog/education-levels': [{ id: levelId, name: level, code: 'S2_LRN14', is_selectable: true }],
  '/api/catalog/skill-levels': [],
  '/api/learners/me/profile': {
    id: learnerId, role: 'learner', account_type: 'learner', registrantName: registrant, studentProfile: schoolProfile,
    default_address_id: addressId, user_addresses: [{ id: addressId, address_line: address }],
  },
};

async function setup(browser, width = 1440) {
  const state = await scenario(browser, { role: 'learner' }, { width });
  state.page.setDefaultTimeout(10000);
  await state.context.route(url => Object.hasOwn(sources, url.pathname) && url.origin === 'http://127.0.0.1:47550', location => {
    expect(location.request().method()).toBe('GET');
    return location.fulfill({ json: sources[new URL(location.request().url()).pathname] });
  });
  await state.page.goto(route);
  await expect(state.page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).getByRole('option', { name: subject })).toHaveCount(1);
  await expect(state.page.getByText(registrant, { exact: true }).first()).toBeVisible();
  return state;
}

async function openTimeline(page) {
  await page.getByRole('button', { name: 'Chỉnh sửa buổi học', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Thời khóa biểu học tập', exact: true });
  const grid = dialog.getByRole('region', { name: /Thời khóa biểu theo thứ/ });
  await expect(grid.locator('.weekly-timeline-day-head strong')).toHaveText(['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']);
  return { dialog, grid };
}

async function addSlot(grid, hour, weekday) {
  const expanded = grid.getByRole('button', { name: 'Mở chi tiết ' + hour, exact: true });
  await expanded.click();
  await grid.getByRole('button', { name: `Thêm lịch rảnh ${weekday} ${hour}`, exact: true }).click();
}

function previewField(dialog, name) {
  return dialog.getByText(name, { exact: true }).locator('..').locator('dd');
}

async function review(page, format) {
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  await expect(previewField(dialog, 'Tên lớp')).toHaveText(title);
  await expect(previewField(dialog, 'Người đăng ký')).toHaveText(registrant);
  await expect(previewField(dialog, 'Học viên')).toHaveText(`${student} · ${level}`);
  await expect(previewField(dialog, 'Hình thức')).toHaveText(format);
  await expect(previewField(dialog, 'Học phí')).toHaveText('175.000 đ / buổi');
  await expect(previewField(dialog, 'Lịch mong muốn')).toHaveText('T2 (18:00 – 19:00) · T6 (19:00 – 20:00) · CN (23:00 – 24:00) (3 buổi/tuần · 60 phút/buổi)');
  return dialog;
}

test('LRN-14 desktop edits the weekly grid and preserves the full preview in both learning formats', { timeout: 90000 }, async () => {
  const browser = await browserFixture();
  try {
    const { context, page, pageErrors, consoleErrors } = await setup(browser);
    let received = null;
    await context.route('**/api/classes', async location => {
      if (location.request().method() !== 'POST') return location.fallback();
      received = location.request().postDataJSON();
      return location.fulfill({ status: 201, json: { id: postId } });
    });
    await page.getByLabel('Tên lớp học', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: subject });
    await page.getByRole('combobox', { name: /Khối lớp học viên/ }).selectOption({ label: level });
    await page.getByRole('button', { name: 'Điền từ hồ sơ học viên' }).click();
    await expect(page.getByLabel(/Họ tên học viên thực tế/)).toHaveValue(student);
    await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
    await page.getByRole('button', { name: 'Trực tuyến (Online)', exact: false }).click();
    await page.getByLabel(/Học phí cố định/).fill('175000');
    await page.getByLabel(/Mục tiêu học tập cụ thể/).fill(goal);

    const { dialog, grid } = await openTimeline(page);
    const axis = grid.locator('.weekly-timeline-axis');
    await expect(axis.getByText('05:00', { exact: true })).toBeVisible();
    await expect(grid.getByRole('button', { name: /05:00/ })).toHaveCount(0);
    const leadIn = await grid.locator('.weekly-timeline-column .is-lead-in').first().boundingBox();
    expect(leadIn).not.toBeNull();
    await page.mouse.click(leadIn.x + leadIn.width / 2, leadIn.y + leadIn.height / 2);
    await expect(dialog.getByText('Đã chọn (2 buổi):', { exact: true })).toBeVisible();

    const geometry = await dialog.evaluate(element => {
      const timeline = element.querySelector('.weekly-timeline-scroll');
      return { outerY: getComputedStyle(element).overflowY, innerX: getComputedStyle(timeline).overflowX, innerY: getComputedStyle(timeline).overflowY,
        outerRange: element.scrollHeight - element.clientHeight, innerRange: timeline.scrollHeight - timeline.clientHeight };
    });
    expect(geometry).toMatchObject({ outerY: 'scroll', innerX: 'auto', innerY: 'hidden', innerRange: 0 });
    expect(geometry.outerRange).toBeGreaterThan(0);
    const gridBox = await grid.boundingBox();
    await page.mouse.move(gridBox.x + 180, Math.min(gridBox.y + 70, 830));
    await page.mouse.wheel(0, 3400);
    await expect.poll(() => dialog.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(2);
    expect(await axis.getByText('24:00', { exact: true }).evaluate(el => {
      const value = el.getBoundingClientRect(), modal = el.closest('[role="dialog"]').getBoundingClientRect();
      return value.top >= modal.top && value.bottom <= modal.bottom;
    })).toBe(true);
    expect(await grid.evaluate(el => el.scrollTop)).toBe(0);

    await dialog.getByLabel('Thời lượng buổi học (phút):').fill('60');
    await addSlot(grid, '23:00', 'CN');
    await expect(dialog.getByText('Đã chọn (3 buổi):', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Xóa buổi T5 lúc 18:00', exact: true }).click();
    await addSlot(grid, '19:00', 'T6');
    await expect(dialog.getByText('Đã chọn (3 buổi):', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Xóa buổi T5 lúc 18:00', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Xác nhận lịch học', exact: true }).click();
    await expect(page.getByText('3 buổi / tuần · 60 phút / buổi', { exact: true })).toBeVisible();

    const online = await review(page, 'Trực tuyến');
    const onlineGoal = await online.getByText(goal, { exact: true }).isVisible();
    expect(received).toBeNull();
    await online.getByRole('button', { name: 'Kiểm tra lại (Chỉnh sửa)', exact: true }).click();
    await expect(page.getByLabel(/Mục tiêu học tập cụ thể/)).toHaveValue(goal);
    await expect(page.getByLabel(/Họ tên học viên thực tế/)).toHaveValue(student);
    await page.getByLabel(/Mục tiêu học tập cụ thể/).fill(revisedGoal);
    await page.getByRole('button', { name: 'Tại nhà (Trực tiếp)', exact: false }).click();
    await expect(page.getByText(address, { exact: true })).toBeVisible();
    const offline = await review(page, 'Tại nhà (Trực tiếp)');
    const inPersonGoal = await offline.getByText(revisedGoal, { exact: true }).isVisible();
    await offline.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
    await offline.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
    await expect.poll(() => received).toMatchObject({ title, disciplineId, educationLevelIds: [levelId], format: 'in_person', addressId,
      feePerSessionMinor: '175000', sessionMinutes: 60, learningGoal: revisedGoal, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots },
      studentDeclaration: schoolProfile,
    });
    await expect(page).toHaveURL(url => url.pathname === `/learner/classes/${postId}`);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    console.log('LRN-14 desktop 1440×900 verified fixed axis, 7 days, inert 05:00, both formats, student/registrant, 3 slots, 175000 VND, 60 minutes, and exact API POST.');
    assert.deepEqual({ onlineGoal, inPersonGoal }, { onlineGoal: true, inPersonGoal: true },
      'The confirmation must display the current learning goal in both formats.');
  } finally { await browser.close(); }
});

test('LRN-14 desktop keeps the hour axis pinned while the weekly grid scrolls horizontally', { timeout: 35000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page } = await setup(browser, 1000);
    const { dialog, grid } = await openTimeline(page);
    const axis = grid.locator('.weekly-timeline-axis');
    const corner = grid.locator('.weekly-timeline-corner');
    const firstDay = grid.locator('.weekly-timeline-day-head').first();
    const before = { axis: (await axis.boundingBox()).x, corner: (await corner.boundingBox()).x, firstDay: (await firstDay.boundingBox()).x,
      outer: await dialog.evaluate(el => el.scrollLeft) };
    const viewport = await grid.boundingBox();
    expect(await grid.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    await page.mouse.move(viewport.x + 220, Math.min(viewport.y + 75, 830));
    await page.mouse.wheel(550, 0);
    await expect.poll(() => grid.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    expect((await axis.boundingBox()).x).toBeCloseTo(before.axis, 0);
    expect((await corner.boundingBox()).x).toBeCloseTo(before.corner, 0);
    expect((await firstDay.boundingBox()).x).toBeLessThan(before.firstDay);
    expect(await dialog.evaluate(el => el.scrollLeft)).toBe(before.outer);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1000);
    console.log('LRN-14 desktop 1000×900 verified horizontal wheel moves only the timetable while the hour axis stays pinned.');
  } finally { await browser.close(); }
});
