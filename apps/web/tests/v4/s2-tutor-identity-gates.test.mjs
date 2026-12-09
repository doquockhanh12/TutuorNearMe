import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const origin = 'http://127.0.0.1:47550';
const now = '2026-12-09T03:00:00.000Z';
const id = number => `f8030000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const statusPath = '/api/identity/verification/status';
const activation = '/api/auth/onboarding/activate';
const offerPath = '/api/tutors/me/offerings';
const offeringId = id(101);
const offer = `${offerPath}/${offeringId}`;
const publish = `${offer}/publish`;
const lessonsPath = '/api/lessons';
const classId = id(102);
const applicationPath = `/api/classes/${classId}/applications`;
const subject = { id: id(103), name: 'Hình học thực hành', slug: 'hinh-hoc-thuc-hanh', level_scheme: 'academic' };
const level = { id: id(104), name: 'Lớp 11', code: 'TUT03', is_selectable: true, parent_id: null };
const offeringName = 'Luyện hình học lớp 11 theo sơ đồ';
const lessonName = 'Buổi hình học đã xác nhận';
const limitedReason = 'Chỉ được truy cập hỗ trợ theo quyết định tổng hợp';
const note = 'Tôi sẽ giảng từng bước sau khi học viên trình bày cách làm.';
const scopes = {
  unverified: { number: 1, scope: 'onboarding', status: 'unverified', verificationStatus: 'unverified' },
  review: { number: 2, scope: 'onboarding', status: 'unverified', verificationStatus: 'pending_review' },
  verified: { number: 3, scope: 'onboarding', status: 'verified', verificationStatus: 'verified' },
  limited: { number: 4, scope: 'limited', status: 'verified', verificationStatus: 'verified' },
};
const policies = { role: 'tutor', hasAllRequiredDocuments: true,
  documents: ['terms_and_policy', 'role_commitment'].map((kind, index) => ({ kind,
    version: 's2-tut03-synthetic', content: `Văn bản tổng hợp ${index + 1}`,
    contentHash: (index ? 'b' : 'a').repeat(64), acceptedAt: now, effectiveAt: now, officialSourceRefs: ['s2_fixture'],
  })) };

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function fixture(row, scope = row.scope) {
  const state = await scenario(browser, { role: 'tutor' }, { width: 1440 });
  await state.page.clock.setFixedTime(new Date(now));
  const accountId = id(row.number);
  const accountContext = id(row.number + 10);
  const profileId = id(row.number + 20);
  const user = { id: accountId, role: 'tutor', status: scope === 'onboarding' ? 'onboarding' : 'active',
    display_name: 'Gia sư kiểm quyền tổng hợp', legal_name: 'Gia sư kiểm quyền tổng hợp', email: 'tut03@example.test' };
  const profile = { id: profileId, moderation_status: 'approved', tutor_subjects: [], tutor_levels: [], tutor_formats: [],
    tutorLegalName: user.legal_name, occupation: { kind: 'other', occupationName: 'Soạn bài tập', workplaceName: 'Lớp thực hành tổng hợp' } };
  const listing = { id: classId, title: 'Tin lớp hình học có học phí cố định', discipline_id: subject.id, disciplines: subject,
    learning_goal: 'Luyện dựng hình và giải thích các bước.', status: 'open', moderation_status: 'approved', format: 'online',
    session_minutes: 45, feePerSessionMinor: '180000', currency: 'VND', created_at: now,
    class_post_education_levels: [{ education_level_id: level.id, education_levels: level }], class_post_schedule_slots: [] };
  const draft = { id: offeringId, status: 'draft', title: offeringName, moderation_status: 'approved', disciplines: subject,
    discipline_id: subject.id, session_minutes: 45, feePerSessionMinor: '180000', publicRevision: '1',
    tutor_offering_formats: [{ format: 'online' }], tutor_offering_education_levels: [{ education_level_id: level.id }],
    schedule: { timezone: 'Asia/Ho_Chi_Minh', weeklySlots: [{ weekday: 4, startsAt: '17:30' }] } };
  const lesson = { id: id(105), request_id: id(106), relationship_id: id(106), tutor_id: profileId, learner_id: id(107),
    status: 'scheduled', format: 'online', starts_at: '2026-12-10T10:30:00Z', ends_at: '2026-12-10T11:15:00Z',
    fee_per_session_minor: '180000', learning_title_snapshot: lessonName, users: { display_name: 'Học viên đã ghi danh tổng hợp' } };
  const trace = [];
  let revoked = false;
  let published = false;
  let applied = false;
  let available;
  await state.context.route(url => url.origin === origin && url.pathname.startsWith('/api/'), route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const headers = request.headers();
    const call = { method, path, query: Object.fromEntries(url.searchParams),
      scoped: headers['x-account-id'] === accountId && headers['x-account-context'] === accountContext };
    trace.push(call);
    const send = (json, status = 200) => {
      call.status = status;
      return route.fulfill({ status, json });
    };
    const list = data => send({ data, meta: { page: Number(url.searchParams.get('page')) || 1, limit: Number(url.searchParams.get('limit')) || 20, hasMore: false } });
    if (path === '/api/auth/me') return revoked ? send({ code: 'AUTH_SESSION_INVALID' }, 401)
      : send({ user, context: { accountId, context: accountContext }, accessScope: scope });
    if (path === '/api/auth/accounts') return send({ accounts: [user] });
    if (path === '/api/auth/logout') return send({ status: 'signed_out' });
    if (path === '/api/auth/restrictions') return send({ restrictions: scope === 'limited' ? [
      { id: id(109), type: 'appeal_only', reason: limitedReason, startsAt: now, endsAt: null, liftedAt: null },
    ] : [], warnings: [] });
    if (path === '/api/appeals' || path === '/api/appeals/issues' || path === '/api/post-settlement-support') return list([]);
    if (scope === 'limited') {
      if (path === statusPath || path === lessonsPath || path === activation || path === '/api/classes' || path === applicationPath ||
          path.startsWith('/api/tutors/') || path.startsWith('/api/catalog/')) {
        call.code = 'AUTH_LIMITED_SCOPE';
        return send({ code: call.code, message: 'This account session permits only restrictions, appeals, post-settlement support, wallet transactions, and available payouts' }, 403);
      }
      return route.fallback();
    }
    if (path === statusPath && method === 'GET') return send({ status: row.status, verificationStatus: row.verificationStatus,
      verifiedAt: row.status === 'verified' ? now : null, session: null });
    if (path === '/api/auth/role-policies') return send(policies);
    if (path === '/api/tutors/me/profile') return send(profile);
    if (path === activation && method === 'POST') {
      call.body = request.postDataJSON();
      if (scope !== 'onboarding' || row.status !== 'verified') return send({ code: 'AUTH_VERIFICATION_REQUIRED' }, 403);
      revoked = true;
      return send({ status: 'active', reloginRequired: true });
    }
    if (scope === 'onboarding' && (path === lessonsPath || path === applicationPath || path === '/api/classes' || path.startsWith(offerPath))) {
      return send({ code: 'AUTH_ONBOARDING_SCOPE' }, 403);
    }
    const data = {
      '/api/users/me/profile': user,
      '/api/users/me/avatar': { userId: accountId, avatar: null },
      '/api/catalog/disciplines': [subject], '/api/catalog/education-levels': [level], '/api/catalog/skill-levels': [],
    };
    if (Object.hasOwn(data, path)) return send(data[path]);
    if (path === lessonsPath) return list([lesson]);
    if (path === offerPath && method === 'GET') return list([{ ...draft, status: published ? 'active' : 'draft' }]);
    if (path === offer && method === 'GET') return send({ ...draft, status: published ? 'active' : 'draft' });
    if (path === publish && method === 'POST') {
      published = true;
      return send({ ...draft, status: 'active' });
    }
    if (path === '/api/classes' && method === 'GET') return list([listing]);
    if (path === applicationPath && method === 'POST') {
      call.body = request.postDataJSON();
      applied = true;
      available = { id: id(108), class_post_id: classId, classPost: listing, proposed_fee_minor: '180000',
        status: 'submitted', cover_note: call.body.coverNote, submitted_at: now };
      return send(available, 201);
    }
    if (path === '/api/tutors/me/applications') return list(applied ? [available] : []);
    return route.fallback();
  });
  return { ...state, trace };
}

const entryPaths = ['/tutor/profile', '/tutor/post-class', '/tutor/find-students', '/tutor/timetable'];
const attempts = trace => trace.filter(({ path, method }) => [activation, publish, applicationPath].includes(path) && method === 'POST');
const providerCalls = trace => trace.filter(({ path, method }) =>
  /^\/api\/(?:identity\/verification(?:\/|$)|internal\/ekyc|v2\/transaction)/.test(path) && !(path === statusPath && method === 'GET'));

for (const [name, row] of [['unverified', scopes.unverified], ['pending review', scopes.review]]) {
  test(`TUT-03 desktop ${name} remains onboarding and cannot activate, publish, apply or enter timetable`, { timeout: 40_000 }, async () => {
    const { page, context, trace, pageErrors } = await fixture(row);
    try {
      const activate = page.getByRole('button', { name: 'Kích hoạt vai trò', exact: true });
      await page.goto('/auth/onboarding');
      await expect(page.getByRole('heading', { name: 'Hoàn tất hồ sơ Gia sư', exact: true })).toBeVisible();
      await expect(page.getByText('Chưa hoàn tất xác minh danh tính.', { exact: true })).toBeVisible();
      await expect(activate).toHaveCount(0);
      await expect(page.getByText('Đã xác minh danh tính.', { exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Kiểm tra lại trạng thái' }).click();
      await expect(page.getByText('Chưa hoàn tất xác minh danh tính.', { exact: true })).toBeVisible();
      expect(trace.filter(({ path }) => path === statusPath)).toEqual([
        expect.objectContaining({ method: 'GET', status: 200, scoped: true }),
        expect.objectContaining({ method: 'GET', status: 200, scoped: true }),
      ]);
      for (const path of entryPaths) {
        await page.goto(path);
        await expect(page).toHaveURL(url => url.pathname === '/auth/create-role' && url.searchParams.get('target') === 'tutor' && url.searchParams.get('resume') === '1');
      }
      expect(attempts(trace)).toEqual([]);
      expect(trace.filter(({ path }) => [offerPath, '/api/classes', lessonsPath].includes(path))).toEqual([]);
      expect(providerCalls(trace)).toEqual([]);
      expect(pageErrors).toEqual([]);
      console.log(`TUT-03 ${name} confirmed from scoped read; activation/publish/apply/timetable blocked`);
    } finally { await context.close(); }
  });
}

test('TUT-03 desktop verified Tutor activates and uses the fresh business grant for profile, publication, application and official lesson', { timeout: 55_000 }, async () => {
  const onboarding = await fixture(scopes.verified);
  try {
    await onboarding.page.goto('/auth/onboarding');
    await expect(onboarding.page.getByText('Đã xác minh danh tính.', { exact: true })).toBeVisible();
    await onboarding.page.getByRole('button', { name: 'Kích hoạt vai trò', exact: true }).click();
    await expect(onboarding.page).toHaveURL(url => url.pathname === '/login');
    expect(attempts(onboarding.trace)).toEqual([
      { method: 'POST', path: activation, query: {}, body: {}, scoped: true, status: 200 },
    ]);
    expect(providerCalls(onboarding.trace)).toEqual([]);
  } finally { await onboarding.context.close(); }

  const { page, context, trace, pageErrors } = await fixture(scopes.verified, 'business');
  try {
    await page.goto('/tutor/profile');
    const identity = page.getByRole('region', { name: 'Xác minh danh tính', exact: true });
    await expect(identity.getByTestId('account-identity-status')).toContainText(/đã xác minh/i);
    await expect(identity.getByRole('button', { name: /bắt đầu|khởi tạo|tiếp tục phiên/i })).toHaveCount(0);
    const card = page.locator('.tutor-offering-card').filter({ hasText: offeringName });
    await expect(card).toContainText('Bản nháp');
    await card.getByRole('button', { name: 'Công bố gói môn', exact: true }).click();
    await expect(card).toContainText('Đang mở tuyển sinh');
    await page.goto('/tutor/find-students');
    const search = page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
    await search.getByRole('searchbox', { name: 'Tìm lớp học', exact: true }).fill('Hình học');
    await search.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
    await page.getByRole('article').filter({ hasText: classId }).getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: /Lời nhắn gửi phụ huynh/ }).fill(note);
    await dialog.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển', exact: true }).click();
    await expect(page).toHaveURL(url => url.searchParams.get('tab') === 'applications');
    await expect(page.getByRole('article').filter({ hasText: id(108) })).toContainText(note);
    await page.goto('/tutor/timetable');
    const board = page.getByRole('region', { name: 'Thời khóa biểu giảng dạy chính thức', exact: true });
    await expect(board.getByText(lessonName, { exact: true }).first()).toBeVisible();
    await page.reload();
    await expect(board.getByText(lessonName, { exact: true }).first()).toBeVisible();
    expect(attempts(trace)).toEqual([
      expect.objectContaining({ method: 'POST', path: publish, scoped: true, status: 200 }),
      expect.objectContaining({ method: 'POST', path: applicationPath, scoped: true, status: 201,
        body: { coverNote: note, operationId: expect.any(String) } }),
    ]);
    expect(providerCalls(trace)).toEqual([]);
    expect(pageErrors).toEqual([]);
    console.log('TUT-03 verified activation required new login; fresh business grant scopes publication, actual class application and existing timetable');
  } finally { await context.close(); }
});

test('TUT-03 desktop limited Tutor cannot enter profile, publication, application or timetable and retains scoped appeals', { timeout: 45_000 }, async () => {
  const { page, context, trace, pageErrors } = await fixture(scopes.limited);
  try {
    for (const path of entryPaths) {
      await page.goto(path);
      await expect(page).toHaveURL(url => url.pathname === '/appeals');
      await expect(page.getByRole('heading', { name: 'Kháng cáo', exact: true })).toBeVisible();
      await expect(page.getByText('Bạn có thể xem lịch sử vi phạm, gửi và theo dõi kháng cáo tại đây.', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Lịch sử vi phạm', exact: true })).toBeVisible();
      await expect(page.getByText(limitedReason, { exact: true })).toBeVisible();
      await expect(page.getByText(lessonName, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Kích hoạt vai trò', exact: true })).toHaveCount(0);
    }
    expect(attempts(trace)).toEqual([]);
    for (const path of ['/api/appeals', '/api/appeals/issues', '/api/auth/restrictions']) {
      expect(trace).toContainEqual(expect.objectContaining({ method: 'GET', path, scoped: true, status: 200 }));
    }
    expect(providerCalls(trace)).toEqual([]);
    expect(trace.filter(({ path }) => path.startsWith('/api/tutors/me/documents'))).toEqual([]);
    expect(pageErrors).toEqual([]);
    const forbidden = trace.filter(({ code }) => code === 'AUTH_LIMITED_SCOPE');
    if (forbidden.length) console.log(`TUT-03 limited scoped denials ${JSON.stringify(forbidden)}`);
    expect(forbidden.length).toBe(0);
    console.log('TUT-03 limited scope redirects to allowed appeals; business lesson data not granted or displayed');
  } finally { await context.close(); }
});
