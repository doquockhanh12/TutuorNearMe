import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const route = '/learner/post-class';
const heading = 'Đăng tin tìm gia sư & Tạo lớp học mới';
const learnerId = '10000000-0000-4000-8000-000000000001';
const learnerContext = '20000000-0000-4000-8000-000000000001';
const tutorId = '10000000-0000-4000-8000-000000000002';
const levelId = 'f8600000-0000-4000-8000-000000000002';
const subject = 'Đại số và hình học tổng hợp';
const level = 'Cấp độ đại số tổng hợp';
const studentName = 'Học viên tổng hợp của biểu mẫu';
const profile = '/api/learners/me/profile';
const sources = {
  '/api/catalog/disciplines': [{ id: 'f8600000-0000-4000-8000-000000000001', name: subject, slug: 'dai-so-tong-hop', level_scheme: 'academic' }],
  '/api/catalog/education-levels': [{ id: levelId, name: level, code: 'S2_LEARNER_POST_ENTRY', is_selectable: true }],
  '/api/catalog/skill-levels': [],
  [profile]: { id: learnerId, role: 'learner', account_type: 'learner', studentProfile: {
    fullName: studentName, ageCategory: 'adult', schoolAttendance: 'not_enrolled', educationLevelId: levelId,
    authorizedToEnroll: true, voluntaryParticipation: true,
  } },
};
let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function fixture(role) {
  const state = await scenario(browser, { role }, { width: 1440 });
  const reads = [];
  const mutations = [];
  await state.context.route(url => url.origin === 'http://127.0.0.1:47550' && Object.hasOwn(sources, url.pathname), incoming => {
    const request = incoming.request();
    const path = new URL(request.url()).pathname;
    const headers = request.headers();
    expect(request.method()).toBe('GET');
    reads.push({ path, context: headers['x-account-context'], account: headers['x-account-id'] });
    return incoming.fulfill({ json: sources[path] });
  });
  if (role === 'tutor') {
    await state.context.route('**/api/users/me/avatar', incoming => incoming.fulfill({ json: { userId: tutorId, avatar: null } }));
  }
  state.page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) mutations.push(path);
  });
  return { ...state, reads, mutations };
}

async function desktop(page) {
  expect(await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
    overflow: document.documentElement.scrollWidth > innerWidth }))).toEqual({ width: 1440, height: 900, overflow: false });
}

test('WEB-032 desktop restores the API Learner post form after F5 and denies guest and wrong role', { timeout: 40000 }, async () => {
  const learner = await fixture('learner');
  const guest = await fixture('guest');
  const tutor = await fixture('tutor');
  try {
    for (const reload of [false, true]) {
      const start = learner.reads.length;
      const response = reload ? await learner.page.reload() : await learner.page.goto(route);
      expect(response.status()).toBe(200);
      await expect(learner.page).toHaveURL(url => url.pathname === route);
      const main = learner.page.getByRole('main');
      await expect(main.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      await expect(main.getByRole('alert')).toHaveCount(0);
      await expect(main.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).getByRole('option', { name: subject })).toHaveCount(1);
      await expect(main.getByRole('combobox', { name: /Khối lớp học viên/ }).getByRole('option', { name: level })).toHaveCount(1);
      await expect(main.getByLabel(/Họ tên học viên thực tế/)).toHaveValue(studentName);
      await expect(main.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin' })).toBeEnabled();
      const reads = learner.reads.slice(start);
      expect(reads.map(call => call.path)).toEqual(expect.arrayContaining(Object.keys(sources)));
      expect(reads.every(call => call.account === learnerId && call.context === learnerContext)).toBe(true);
      await desktop(learner.page);
    }

    for (const state of [guest, tutor]) {
      const response = await state.page.goto(route);
      expect(response.status()).toBe(200);
      await expect(state.page).toHaveURL(url => state === guest
        ? url.pathname === '/login' && url.searchParams.get('redirect') === route
        : url.pathname === '/tutor/dashboard');
      await expect(state.page.getByRole('heading', { name: heading, exact: true })).toHaveCount(0);
      await expect(state.page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin' })).toHaveCount(0);
      expect(state.reads).toEqual([]);
      await desktop(state.page);
    }

    for (const state of [learner, guest, tutor]) {
      expect(state.mutations.filter(path => path !== '/api/auth/refresh')).toEqual([]);
      expect(state.pageErrors).toEqual([]);
      expect(state.consoleErrors).toEqual([]);
      expect(state.requests.filter(result => result.status >= 400 && !['/api/auth/me', '/api/auth/refresh'].includes(result.path))).toEqual([]);
    }
  } finally {
    await Promise.all([learner.context.close(), guest.context.close(), tutor.context.close()]);
  }
});
