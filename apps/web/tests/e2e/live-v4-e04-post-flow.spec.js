import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { startPortableAuthProfile } from '../v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from '../v4/s1-live/harness.mjs';
import { hash, seedAccount, seedPolicies, signIn } from '../v4/s2-live/marketplace-fixture.mjs';

let live;
const nativeFetch = globalThis.fetch;
const name = 'Luyện đại số theo tuần';
const subject = 'Toán ứng dụng E04';
const schedule = { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '16:00' }] };
const contexts = [];
let owner, qualified, restricted, tutorC, discipline, level;

test.beforeEach(async ({ browser }) => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('S2 live fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  const learner = await seedAccount(db, 'learner', 'Người học E04 tổng hợp', 411);
  const tutorA = await seedAccount(db, 'tutor', 'Gia sư A E04 tổng hợp', 412);
  tutorC = await seedAccount(db, 'tutor', 'Gia sư C E04 tổng hợp', 413);
  discipline = (await db.query("INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-e04-math','academic') RETURNING id", [subject])).rows[0].id;
  level = (await db.query("INSERT INTO public.education_levels(name,code) VALUES ('Cấp học E04 tổng hợp','S2_E04_LEVEL') RETURNING id")).rows[0].id;
  await db.query(`INSERT INTO public.account_restrictions(user_id,restriction_type,reason,starts_at)
    VALUES ($1,'cannot_accept_classes','Quyết định giới hạn lớp fixture','2026-12-07T00:00:00Z')`, [tutorC.id]);
  await db.query('BEGIN');
  try {
    const offering = randomUUID();
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES ($1,$2,$3,'Đại số trực tuyến cho học viên','Cùng luyện bài tập đại số theo tuần',45,'active')`, [offering, tutorA.tutorId, discipline]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offering]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offering, level]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offering]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,2,'16:00','Asia/Ho_Chi_Minh',1)`, [offering]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  owner = await authenticated(browser, 'learner', learner);
  qualified = await authenticated(browser, 'tutor', tutorA);
  restricted = await authenticated(browser, 'tutor', tutorC);
});

test.afterEach(async () => {
  try { await Promise.all(contexts.splice(0).map(context => context.close())); }
  finally {
    try { await live?.stop(); }
    finally { globalThis.fetch = nativeFetch; }
  }
});

async function authenticated(browser, role, actor) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const headers = await signIn(page, actor, role, role === 'learner' ? '/learner/search' : '/tutor/find-students');
  return { page, headers };
}

async function sendMutation({ page, headers }, path, data, method = 'POST') {
  const csrf = await page.request.get('/api/auth/csrf/session', { headers });
  expect(csrf.status()).toBe(200);
  return page.request.fetch(path, { method, data, headers: { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken } });
}

async function ledgerSnapshot() {
  const { rows } = await live.profile.operator.query('SELECT id,status FROM public.ledger_transactions ORDER BY id');
  return rows;
}

async function createClass(actor, title) {
  const result = await sendMutation(actor, '/api/classes', {
    operationId: randomUUID(), schedule, disciplineId: discipline, educationLevelIds: [level], title,
    learningGoal: 'Củng cố phương pháp giải phương trình và luyện bài tập đại số phù hợp với cấp học.',
    feePerSessionMinor: '180000', sessionMinutes: 45, format: 'online',
  });
  expect({ status: result.status(), code: (await result.json()).code }).toEqual({ status: 201, code: undefined });
  const row = await result.json();
  expect(row).toMatchObject({ status: 'open' });
  return row.id;
}

async function findClass(page, title, id) {
  const search = page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
  await search.getByRole('searchbox', { name: 'Tìm lớp học', exact: true }).fill(title);
  await search.locator('button[type="submit"]').click();
  const card = page.getByRole('article').filter({ hasText: id });
  await expect(card).toBeVisible();
  return card;
}

async function seedPasswordAccount(role, name, phoneSuffix) {
  const db = live.profile.operator;
  const id = randomUUID(), uid = randomUUID();
  const email = `s2-flow-${uid}@example.test`;
  const password = `S2-Fixture-${randomBytes(16).toString('hex')}`;
  const repo = fileURLToPath(new URL('../../../../', import.meta.url));
  const build = resolve(repo, process.env.S1_API_DIST || 'apps/api/dist');
  const { hashAccountPassword } = await import(pathToFileURL(resolve(build, 'auth/account-password.js')).href);
  const passwordRecord = await hashAccountPassword(password);
  await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`, [uid, email, `12025550${phoneSuffix}`]);
  await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
    VALUES($1,$2,$3,$4,$5,$5)`, [id, uid, role, `s2_${id.replaceAll('-', '').slice(0, 20)}`, name]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [id, role === 'admin' ? passwordRecord : null]);
  if (role === 'tutor') {
    await db.query('INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES($1,$2)', [uid, passwordRecord]);
    await db.query('INSERT INTO public.tutor_profiles(user_id) VALUES ($1)', [id]);
  }
  await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint)
    VALUES($1,'email_password',$2)`, [id, hash(email)]);
  return { id, email, password };
}

async function isolatedPage(browser) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  return page;
}

async function readSession(page, accountId, role) {
  const reply = await page.request.get('/api/auth/me');
  expect(reply.status()).toBe(200);
  const session = await reply.json();
  expect(session).toMatchObject({ user: { id: accountId, role }, context: { accountId } });
  return { page, headers: { 'X-Account-Id': accountId, 'X-Account-Context': session.context.context } };
}

async function adminSession(browser) {
  const { id, email, password } = await seedPasswordAccount('admin', 'Quản trị viên tổng hợp', 418);
  const page = await isolatedPage(browser);
  const csrf = await page.request.get('/api/auth/csrf');
  expect(csrf.status()).toBe(200);
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email, password, role: 'admin' },
  });
  expect(login.status(), 'Staff login should create an actual Admin cookie session').toBe(200);
  return readSession(page, id, 'admin');
}

async function unverifiedTutorSession(browser) {
  const actor = await seedPasswordAccount('tutor', 'Gia sư chưa xác minh tổng hợp', 419);
  const { rows: [identity] } = await live.profile.operator.query('SELECT identity_verification_status FROM public.users WHERE id=$1', [actor.id]);
  expect(identity.identity_verification_status).toBe('unverified');
  const page = await isolatedPage(browser);
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(actor.email);
  await page.getByLabel('Mật khẩu *', { exact: true }).fill(actor.password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByTestId('role-card-tutor').click();
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(url => !['/login', '/auth/select-role'].includes(url.pathname));
  return readSession(page, actor.id, 'tutor');
}

async function detail(actor, id) {
  return actor.page.request.get(`/api/classes/${id}`, { headers: actor.headers });
}

test('TF-POST-02 first report survives Tutor reload before a second eligible reporter hides the post', async ({ browser }) => {
  const reportTitle = 'Ôn phương trình bậc nhất tổng hợp';
  const id = await createClass(owner, reportTitle);
  const reportPath = `/api/classes/${id}/reports`;
  const visible = await detail(qualified, id);
  expect(visible.status()).toBe(200);
  const { publicRevision } = await visible.json();
  const payload = () => ({ operationId: randomUUID(), expectedRevision: publicRevision });
  const openingLedger = await ledgerSnapshot();
  const db = live.profile.operator;
  const count = async () => (await db.query('SELECT count(*)::int AS total FROM tnm_private.class_post_revision_reports WHERE class_post_id=$1', [id])).rows[0].total;
  const unverified = await unverifiedTutorSession(browser);
  const forbidden = await sendMutation(unverified, reportPath, payload());
  expect(forbidden.status()).toBe(403);
  expect(await forbidden.json()).toMatchObject({ code: 'IDENTITY_VERIFICATION_REQUIRED' });
  expect((await sendMutation(owner, reportPath, payload())).status()).toBe(403);
  expect((await sendMutation(qualified, reportPath, { ...payload(), expectedRevision: 'not-a-revision' })).status()).toBe(400);
  expect((await sendMutation(qualified, reportPath, { ...payload(), expectedRevision: String(BigInt(publicRevision) + 1n) })).status()).toBe(409);
  expect(await count()).toBe(0);

  const first = await sendMutation(qualified, reportPath, payload());
  expect(first.status()).toBe(200);
  expect(await first.json()).toMatchObject({ state: 'queued', revision: publicRevision });
  expect(await count()).toBe(1);
  await restricted.page.reload();
  await expect(await findClass(restricted.page, reportTitle, id)).toBeVisible();
  const queuedDetail = await detail(restricted, id);
  expect(queuedDetail.status()).toBe(200);
  expect(await queuedDetail.json()).toMatchObject({ id, status: 'open', moderation_status: 'approved', publicRevision });

  const replay = await sendMutation(qualified, reportPath, payload());
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ state: 'queued', revision: publicRevision });
  expect(await count()).toBe(1);
  const second = await sendMutation(restricted, reportPath, payload());
  expect(second.status()).toBe(200);
  expect(await second.json()).toMatchObject({ state: 'hidden', revision: publicRevision });
  expect(await count()).toBe(2);
  expect((await detail(qualified, id)).status()).toBe(404);
  expect(await ledgerSnapshot()).toEqual(openingLedger);
});

test('TF-POST-03 an Admin approval wins against an owner PATCH held in flight', async ({ browser }) => {
  const title = 'Kiểm duyệt lớp đại số tổng hợp';
  await createClass(owner, title);
  const id = await createClass(owner, title);
  const before = await detail(owner, id);
  expect(before.status()).toBe(200);
  expect(await before.json()).toMatchObject({ title, moderation_status: 'pending', feePerSessionMinor: '180000' });
  const admin = await adminSession(browser);
  const moderation = `/api/admin/classes/${id}/moderation`;
  const approval = await admin.page.request.get(moderation, { headers: admin.headers });
  expect(approval.status()).toBe(200);
  const current = await approval.json();
  expect(current).toMatchObject({ moderation_status: 'pending', revision: expect.stringMatching(/^\d+$/) });

  const page = owner.page;
  const mutationPath = `/api/classes/${id}`;
  await page.goto(`/learner/classes/${id}`);
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Lưu nội dung lớp', exact: true }) });
  const staleTitle = 'Tiêu đề cũ đang được lưu từ phiên tổng hợp';
  await form.getByLabel('Tiêu đề lớp', { exact: true }).fill(staleTitle);
  let held = false;
  let release;
  const resume = new Promise(resolve => { release = resolve; });
  const hold = async route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    held = true;
    await resume;
    await route.continue();
  };
  await page.route(`**${mutationPath}`, hold);
  try {
    const result = page.waitForResponse(r => new URL(r.url()).pathname === mutationPath && r.request().method() === 'PATCH');
    await form.getByRole('button', { name: 'Lưu nội dung lớp', exact: true }).click();
    await expect.poll(() => held).toBe(true);
    const decision = await sendMutation(admin, moderation, {
      operationId: randomUUID(), action: 'approve', expectedRevision: current.revision,
      reason: 'Xác nhận nội dung tin lớp theo dữ liệu tổng hợp.',
    });
    expect(decision.status()).toBe(200);
    expect(await decision.json()).toMatchObject({ moderation_status: 'approved' });
    release();
    const rejected = await result;
    expect(rejected.request().postDataJSON()).toMatchObject({ title: staleTitle });
    expect(rejected.status()).toBe(409);
    await expect.soft(page.locator('.learner-class-notice[role="status"]')).toContainText(/tải lại|đã thay đổi/i, { timeout: 3000 });
  } finally {
    release();
    await page.unroute(`**${mutationPath}`, hold);
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(form).toHaveCount(0);
  expect(await (await detail(owner, id)).json()).toMatchObject({ title, status: 'open', moderation_status: 'approved', feePerSessionMinor: '180000' });
  expect((await detail(qualified, id)).status()).toBe(200);
});

test('TF-POST-04 desktop reconciles published and pending class counts and badges and surfaces a source outage', async ({ browser }) => {
  const title = 'Đối chiếu lớp đại số tổng hợp';
  const approved = await createClass(owner, title);
  const pending = await createClass(owner, title);
  const admin = await adminSession(browser);
  const ownerPage = owner.page, tutorPage = qualified.page, adminPage = admin.page;
  await ownerPage.goto('/learner/my-classes');
  const ownerCard = id => ownerPage.locator('.learner-owned-card').filter({ has: ownerPage.locator(`a[href="/learner/classes/${id}"]`) });
  const count = ownerPage.locator('.learner-classes-stat-card').filter({ hasText: 'Đang tìm / Chờ phản hồi' }).locator('strong');
  await expect(count).toHaveText('2');
  const expected = [
    { id: approved, state: 'approved', ownerBadge: /Đã duyệt|Đã công bố/, adminBadge: 'Đã duyệt' },
    { id: pending, state: 'pending', ownerBadge: /Chờ (?:kiểm duyệt|duyệt|xét duyệt)/, adminBadge: 'Chờ xử lý' },
  ];
  for (const row of expected) {
    await expect(ownerCard(row.id)).toContainText('Chưa chốt gia sư');
    await expect.soft(ownerCard(row.id)).toContainText(row.ownerBadge, { timeout: 3000 });
    await ownerCard(row.id).getByRole('link', { name: 'Xem chi tiết lớp' }).click();
    await expect(ownerPage).toHaveURL(url => url.pathname === `/learner/classes/${row.id}`);
    await expect(ownerPage.getByRole('heading', { name: 'Lớp đang chờ chọn gia sư' })).toBeVisible();
    await expect(ownerPage.locator('.session-milestone-node')).toHaveCount(0);
    await expect.soft(ownerPage.locator('.learner-class-detail-identity')).toContainText(row.ownerBadge, { timeout: 3000 });
    expect(await (await detail(owner, row.id)).json()).toMatchObject({ id: row.id, status: 'open', moderation_status: row.state });
    await ownerPage.goto('/learner/my-classes');
  }

  await tutorPage.goto('/tutor/find-students');
  await expect(await findClass(tutorPage, title, approved)).toBeVisible();
  await expect(tutorPage.getByRole('article').filter({ hasText: pending })).toHaveCount(0);
  expect((await detail(qualified, pending)).status()).toBe(404);

  const listPath = '/api/admin/classes';
  const data = adminPage.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === listPath);
  await adminPage.goto('/admin/classes');
  const adminReply = await data;
  expect(adminReply.status()).toBe(200);
  const { data: rows } = await adminReply.json();
  expect(rows.filter(row => row.status === 'open').map(row => row.id).sort()).toEqual([approved, pending].sort());
  for (const row of expected) {
    expect(rows.find(item => item.id === row.id)).toMatchObject({ status: 'open', moderation_status: row.state });
    await expect(adminPage.getByRole('row').filter({ has: adminPage.getByText(row.adminBadge, { exact: true }) }).filter({ hasText: title })).toHaveCount(1);
  }

  const emptySource = async route => {
    const request = route.request();
    if (request.method() !== 'GET' || new URL(request.url()).pathname !== listPath) return route.fallback();
    await route.fulfill({ status: 500, json: { statusCode: 500, requestId: 'fixture-s2-post-admin-source' } });
  };
  await adminPage.route('**/api/admin/classes?*', emptySource);
  await adminPage.reload();
  await expect(adminPage.getByRole('alert')).toContainText('fixture-s2-post-admin-source');
  await expect(adminPage.getByRole('row').filter({ hasText: title })).toHaveCount(0);
  await adminPage.unroute('**/api/admin/classes?*', emptySource);
  await adminPage.reload();
  await expect(adminPage.getByRole('row').filter({ hasText: title })).toHaveCount(2);
});
