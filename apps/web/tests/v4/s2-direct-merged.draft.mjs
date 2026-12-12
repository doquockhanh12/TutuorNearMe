import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const api = '/api/requests';
const title = 'Luyện giải phương trình trực tuyến';
const fee = '180000';
const contexts = [];
let live, browser, learner, other, tutor, otherTutor, offeringId, slotId;

async function open(role, name, phone) {
  const account = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/requests' : '/requests');
  await expect(page.getByRole('main')).toBeVisible();
  return { ...account, page, headers };
}

const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
async function mutations(actor) {
  const token = await read(actor, '/api/auth/csrf/session');
  expect(token.status()).toBe(200);
  const { csrfToken } = await token.json();
  return (path, data, extraHeaders = {}) => actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken, ...extraHeaders }, data,
  });
}

function direct(goal) {
  return { operationId: randomUUID(), offeringId, scheduleSlotIds: [slotId], format: 'online', goal };
}

async function create(actor, goal) {
  const post = await mutations(actor);
  const response = await post(api, direct(goal));
  expect(response.status(), response.ok() ? 'direct request created' : (await response.json()).code).toBe(201);
  const value = await response.json();
  expect(value).toMatchObject({ status: 'pending', feePerSessionMinor: fee, currency: 'VND' });
  return value.id;
}

async function assertNotBooked(id) {
  const db = live.profile.operator;
  const { rows } = await db.query(`SELECT
    (SELECT count(*)::int FROM public.lessons WHERE request_id=$1) AS lessons,
    (SELECT count(*)::int FROM tnm_private.request_tuition_reservations WHERE request_id=$1) AS reservations,
    (SELECT count(*)::int FROM public.ledger_transactions WHERE reference_id=$1) AS ledger`, [id]);
  expect(rows).toEqual([{ lessons: 0, reservations: 0, ledger: 0 }]);
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Direct request fixture denied an outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  learner = await open('learner', 'Học viên gửi yêu cầu trực tiếp', 447);
  other = await open('learner', 'Học viên ngoài yêu cầu', 448);
  tutor = await open('tutor', 'Gia sư nhận yêu cầu trực tiếp', 449);
  otherTutor = await open('tutor', 'Gia sư ngoài yêu cầu', 450);
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])', [[learner.id, other.id, tutor.id, otherTutor.id]]);
  const { rows: [discipline] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ('Đại số yêu cầu học','s2-direct-request','academic') RETURNING id",
  );
  const { rows: [level] } = await db.query("INSERT INTO public.education_levels(name,code) VALUES ('Cấp học yêu cầu','S2_DIRECT') RETURNING id");
  offeringId = randomUUID();
  slotId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,$4,'Nội dung tổng hợp của yêu cầu học trực tiếp.',45,'active')`, [offeringId, tutor.tutorId, discipline.id, title]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offeringId]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, level.id]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,$2,3,'18:00','Asia/Ho_Chi_Minh',1)`, [slotId, offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});

test('API-109 API-110 return the same pending request for both participants, validate queries and isolate the outsider', { timeout: 35_000 }, async () => {
  const goal = 'Ôn lại bài toán tổng hợp trong danh sách yêu cầu.';
  const id = await create(learner, goal);
  const path = api + '/' + id;
  for (const target of [api, path]) expect((await nativeFetch(new URL(target, live.origin))).status).toBe(401);
  const filter = new URLSearchParams({ q: goal, page: '1', limit: '1', sort: 'updated_at', order: 'asc', status: 'pending', completion: 'incomplete' });
  for (const actor of [learner, tutor]) {
    const response = await read(actor, api + '?' + filter);
    expect(response.status()).toBe(200);
    expect(response.headers()).toMatchObject({ 'cache-control': 'private, no-store', 'content-type': expect.stringMatching(/^application\/json/) });
    const result = await response.json();
    expect(result).toMatchObject({ data: [{ id, goal, offering_id: offeringId, source_type: 'direct', currency: 'VND', fee_per_session_minor: fee,
      status: 'pending', funding: { fundingStatus: 'unfunded', consentStatus: 'awaiting_tutor' } }], meta: { page: 1, limit: 1, hasMore: false } });
    const detail = await read(actor, path);
    expect(detail.status()).toBe(200);
    expect(await detail.json()).toEqual(result.data[0]);
    expect(JSON.stringify(result.data[0])).not.toMatch(/address_id|address_line|phone_e164|meeting_url|email|auth_user_id/);
  }
  expect((await read(other, path)).status()).toBe(404);
  expect((await read(otherTutor, path)).status()).toBe(404);
  expect((await read(other, api + '/' + randomUUID())).status()).toBe(404);
  expect((await (await read(other, api + '?' + filter)).json()).data).toEqual([]);
  for (const invalid of ['page=0', 'limit=51', 'sort=arbitrary', 'order=newest', 'completion=all', 'status=deleted',
    'from=2026-02-31T00:00:00Z', 'from=2026-12-08T00:00:00Z&to=2026-12-07T00:00:00Z', 'learnerId=' + other.id]) {
    expect((await read(learner, api + '?' + invalid)).status()).toBe(400);
  }
  expect((await read(learner, path + '?status=accepted')).status()).toBe(400);
  await assertNotBooked(id);
});

test('API-274 writes one pending request and rejects caller-selected fees, invalid slots and repeat payload changes', { timeout: 35_000 }, async () => {
  const payload = direct('Thực hành một số phép biến đổi tương đương.');
  expect((await nativeFetch(new URL(api, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await learner.page.request.post(api, { headers: { ...learner.headers, Origin: live.origin }, data: payload })).status()).toBe(403);
  expect((await (await mutations(tutor))(api, payload)).status()).toBe(403);
  const foreignContext = await (await mutations(learner))(api, payload, other.headers);
  expect(foreignContext.status()).toBe(409);
  expect(await foreignContext.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  const post = await mutations(learner);
  expect((await post(api, { ...payload, offeringId: randomUUID() })).status()).toBe(404);
  for (const change of [{ operationId: 'invalid' }, { feePerSessionMinor: '1' }, { learnerId: other.id },
    { scheduleSlotIds: [] }, { scheduleSlotIds: [slotId, slotId] }, { format: 'unknown' }]) {
    const response = await post(api, { ...payload, ...change });
    expect(response.status(), (await response.json()).code).toBe(400);
  }
  const reports = await Promise.all([post(api, payload), post(api, payload)]);
  expect(reports.map(response => response.status())).toEqual([201, 201]);
  const [original, replay] = await Promise.all(reports.map(response => response.json()));
  expect(replay).toEqual(original);
  const conflict = await post(api, { ...payload, goal: 'Nội dung khác của cùng thao tác.' });
  expect(conflict.status()).toBe(409);
  const { rows } = await live.profile.operator.query(
    'SELECT id,status,goal FROM public.tutoring_requests WHERE learner_id=$1 AND goal=$2', [learner.id, payload.goal],
  );
  expect(rows).toEqual([{ id: original.id, status: 'pending', goal: payload.goal }]);
  await assertNotBooked(original.id);
});

test('API-275 returns preliminary consent and a deadline without reserving tuition or creating lessons', { timeout: 35_000 }, async () => {
  const id = await create(learner, 'Yêu cầu đối chiếu chấp thuận sơ bộ từ máy chủ.');
  const path = api + '/' + id + '/accept';
  const payload = { operationId: randomUUID() };
  expect((await nativeFetch(new URL(path, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await tutor.page.request.post(path, { headers: { ...tutor.headers, Origin: live.origin }, data: payload })).status()).toBe(403);
  expect((await (await mutations(learner))(path, payload)).status()).toBe(403);
  expect((await (await mutations(otherTutor))(path, payload)).status()).toBe(404);
  const tutorPost = await mutations(tutor);
  for (const invalid of [{}, { operationId: 'invalid' }, { ...payload, paymentConsent: true }]) {
    expect((await tutorPost(path, invalid)).status()).toBe(400);
  }
  expect((await tutorPost(api + '/' + randomUUID() + '/accept', payload)).status()).toBe(404);
  const results = await Promise.all([tutorPost(path, payload), tutorPost(path, payload)]);
  expect(results.map(result => result.status())).toEqual([200, 200]);
  const receipt = await results[0].json();
  expect(await results[1].json()).toEqual(receipt);
  expect(receipt).toMatchObject({ id, status: 'pending', consentStatus: 'approved' });
  expect(Date.parse(receipt.fundingDeadline)).toBeGreaterThan(Date.parse(receipt.fundingRequestedAt));
  expect(Date.parse(receipt.fundingDeadline) - Date.parse(receipt.fundingRequestedAt)).toBeLessThanOrEqual(86_400_000);
  const db = live.profile.operator;
  expect((await db.query('SELECT count(*)::int AS count FROM tnm_private.direct_request_consents WHERE request_id=$1', [id])).rows)
    .toEqual([{ count: 1 }]);
  await assertNotBooked(id);
});

test('API-276 API-278 permit the related actors to end a pending request exactly once', { timeout: 40_000 }, async () => {
  const id = await create(learner, 'Yêu cầu tổng hợp dùng cho hai phản hồi cùng lúc.');
  const cancel = api + '/' + id + '/cancel';
  const reject = api + '/' + id + '/reject';
  const outsider = await mutations(other);
  expect((await outsider(cancel, {})).status()).toBe(404);
  expect((await (await mutations(otherTutor))(reject, {})).status()).toBe(404);
  for (const [actor, path] of [[learner, cancel], [tutor, reject]]) {
    expect((await nativeFetch(new URL(path, live.origin), { method: 'POST' })).status).toBe(401);
    expect((await actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin }, data: {} })).status()).toBe(403);
  }
  const learnerPost = await mutations(learner);
  const tutorPost = await mutations(tutor);
  expect((await learnerPost(reject, {})).status()).toBe(403);
  expect((await tutorPost(cancel, {})).status()).toBe(403);
  expect((await learnerPost(cancel, { status: 'accepted' })).status()).toBe(400);
  expect((await tutorPost(reject, { status: 'accepted' })).status()).toBe(400);
  expect((await tutorPost(api + '/' + randomUUID() + '/reject', {})).status()).toBe(404);
  const candidates = await Promise.all([learnerPost(cancel, {}), tutorPost(reject, {})]);
  expect(candidates.map(result => result.status()).sort()).toEqual([200, 409]);
  const winner = candidates.findIndex(result => result.ok());
  const state = winner === 0 ? 'cancelled' : 'rejected';
  expect(await candidates[winner].json()).toMatchObject({ id, status: state });
  const replay = winner === 0 ? await learnerPost(cancel, {}) : await tutorPost(reject, {});
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ id, status: state });
  expect(await (await read(learner, api + '/' + id)).json()).toMatchObject({ id, status: state });
  await assertNotBooked(id);
});

test('T-API-275-WEB-SYNC sends preliminary consent to the mounted accept action', { timeout: 30_000 }, async () => {
  const id = await create(learner, 'Yêu cầu kiểm nút chấp thuận của gia sư.');
  const { page } = tutor;
  await page.goto('/tutor/requests/' + id);
  const posted = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname.startsWith(api + '/' + id + '/'));
  await page.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true }).click();
  const response = await posted;
  expect(new URL(response.url()).pathname).toBe(api + '/' + id + '/accept');
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual({ operationId: expect.any(String) });
  expect(await response.json()).toMatchObject({ id, status: 'pending', consentStatus: 'approved' });
});

test('TF-REQUEST-01 TF-REQUEST-04 keep payment unavailable until Tutor consent and preserve it after desktop reload', { timeout: 55_000 }, async () => {
  const { page } = learner;
  const goal = 'Mong muốn luyện phương trình này trong bốn tuần.';
  await page.goto('/requests/new?' + new URLSearchParams({ tutor: tutor.tutorId, offering: offeringId }));
  await page.locator('#profile-calendar').getByRole('checkbox', { name: /18:00/ }).check();
  await page.getByLabel(/Mong muốn học tập/).fill(goal);
  const submitting = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === api);
  await page.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }).click();
  const submitted = await submitting;
  expect(submitted.status()).toBe(201);
  expect(submitted.request().postDataJSON()).toEqual({ ...direct(goal), operationId: expect.any(String) });
  const { id } = await submitted.json();
  await expect(page).toHaveURL(url => url.pathname === '/requests/' + id);
  const funding = page.getByRole('region', { name: 'Học phí yêu cầu học' });
  await expect(funding).toBeVisible();
  const pay = funding.getByRole('button', { name: 'Xác nhận giữ toàn bộ học phí', exact: true });
  await expect(pay).toHaveCount(0);
  await expect(funding).toContainText(/chờ gia sư/i);
  await assertNotBooked(id);

  const tutorPage = tutor.page;
  await tutorPage.goto('/tutor/requests/' + id);
  const approve = tutorPage.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true });
  const consenting = tutorPage.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === api + '/' + id + '/accept');
  await approve.click();
  const consented = await consenting;
  expect(consented.status()).toBe(200);
  const { status, consentStatus, fundingDeadline } = await consented.json();
  expect({ status, consentStatus }).toEqual({ status: 'pending', consentStatus: 'approved' });
  expect(Date.parse(fundingDeadline)).toBeGreaterThan(Date.now());
  await expect(tutorPage.getByText('Đã chấp thuận điều kiện · Chờ giữ học phí')).toBeVisible();
  await tutorPage.reload();
  await expect(tutorPage.getByText('Đã chấp thuận điều kiện · Chờ giữ học phí')).toBeVisible();
  await expect(approve).toHaveCount(0);
  await page.reload();
  await expect(pay).toBeDisabled();
  const learnerRequest = await (await read(learner, api + '/' + id)).json();
  expect(learnerRequest).toMatchObject({ status: 'pending', funding: { fundingStatus: 'unfunded', consentStatus: 'approved', fundingDeadline } });
  await assertNotBooked(id);
});

test('TF-REQUEST-04 T-API-276-WEB-SYNC T-API-278-WEB-SYNC show matching terminal decisions after reload on both desktop roles', { timeout: 55_000 }, async () => {
  for (const [actor, action, label, state] of [
    [learner, 'cancel', 'Hủy yêu cầu', 'cancelled'],
    [tutor, 'reject', 'Từ chối', 'rejected'],
  ]) {
    const id = await create(learner, 'Yêu cầu kiểm phản hồi trên hai tài khoản ' + action);
    const { page } = actor;
    const ownPath = (actor === tutor ? '/tutor' : '') + '/requests/' + id;
    await page.goto(ownPath);
    const next = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === api + '/' + id + '/' + action);
    const button = page.getByRole('button', { name: label, exact: true });
    await button.click();
    expect((await next).status()).toBe(200);
    await expect(button).toHaveCount(0);
    const badge = state === 'cancelled' ? 'Đã hủy' : 'Đã từ chối';
    for (const [participant, prefix] of [[learner, ''], [tutor, '/tutor']]) {
      const expected = await read(participant, api + '/' + id);
      expect(expected.status()).toBe(200);
      expect(await expected.json()).toMatchObject({ id, status: state, funding: { fundingStatus: 'unfunded' } });
      const peer = participant.page;
      const target = prefix + '/requests/' + id;
      if (new URL(peer.url()).pathname !== target) await peer.goto(target);
      const fresh = peer.waitForResponse(response => response.request().method() === 'GET'
        && new URL(response.url()).pathname === api + '/' + id);
      await peer.reload();
      expect((await fresh).status()).toBe(200);
      const main = peer.getByRole('main');
      await expect(main.getByText(badge, { exact: true }).first()).toBeVisible();
      for (const name of ['Chấp thuận điều kiện', 'Từ chối', 'Hủy yêu cầu', 'Xác nhận giữ toàn bộ học phí']) {
        await expect(main.getByRole('button', { name, exact: true })).toHaveCount(0);
      }
    }
    const funding = learner.page.getByRole('region', { name: 'Học phí yêu cầu học' });
    await expect(funding.getByRole('heading', { name: 'Chưa thanh toán' })).toBeVisible();
    await assertNotBooked(id);
  }
});

test('T-API-109-WEB-LIVE and T-API-110-WEB-LIVE distinguish source errors from missing data and recover in place', { timeout: 45_000 }, async () => {
  const id = await create(learner, 'Yêu cầu dùng để kiểm lỗi đọc và thử lại.');
  for (const [actor, pagePath, apiPath, missing] of [
    [tutor, '/tutor/requests', api, /Không có yêu cầu học nào/],
    [learner, '/requests', api, /Chưa có lớp hoặc yêu cầu trong nhóm này/],
    [tutor, '/tutor/requests/' + id, api + '/' + id, /Không tìm thấy yêu cầu/],
    [learner, '/requests/'+ id, api + '/' + id, /Không tìm thấy yêu cầu/],
  ]) {
    const { page } = actor;
    const marker = 's2-request-read-fixture';
    const requestPath = url => url.pathname === apiPath;
    const failedRead = route => route.fulfill({
      status: 500, headers: { 'x-request-id': marker }, json: { message: 'Không tải được yêu cầu.' },
    });
    await page.route(requestPath, failedRead);
    await page.goto(pagePath);
    const main = page.getByRole('main');
    await expect(main.getByRole('alert').filter({ hasText: marker }), pagePath).toBeVisible();
    await expect(main.getByText(missing)).toHaveCount(0);
    await page.unroute(requestPath, failedRead);
    const retried = page.waitForResponse(response => new URL(response.url()).pathname === apiPath && response.status() === 200);
    await main.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await retried;
    await expect(main.getByRole('alert').filter({ hasText: marker })).toHaveCount(0);
  }
});


test('WEB-041 WEB-042 WEB-043 WEB-062 WEB-063 native desktop routes preserve role and content on reload', { timeout: 90000 }, async () => {
  const id = await create(learner, 'Yêu cầu tổng hợp để kiểm năm tuyến desktop.');
  const detail = `${api}/${id}`;
  const newRequestQuery = new URLSearchParams({ tutor: tutor.tutorId, offering: offeringId });
  const offering = `/api/tutors/${tutor.tutorId}/offerings/${offeringId}`;
  const cases = [
    { id: 'WEB-041', actor: learner, denied: tutor, deniedPath: '/tutor/dashboard', path: '/requests', source: api,
      view: main => main.locator(`a[href="/requests/${id}"]`).first() },
    { id: 'WEB-042', actor: learner, denied: tutor, deniedPath: '/tutor/dashboard', path: `/requests/${id}`, source: detail,
      view: main => main.getByRole('region', { name: 'Học phí yêu cầu học' }) },
    { id: 'WEB-043', actor: learner, denied: tutor, deniedPath: '/tutor/dashboard', path: `/requests/new?${newRequestQuery}`, source: offering,
      view: main => main.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }),
      destination: `/tutors/${tutor.tutorId}?${newRequestQuery}#profile-request` },
    { id: 'WEB-062', actor: tutor, denied: learner, deniedPath: '/learner/search', path: '/tutor/requests', source: api,
      view: main => main.locator(`a[href="/tutor/requests/${id}"]`) },
    { id: 'WEB-063', actor: tutor, denied: learner, deniedPath: '/learner/search', path: `/tutor/requests/${id}`, source: detail,
      view: main => main.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true }) },
  ];
  const guestContext = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(guestContext);
  await guestContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const guest = await guestContext.newPage();

  for (const route of cases) {
    const { page } = route.actor;
    const main = page.getByRole('main');
    const errors = [];
    const jsError = error => errors.push(error.message);
    const consoleError = message => { if (message.type() === 'error') errors.push(message.text()); };
    const matchedRead = response => response.request().method() === 'GET'
      && new URL(response.url()).pathname === route.source && response.status() === 200;
    page.on('pageerror', jsError);
    page.on('console', consoleError);
    try {
      for (const openPage of [() => page.goto(route.path), () => page.reload()]) {
        const successfulRead = page.waitForResponse(matchedRead, { timeout: 10000 });
        await openPage();
        await successfulRead;
        await expect(page).toHaveURL(live.origin + (route.destination || route.path));
        await expect(route.view(main)).toBeVisible();
        await expect(main.getByRole('alert')).toHaveCount(0);
        const geometry = await page.evaluate(() => ({
          width: window.innerWidth, height: window.innerHeight,
          overflowing: document.documentElement.scrollWidth > window.innerWidth,
        }));
        expect(geometry).toEqual({ width: 1440, height: 900, overflowing: false });
      }
      expect(errors).toEqual([]);
    } finally {
      page.off('pageerror', jsError);
      page.off('console', consoleError);
    }

    await guest.goto(route.path);
    await expect(guest).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === route.path);
    await expect(guest.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
    await expect(route.view(guest.getByRole('main'))).toHaveCount(0);

    const deniedPage = route.denied.page;
    await deniedPage.goto(route.path);
    await expect(deniedPage).toHaveURL(url => url.pathname === route.deniedPath);
    await expect(route.view(deniedPage.getByRole('main'))).toHaveCount(0);
    console.log(`${route.id} desktop PASS: native GET, route, F5, layout, console, guest, wrong role`);
  }
});

test('TF-REQUEST-02 rejects late Tutor consent over real HTTP while retaining the pending request and zero obligations', { timeout: 30000 }, async () => {
  const id = await create(learner, 'Yêu cầu tổng hợp đã qua hạn phản hồi của gia sư.');
  const path = `${api}/${id}`;
  const db = live.profile.operator;
  const { rows: [{ consent_cutoff: cutoff }] } = await db.query(`
    UPDATE public.tutoring_requests SET created_at = clock_timestamp() - interval '25 hours'
    WHERE id=$1 RETURNING created_at + interval '24 hours' AS consent_cutoff`, [id]);
  const before = await (await read(learner, path)).json();
  expect(before).toMatchObject({ id, status: 'pending', funding: { consentStatus: 'awaiting_tutor', fundingStatus: 'unfunded' } });
  expect(Date.parse(before.funding.consentDeadline)).toBe(cutoff.getTime());
  const tutorPost = await mutations(tutor);
  const late = await tutorPost(`${path}/accept`, { operationId: randomUUID() });
  expect(late.status()).toBe(409);
  const error = await late.json();
  expect(error).toMatchObject({ statusCode: 409, code: 'CONSENT_DEADLINE_EXPIRED', message: expect.any(String), requestId: expect.any(String) });
  expect(late.headers()['x-request-id']).toBe(error.requestId);
  expect(Object.keys(error).sort()).toEqual(['code', 'error', 'message', 'requestId', 'statusCode']);
  for (const participant of [learner, tutor]) expect(await (await read(participant, path)).json()).toEqual(before);
  expect((await db.query('SELECT request_id FROM tnm_private.direct_request_consents WHERE request_id=$1', [id])).rows).toHaveLength(0);
  await assertNotBooked(id);
});

test('TF-REQUEST-03 concurrently consents and cancels, then replays without reopening or booking', { timeout: 30000 }, async () => {
  const id = await create(learner, 'Yêu cầu tổng hợp để kiểm tra chấp thuận và hủy đồng thời.');
  const path = `${api}/${id}`;
  const operation = { operationId: randomUUID() };
  const learnerPost = await mutations(learner);
  const tutorPost = await mutations(tutor);
  const [consent, cancel] = await Promise.all([tutorPost(`${path}/accept`, operation), learnerPost(`${path}/cancel`, {})]);
  expect(cancel.status()).toBe(200);
  expect(await cancel.json()).toMatchObject({ id, status: 'cancelled' });
  const consentBody = await consent.json();
  if (consent.ok()) {
    expect(consent.status()).toBe(200);
    expect(consentBody).toMatchObject({ id, status: 'pending', consentStatus: 'approved' });
  } else {
    expect(consent.status()).toBe(409);
    expect(consentBody).toMatchObject({ code: 'INVALID_REQUEST_STATE' });
  }
  const receiptCount = async () => (await live.profile.operator.query(
    'SELECT operation_id FROM tnm_private.direct_request_consents WHERE request_id=$1', [id],
  )).rows;
  const expectedReceipts = consent.ok() ? [{ operation_id: operation.operationId }] : [];
  const permanent = await (await read(learner, path)).json();
  expect(permanent).toMatchObject({ id, status: 'cancelled', funding: { fundingStatus: 'unfunded' } });
  expect(await receiptCount()).toEqual(expectedReceipts);
  await assertNotBooked(id);
  const replay = await tutorPost(`${path}/accept`, operation);
  expect(replay.status()).toBe(consent.status());
  const replayBody = await replay.json();
  if (consent.ok()) expect(replayBody).toEqual(consentBody);
  else expect(replayBody).toMatchObject({ code: consentBody.code });
  for (const participant of [learner, tutor]) expect(await (await read(participant, path)).json()).toEqual(permanent);
  expect(await receiptCount()).toEqual(expectedReceipts);
  await assertNotBooked(id);
});
