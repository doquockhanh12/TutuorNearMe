import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const ids = {
  learner: '10000000-0000-4000-8000-000000000001',
  tutor: '10000000-0000-4000-8000-000000000002',
  profile: 'f5100000-0000-4000-8000-000000000001',
  class: 'f5100000-0000-4000-8000-000000000002',
  discipline: 'f5100000-0000-4000-8000-000000000003',
  level: 'f5100000-0000-4000-8000-000000000004',
};
const subject = 'Giải tích tuyến desktop tổng hợp';
const classTitle = 'Tin lớp đang tuyển trên desktop';
const learnerName = 'Người học tuyến desktop tổng hợp';
const tutorName = 'Tên hiển thị gia sư desktop';
const tutorLegalName = 'Tên pháp lý gia sư desktop';
const bio = 'Phụ đạo giải tích theo ví dụ đã chuẩn bị.';
const occupation = 'Thiết kế tài liệu học thuật';
const workplace = 'Cơ sở học tập tổng hợp';
const classPost = {
  id: ids.class, title: classTitle, discipline_id: ids.discipline, disciplines: { id: ids.discipline, name: subject },
  learning_goal: 'Ôn lại kiến thức và luyện tập với bài tổng hợp.', status: 'open', moderation_status: 'approved',
  request_id: null, feePerSessionMinor: '180000', currency: 'VND', format: 'online', session_minutes: 45,
  created_at: '2026-12-08T03:00:00Z', class_post_schedule_slots: [],
  class_post_education_levels: [{ education_level_id: ids.level, education_levels: { name: 'Cấp học tổng hợp' } }],
};
const discipline = { id: ids.discipline, name: subject, slug: 'giai-tich-tuyen-desktop', level_scheme: 'academic' };
const level = { id: ids.level, name: 'Cấp học tổng hợp', code: 'S2_ROUTE', is_selectable: true, parent_id: null };
const summary = { currentMonth: { key: '2026-12', total: '0', lessonCount: 0, bySubject: [], topSubject: null }, months: [] };
const paged = (data, limit = 20) => ({ data, meta: { page: 1, limit, hasMore: false } });
const protectedRoutes = [
  { id: 'WEB-031', path: '/learner/my-classes', role: 'learner', sources: ['/api/classes'], heading: 'Lớp học của tôi',
    inspect: async main => {
      const card = main.getByRole('article').filter({ hasText: classTitle });
      await expect(card).toHaveCount(1);
      await expect(card.getByRole('link', { name: classTitle, exact: true })).toHaveAttribute('href', '/learner/classes/' + ids.class);
      await expect(card).toContainText('Chưa chốt gia sư');
      await expect(card.getByRole('progressbar')).toHaveCount(0);
    } },
  { id: 'WEB-033', path: '/learner/profile', role: 'learner', sources: ['/api/users/me/profile', '/api/identity/verification/status'],
    heading: 'Hồ sơ cá nhân & Xác minh KYC', inspect: async main => {
      await expect(main.getByText(learnerName, { exact: true }).first()).toBeVisible();
    } },
  { id: 'WEB-054', path: '/tutor/dashboard', role: 'tutor', sources: ['/api/tutors/me/profile', '/api/requests', '/api/lessons', '/api/wallet/me'],
    heading: 'Bàn làm việc của bạn', inspect: async main => {
      await expect(main.getByRole('heading', { name: 'Xin chào, ' + tutorName })).toBeVisible();
    } },
  { id: 'WEB-055', path: '/tutor/find-students', role: 'tutor',
    sources: ['/api/catalog/disciplines', '/api/catalog/education-levels'], heading: 'Tìm lớp mới', inspect: inspectSearch },
  { id: 'WEB-056', path: '/tutor/income', role: 'tutor', sources: ['/api/wallet/me/earnings'],
    heading: 'Thu nhập', inspect: async main => {
      await expect(main.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán' })).toBeVisible();
      await expect(main.getByText('Chưa có thu nhập đủ điều kiện trong khoảng này.')).toBeVisible();
    } },
  { id: 'WEB-058', path: '/tutor/map', destination: '/tutor/find-students', role: 'tutor',
    sources: ['/api/catalog/disciplines', '/api/catalog/education-levels'], heading: 'Tìm lớp mới', inspect: inspectSearch },
  { id: 'WEB-059', path: '/tutor/post-class', role: 'tutor',
    sources: ['/api/tutors/me/profile', '/api/catalog/disciplines', '/api/catalog/education-levels', '/api/catalog/skill-levels'],
    heading: 'Đăng tin tìm lớp & Mở lớp dạy mới', inspect: async main => {
      const educator = main.getByRole('region', { name: 'Thông tin gia sư phụ trách' });
      await expect(educator.getByTestId('offering-ekyc-name')).toHaveText(tutorLegalName);
      await expect(educator).toContainText(occupation);
      await expect(educator).toContainText(workplace);
      await expect(main.getByRole('combobox', { name: /Môn học gia sư giảng dạy/ }).getByRole('option', { name: subject })).toHaveCount(1);
    } },
  { id: 'WEB-060', path: '/tutor/profile', role: 'tutor', sources: ['/api/tutors/me/profile', '/api/catalog/disciplines'],
    heading: 'Hồ sơ gia sư', inspect: async main => {
      await expect(main.getByLabel('Giới thiệu cách dạy')).toHaveValue(bio);
      await expect(main.locator('#tutor-name-input')).toHaveValue(tutorLegalName);
    } },
];

async function inspectSearch(main, calls) {
  const form = main.getByRole('form', { name: 'Bộ lọc tìm lớp' });
  await expect(form.getByRole('combobox', { name: 'Môn học' }).getByRole('option', { name: subject })).toHaveCount(1);
  expect(calls().some(call => call.path === '/api/classes')).toBe(false);
  await form.getByRole('searchbox', { name: 'Tìm lớp học' }).fill(classTitle);
  await form.locator('button[type="submit"]').click();
  const card = main.getByRole('article').filter({ hasText: ids.class });
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('heading', { name: subject + ' – ' + level.name })).toBeVisible();
  expect(calls()).toContainEqual(expect.objectContaining({ path: '/api/classes', query: classTitle }));
}

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function fixture(role) {
  const session = await scenario(browser, { role }, { width: 1440 });
  const calls = [];
  if (role === 'guest') return { ...session, calls };
  const bodyByPath = {
    '/api/users/me/profile': { id: ids[role], role, status: 'active', display_name: role === 'tutor' ? tutorName : learnerName,
      legal_name: role === 'tutor' ? tutorLegalName : learnerName, email: role + '@example.test' },
    '/api/learners/me/profile': { id: ids.learner, role: 'learner', account_type: 'learner', studentProfile: null },
    '/api/tutors/me/profile': { id: ids.profile, moderation_status: 'approved', bio, max_travel_distance_meters: 20000,
      tutor_subjects: [], tutor_levels: [], tutor_formats: [], session_minutes: 45, tutorLegalName,
      users_tutor_profiles_user_idTousers: { display_name: tutorName },
      occupation: { kind: 'other', occupationName: occupation, workplaceName: workplace } },
    '/api/catalog/disciplines': [discipline],
    '/api/catalog/education-levels': [level],
    '/api/catalog/skill-levels': [],
    '/api/requests': paged([]),
    '/api/lessons': { ...paged([]), summary },
    '/api/tutors/me/applications': paged([]),
    '/api/tutors/me/offerings': paged([]),
    '/api/tutors/me/documents': paged([]),
    '/api/tutors/me/videos': paged([]),
    '/api/users/me/avatar': { userId: ids[role], avatar: null },
    '/api/wallet/me': { data: [{ currency: 'VND', balance_minor: '0' }], held_balance_minor: '0', pending_balance_minor: '0' },
    '/api/wallet/me/earnings': { ...paged([]), currency: 'VND', settledEarningsMinor: '0', withdrawableEarningsMinor: '0',
      awaitingConfirmationMinor: '0', disputedMinor: '0', payoutPendingMinor: '0', paidEarningsMinor: '0' },
  };
  await session.context.route('**/api/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin !== 'http://127.0.0.1:47550' || request.method() !== 'GET') return route.fallback();
    if (path !== '/api/classes' && !Object.hasOwn(bodyByPath, path)) return route.fallback();
    const query = url.searchParams.get('q');
    const headers = request.headers();
    calls.push({ path, query, status: url.searchParams.get('status'), summary: url.searchParams.get('summary'),
      scoped: headers['x-account-id'] === ids[role] && Boolean(headers['x-account-context']) });
    const rows = path === '/api/classes' ? role === 'learner' || query === classTitle ? [classPost] : [] : null;
    const body = rows ? paged(rows) : bodyByPath[path];
    const json = body.meta ? { ...body, meta: { ...body.meta, limit: Number(url.searchParams.get('limit')) || 20 } } : body;
    return route.fulfill({ json });
  });
  return { ...session, calls };
}

async function geometry(page) {
  expect(await page.evaluate(() => ({
    width: window.innerWidth, height: window.innerHeight, overflow: document.documentElement.scrollWidth > window.innerWidth,
  }))).toEqual({ width: 1440, height: 900, overflow: false });
}

async function noErrors(state) {
  expect(state.pageErrors).toEqual([]);
  expect(state.consoleErrors).toEqual([]);
  expect(state.requests.filter(row => row.status >= 400 && !['/api/auth/me', '/api/auth/refresh'].includes(row.path))).toEqual([]);
}

for (const route of protectedRoutes) {
  test(route.id + ' API-mode desktop renders exact role-scoped data and restores after F5', { timeout: 55000 }, async () => {
    const owns = await fixture(route.role);
    const actor = owns.page;
    const guest = await fixture('guest');
    const wrong = await fixture(route.role === 'tutor' ? 'learner' : 'tutor');
    try {
      for (const reload of [false, true]) {
        if (reload && (route.id === 'WEB-055' || route.id === 'WEB-058')) await actor.goto(route.destination ?? route.path);
        const start = owns.calls.length;
        const requests = owns.requests.length;
        const response = reload ? await actor.reload() : await actor.goto(route.path);
        expect(response.status()).toBe(200);
        expect(new URL(actor.url()).pathname).not.toBe('/login');
        await expect(actor).toHaveURL(url => url.pathname === (route.destination ?? route.path));
        const main = actor.getByRole('main');
        await expect(main.getByRole('heading', { name: route.heading, exact: true })).toBeVisible();
        const calls = () => owns.calls.slice(start);
        await route.inspect(main, calls);
        for (const path of route.sources) {
          await expect.poll(() => [...calls(), ...owns.requests.slice(requests)].some(call => call.path === path)).toBe(true);
        }
        if (route.id === 'WEB-056') expect(calls()).toContainEqual(expect.objectContaining({
          path: '/api/wallet/me/earnings', scoped: true,
        }));
        expect(calls().filter(call => !call.path.startsWith('/api/catalog/') && call.path !== '/api/users/me/profile'
          && !call.scoped)).toEqual([]);
        await expect(main.getByRole('alert')).toHaveCount(0);
        await geometry(actor);
      }
      await guest.page.goto(route.path);
      await expect(guest.page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === route.path);
      await expect(guest.page.getByRole('heading', { name: route.heading, exact: true })).toHaveCount(0);
      await wrong.page.goto(route.path);
      await expect(wrong.page).toHaveURL(url => url.pathname === (route.role === 'learner' ? '/tutor/dashboard' : '/learner/search'));
      await expect(wrong.page.getByRole('heading', { name: route.heading, exact: true })).toHaveCount(0);
      await noErrors(owns);
      await noErrors(guest);
      await noErrors(wrong);
      console.log(route.id + ' desktop fixture PASS with role, exact API reads, geometry and F5');
    } finally { await Promise.all([owns.context.close(), guest.context.close(), wrong.context.close()]); }
  });
}

test('WEB-045 /safety/trip remains an API-mode deferred screen across desktop roles without lesson data', { timeout: 35000 }, async () => {
  const route = '/safety/trip?lesson=' + ids.class;
  for (const role of ['guest', 'learner', 'tutor']) {
    const state = await fixture(role);
    try {
      await state.page.goto(route);
      for (const reload of [false, true]) {
        if (reload) await state.page.reload();
        const main = state.page.getByRole('main');
        await expect(main.getByRole('heading', { name: 'Hành trình buổi dạy', exact: true })).toBeVisible();
        await expect(main).toContainText(/chia sẻ hành trình/i);
        await expect(main).not.toContainText(ids.class);
        await geometry(state.page);
      }
      expect([...state.calls, ...state.requests].filter(call => /^\/api\/(?:lessons|safety|locations)/.test(call.path))).toEqual([]);
      await noErrors(state);
    } finally { await state.context.close(); }
  }
  console.log('WEB-045 desktop fixture PASS: API mode deferred screen exposes no trip information');
});

test('WEB-061 Tutor registration alias keeps the role and desktop return target through direct visit and reload', { timeout: 25000 }, async () => {
  const state = await fixture('guest');
  try {
    await state.page.goto('/tutor/register?redirect=%2Ftutor%2Fpost-class');
    for (const reload of [false, true]) {
      if (reload) await state.page.reload();
      await expect(state.page).toHaveURL(url => url.pathname === '/register/start' && url.searchParams.get('role') === 'tutor'
        && url.searchParams.get('redirect') === '/tutor/post-class');
      await expect(state.page.getByRole('heading', { name: 'Bạn đã từng đăng ký tài khoản với TutorNearMe chưa?' })).toBeVisible();
      await geometry(state.page);
    }
    await state.page.getByTestId('register-entry-continue').click();
    await expect(state.page).toHaveURL(url => url.pathname === '/register' && url.searchParams.get('role') === 'tutor'
      && url.searchParams.get('redirect') === '/tutor/post-class');
    await noErrors(state);
    console.log('WEB-061 desktop fixture PASS: registration alias, F5 and Tutor signup continuation');
  } finally { await state.context.close(); }
});
