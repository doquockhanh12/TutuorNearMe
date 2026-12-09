import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const ids = {
  tutor: '10000000-0000-4000-8000-000000000002', profile: 'f8500000-0000-4000-8000-000000000001',
  subject: 'f8500000-0000-4000-8000-000000000002', skill: 'f8500000-0000-4000-8000-000000000003',
  offering: 'f8500000-0000-4000-8000-000000000004',
};
const subjectName = 'Kỹ năng thuyết trình tiếng Việt và điều phối hoạt động nhóm trong lớp học trực tuyến liên môn';
const skillName = 'Nâng cao kỹ năng chuẩn bị nội dung, phản hồi và phối hợp trình bày với bạn học';
const title = 'Thuyết trình bằng tiếng Việt với ví dụ thực hành và phản hồi theo từng buổi';
const goal = 'Luyện trình bày các chủ đề quen thuộc, kiểm tra chất lượng nguồn tham khảo và nhận phản hồi chi tiết từ bạn học.';
const offering = '/api/tutors/me/offerings';
const catalogs = {
  '/api/catalog/disciplines': [{ id: ids.subject, name: subjectName, slug: 'ky-nang-thuyet-trinh', level_scheme: 'skill' }],
  '/api/catalog/education-levels': [],
  '/api/catalog/skill-levels': [{ id: ids.skill, name: skillName }],
  '/api/tutors/me/profile': { id: ids.profile, moderation_status: 'approved', tutor_subjects: [], tutor_levels: [], tutor_formats: [],
    tutorLegalName: 'Gia sư tổng hợp', occupation: { kind: 'other', occupationName: 'Soạn tài liệu học tập', workplaceName: 'Xưởng thực hành tổng hợp' } },
};

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

const boundary = async dialog => dialog.evaluate(el => {
  const grid = el.querySelector('.weekly-timeline-scroll');
  const end = el.querySelector('.weekly-timeline-end');
  const bounds = el.getBoundingClientRect();
  const last = end.getBoundingClientRect();
  return { visible: last.top >= bounds.top && last.bottom <= bounds.bottom && last.bottom <= innerHeight,
    withinWindow: bounds.top >= -1 && bounds.bottom <= innerHeight + 1 && bounds.left >= -1 && bounds.right <= innerWidth + 1,
    pageFits: document.documentElement.scrollWidth <= innerWidth + 1, outerOverflow: getComputedStyle(el).overflowY,
    innerOverflow: getComputedStyle(grid).overflowY, scroll: el.scrollTop, scrollMax: el.scrollHeight - el.clientHeight };
});

async function fillDialog(dialog) {
  const edit23 = dialog.getByRole('button', { name: 'Mở chi tiết 23:00', exact: true });
  await edit23.focus();
  await edit23.press('Enter');
  const late = dialog.getByRole('button', { name: 'Thêm lịch rảnh T2 23:15', exact: true });
  await expect(late).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Thêm lịch rảnh T2 23:20', exact: true })).toBeDisabled();
  await late.focus();
  await late.press('Enter');
  await expect(dialog.locator('.learner-schedule-modal-chips')).toContainText('T2 (23:15 – 24:00)');
}

for (const theme of ['light', 'dark']) {
  test(`TUT-07 Offering modal ${theme} desktop preserves drafts and reaches 24:00, validation and Save`, { timeout: 55000 }, async () => {
    const { context, page, pageErrors, consoleErrors } = await scenario(browser, { role: 'tutor' }, { width: 1440, theme });
    const writes = [];
    await context.route(url => url.origin === 'http://127.0.0.1:47550' && Object.hasOwn(catalogs, url.pathname), route =>
      route.fulfill({ json: catalogs[new URL(route.request().url()).pathname] }));
    await context.route(url => url.pathname === '/api/users/me/avatar', route => route.fulfill({ json: { userId: ids.tutor, avatar: null } }));
    await context.route(url => url.pathname === offering || url.pathname === `${offering}/${ids.offering}`, route => {
      const request = route.request();
      if (request.method() === 'GET') {
        if (new URL(request.url()).pathname === offering) return route.fallback();
        return route.fulfill({ json: { id: ids.offering, status: 'active', discipline_id: ids.subject, title, description: goal, session_minutes: 45,
          feePerSessionMinor: '180000', tutor_offering_formats: [{ format: 'online' }], tutor_offering_skill_levels: [{ skill_level_id: ids.skill }] } });
      }
      expect(request.method()).toBe('POST');
      expect(request.headers()['x-account-id']).toBe(ids.tutor);
      expect(request.headers()['x-account-context']).toBe('20000000-0000-4000-8000-000000000002');
      writes.push(request.postDataJSON());
      return route.fulfill({ status: 201, json: { id: ids.offering, status: 'active' } });
    });

    try {
      await page.goto('/tutor/post-class');
      await expect(page.getByRole('heading', { name: 'Đăng tin tìm lớp & Mở lớp dạy mới' })).toBeVisible();
      const form = page.locator('form.learner-post-form');
      await expect(form.getByRole('alert')).toHaveCount(0);
      const className = form.getByLabel('Tên lớp học', { exact: true });
      await className.fill(title);
      const subject = form.getByRole('combobox', { name: /Môn học gia sư giảng dạy/ });
      await subject.selectOption({ label: subjectName });
      await expect(subject).toHaveValue(subjectName);
      const skill = form.getByRole('button', { name: skillName, exact: true });
      await expect(skill).toBeVisible();
      if (await skill.getAttribute('aria-pressed') !== 'true') await skill.click();
      await form.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
      await form.getByLabel(/Học phí cố định/).fill('180000');
      await form.getByLabel(/Mục tiêu học tập cụ thể/).fill(goal);
      const open = form.getByRole('button', { name: 'Chỉnh sửa thời khóa biểu', exact: true });
      const dialog = page.getByRole('dialog', { name: 'Thời khóa biểu giảng dạy' });
      const close = dialog.getByRole('button', { name: 'Đóng popup thời khóa biểu' });
      const save = dialog.getByRole('button', { name: 'Xác nhận lịch dạy' });
      const chips = dialog.locator('.learner-schedule-modal-chips');
      const currentSlots = form.locator('.learner-post-slot-chips');
      const baseSlots = await currentSlots.innerText();

      await open.focus();
      await open.press('Enter');
      await expect(close).toBeFocused();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(await boundary(dialog)).toMatchObject({ withinWindow: true, pageFits: true, innerOverflow: 'hidden', outerOverflow: 'scroll' });
      expect((await boundary(dialog)).scrollMax).toBeGreaterThan(0);
      await page.keyboard.press('Shift+Tab');
      expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();

      const dayButtons = ['Thứ 3', 'Thứ 4', 'Thứ 6', 'Thứ 7', 'CN'];
      for (const day of dayButtons) await dialog.getByRole('button', { name: `Thêm lịch rảnh ${day}`, exact: true }).click();
      expect(await chips.getByRole('button', { name: /^Xóa buổi / }).count()).toBeGreaterThanOrEqual(6);
      await close.focus();
      const grid = await dialog.locator('.weekly-timeline-scroll').boundingBox();
      const modal = await dialog.boundingBox();
      await page.mouse.move(grid.x + grid.width / 2, Math.min(modal.y + modal.height - 24, grid.y + grid.height / 2));
      await page.mouse.wheel(0, 1800);
      await page.mouse.wheel(0, 1800);
      await expect.poll(async () => (await boundary(dialog)).visible).toBe(true);
      await fillDialog(dialog);
      expect(await currentSlots.innerText()).toBe(baseSlots);
      expect(writes).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
      await expect(className).toHaveValue(title);
      await expect(form.getByLabel(/Mục tiêu học tập cụ thể/)).toHaveValue(goal);
      await open.press('Enter');
      await expect(chips).not.toContainText('23:15');
      const removeSlots = chips.getByRole('button', { name: /^Xóa buổi / });
      while (await removeSlots.count()) await removeSlots.first().click();
      await save.focus();
      await save.press('Enter');
      await expect(dialog.getByRole('alert')).toHaveText('Chọn ít nhất một buổi học mỗi tuần.');
      await expect(dialog.getByRole('alert')).toBeInViewport();
      await expect(save).toBeFocused();
      expect(await currentSlots.innerText()).toBe(baseSlots);
      expect(writes).toEqual([]);

      await fillDialog(dialog);
      await save.focus();
      await expect(save).toBeInViewport();
      await save.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
      await expect(currentSlots).toContainText('T2 (23:15 – 24:00)');
      expect(writes).toEqual([]);
      const review = form.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin' });
      await review.click();
      const preview = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
      await expect(preview).toContainText(subjectName);
      await expect(preview).toContainText(skillName);
      await expect(preview).toContainText(title);
      await expect(preview).toContainText('T2 (23:15 – 24:00)');
      expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const publish = preview.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' });
      await expect(publish).toBeDisabled();
      await preview.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
      await expect(publish).toBeInViewport();
      await publish.focus();
      await publish.press('Enter');
      await expect(page).toHaveURL(url => url.pathname === '/tutor/classes');
      expect(writes).toEqual([{ title, description: goal, disciplineId: ids.subject, sessionMinutes: 45,
        formats: ['online'], educationLevelIds: [], skillLevelIds: [ids.skill], feePerSessionMinor: '180000', status: 'active',
        schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 1, startsAt: '23:15' }] }, operationId: expect.any(String) }]);
      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally { await context.close(); }
  });
}
