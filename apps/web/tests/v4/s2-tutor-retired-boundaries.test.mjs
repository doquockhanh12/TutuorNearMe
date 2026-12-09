import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const origin = 'http://127.0.0.1:47550';
const tutorId = '10000000-0000-4000-8000-000000000002';
const tutorContext = '20000000-0000-4000-8000-000000000002';
const id = suffix => `f9210000-0000-4000-8000-00000000000${suffix}`;
const subject = 'Kỹ năng trình bày và thảo luận';
const skill = 'Thực hành có hướng dẫn';
const offering = '/api/tutors/me/offerings';
const availability = '/api/tutors/me/availability';
const unsupported = 'Chưa thể đăng tin. Vui lòng thử lại sau.';
const lessonRange = '/api/lessons';
const marketplace = '/api/classes';
const timetableName = 'Thời khóa biểu giảng dạy chính thức';
const catalog = {
  '/api/catalog/disciplines': [{ id: id(1), name: subject, slug: 'trinh-bay-va-thao-luan', level_scheme: 'skill' }],
  '/api/catalog/education-levels': [],
  '/api/catalog/skill-levels': [{ id: id(2), name: skill }],
  '/api/tutors/me/profile': { id: id(3), moderation_status: 'approved', tutor_subjects: [], tutor_levels: [], tutor_formats: [],
    tutorLegalName: 'Gia sư tổng hợp', occupation: { kind: 'other', occupationName: 'Soạn tài liệu', workplaceName: 'Lớp thực hành tổng hợp' } },
};

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function fixture(role) {
  const state = await scenario(browser, { role }, { width: 1440 });
  const trace = [];
  await state.context.route(url => url.origin === origin && url.pathname.startsWith('/api/'), route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const headers = request.headers();
    const scoped = headers['x-account-id'] === tutorId && headers['x-account-context'] === tutorContext;
    const call = { path, method, query: Object.fromEntries(url.searchParams), scoped };
    trace.push(call);
    if (path === availability) {
      call.status = 410;
      return route.fulfill({ status: 410, json: { code: 'GLOBAL_AVAILABILITY_REMOVED' } });
    }
    if (path === offering && method === 'POST') {
      call.status = 501;
      return route.fulfill({ status: 501, json: { code: 'FEATURE_NOT_IMPLEMENTED', message: unsupported } });
    }
    if (path === '/api/users/me/avatar') return route.fulfill({ json: { avatar: null } });
    if (Object.hasOwn(catalog, path) && method === 'GET') return route.fulfill({ json: catalog[path] });
    if ([lessonRange, marketplace].includes(path) && method === 'GET') {
      const limit = Number(url.searchParams.get('limit')) || 20;
      return route.fulfill({ json: { data: [], meta: { page: 1, limit, hasMore: false } } });
    }
    return route.fallback();
  });
  return { ...state, trace };
}

const retiredCalls = trace => trace.filter(({ path }) => path === availability);
const productWrites = trace => trace.filter(({ path, method }) => method !== 'GET' && !path.startsWith('/api/auth/'));

test('TUT-21 desktop old schedule alias keeps role and reads own official lessons; class search reads on submit', { timeout: 45_000 }, async () => {
  const tutor = await fixture('tutor');
  const guest = await fixture('guest');
  const learner = await fixture('learner');
  const oldRoute = '/tutor/availability';
  const schedule = '/tutor/timetable';
  try {
    await tutor.page.goto(oldRoute);
    await expect(tutor.page).toHaveURL(url => url.pathname === schedule);
    const board = tutor.page.getByRole('region', { name: timetableName });
    await expect(board).toBeVisible();
    await expect(board.getByRole('button', { name: /chỉnh sửa|thêm lịch|lưu lịch/i })).toHaveCount(0);
    const lessons = () => tutor.trace.filter(({ path }) => path === lessonRange);
    await expect.poll(() => lessons().length).toBeGreaterThan(0);
    for (const call of lessons()) expect(call).toMatchObject({ method: 'GET', scoped: true,
      query: { from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}/) } });
    const initialReads = lessons().length;
    await board.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await expect.poll(() => lessons().length).toBeGreaterThan(initialReads);
    expect(lessons().at(-1).query.from).not.toBe(lessons()[0].query.from);
    await tutor.page.reload();
    await expect(board).toBeVisible();
    await expect(tutor.page).toHaveURL(url => url.pathname === schedule);

    await guest.page.goto(oldRoute);
    await expect(guest.page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === oldRoute);
    await learner.page.goto(oldRoute);
    await expect(learner.page).toHaveURL(url => url.pathname === '/learner/search');
    for (const state of [guest, learner]) {
      await expect(state.page.getByRole('region', { name: timetableName })).toHaveCount(0);
      expect(state.trace.filter(({ path }) => path === lessonRange)).toEqual([]);
    }

    await tutor.page.goto('/tutor/find-students');
    const form = tutor.page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
    await expect(form.getByRole('combobox', { name: 'Môn học' }).getByRole('option', { name: subject })).toHaveCount(1);
    expect(tutor.trace.filter(({ path }) => path === marketplace)).toEqual([]);
    await form.getByRole('searchbox', { name: 'Tìm lớp học' }).fill('Hình học');
    await form.locator('button[type="submit"]').click();
    await expect.poll(() => tutor.trace.filter(({ path }) => path === marketplace)).toEqual([
      expect.objectContaining({ path: marketplace, method: 'GET', scoped: true, query: expect.objectContaining({ q: 'Hình học' }) }),
    ]);
    for (const state of [tutor, guest, learner]) {
      expect(retiredCalls(state.trace)).toEqual([]);
      expect(productWrites(state.trace)).toEqual([]);
      expect(state.pageErrors).toEqual([]);
      expect(state.consoleErrors).toEqual([]);
    }
    console.log('TUT-21 desktop alias/role/F5, own official lesson week, explicit marketplace read, retired 410 canary calls=0');
  } finally { await Promise.all([tutor.context.close(), guest.context.close(), learner.context.close()]); }
});

test('TUT-21 desktop trial remains explicitly unsupported; a 501 from the new post path never reports success', { timeout: 45_000 }, async () => {
  const { page, context, trace, pageErrors } = await fixture('tutor');
  try {
    await page.goto('/tutor/post-class');
    const form = page.locator('form.learner-post-form');
    const alert = form.getByRole('alert');
    await expect(alert).toHaveCount(0);
    await form.getByLabel('Tên lớp học', { exact: true }).fill('Lớp trình bày bài tập thực hành');
    await form.getByRole('combobox', { name: /Môn học gia sư giảng dạy/ }).selectOption({ label: subject });
    await form.getByRole('button', { name: skill, exact: true }).click();
    await form.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
    await form.getByLabel(/Học phí cố định/).fill('180000');
    await form.getByLabel(/Mục tiêu học tập cụ thể/).fill('Luyện trình bày, phản hồi và giải thích ý tưởng qua các ví dụ ngắn.');
    const trial = form.getByRole('checkbox', { name: 'Sẵn sàng dạy thử 45 phút cho học viên mới', exact: true });
    const review = form.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true });
    const preview = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });

    await trial.check();
    await review.click();
    await expect(alert).toHaveText('Học thử chưa được API hỗ trợ. Bỏ chọn trước khi đăng lớp.');
    await expect(preview).toHaveCount(0);
    expect(productWrites(trace)).toEqual([]);

    await trial.uncheck();
    await review.click();
    await expect(preview).toBeVisible();
    await expect(preview).toContainText(subject);
    await preview.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
    await preview.getByRole('button', { name: 'Xác nhận & Đăng tin ngay', exact: true }).click();
    await expect(alert).toHaveText(unsupported);
    await expect(preview).toHaveCount(0);
    await expect(page).toHaveURL(url => url.pathname === '/tutor/post-class');
    await expect(form.getByLabel('Tên lớp học', { exact: true })).toHaveValue('Lớp trình bày bài tập thực hành');
    expect(productWrites(trace)).toEqual([expect.objectContaining({ path: offering, method: 'POST', status: 501, scoped: true })]);
    expect(retiredCalls(trace)).toEqual([]);
    expect(pageErrors).toEqual([]);
    console.log('TUT-21 desktop trial local rejection with writes=0; ordinary Offering POST 501 retains draft, success redirects=0');
  } finally { await context.close(); }
});
