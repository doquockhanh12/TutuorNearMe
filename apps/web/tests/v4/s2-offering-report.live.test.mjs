import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const originalFetch = globalThis.fetch;
const viewport = { width: 1440, height: 900 };
const disciplineId = randomUUID();
const levelId = randomUUID();
const title = 'Lớp giải toán qua ví dụ thực hành';
const description = 'Các bài tập và khung giờ ôn tập đã công bố.';
const contexts = [];
let live, browser, owner, first, second, target, separate;

async function openSession(account, role, entry) {
  const context = await browser.newContext({ baseURL: live.origin, viewport, serviceWorkers: 'block', reducedMotion: 'reduce' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, entry);
  await expect(page.getByRole('main')).toBeVisible();
  return { ...account, page, headers };
}

async function refreshCsrf(actor) {
  const response = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  actor.mutationHeaders = { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken };
}

async function seedOffering(db, name, status) {
  const id = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES ($1,$2,$3,$4,$5,45,$6)`, [id, owner.tutorId, disciplineId, name, description, status]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [id]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [id, levelId]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [id]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,1,'18:00','Asia/Ho_Chi_Minh',1)`, [id]);
    const { rows: [row] } = await db.query('SELECT public_content_revision::text AS revision FROM public.tutor_offerings WHERE id=$1', [id]);
    await db.query('COMMIT');
    return { id, revision: row.revision };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

const detailPath = (offeringId, tutorId = owner.tutorId) => `/api/tutors/${tutorId}/offerings/${offeringId}`;
const reportPath = (offeringId, tutorId) => detailPath(offeringId, tutorId) + '/reports';
const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
const submit = (actor, path, data) => actor.page.request.post(path, { headers: actor.mutationHeaders, data });

before(async () => {
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('S2 Offering fixture denied outbound request');
    return originalFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await chromium.launch();
  const db = live.profile.operator;
  await seedPolicies(db);
  owner = await seedAccount(db, 'tutor', 'Gia sư lớp học tổng hợp', '342');
  const a = await seedAccount(db, 'learner', 'Người học gửi báo cáo lớp', '343');
  const b = await seedAccount(db, 'learner', 'Người học báo cáo độc lập', '344');
  await db.query("INSERT INTO public.disciplines(id,slug,name,level_scheme) VALUES($1,'s2-offering-report','Toán báo cáo kiểm thử','academic')", [disciplineId]);
  await db.query("INSERT INTO public.education_levels(id,code,name,is_active) VALUES($1,'s2-offering-report','Cấp học tổng hợp',true)", [levelId]);
  target = await seedOffering(db, title, 'active');
  separate = await seedOffering(db, 'Lớp khác dùng để kiểm phạm vi báo cáo', 'draft');
  owner = await openSession(owner, 'tutor', '/tutor/dashboard');
  first = await openSession(a, 'learner', '/learner/search');
  second = await openSession(b, 'learner', '/learner/search');
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = originalFetch; }
    }
  }
});

test('T-API-284-AUTH-CSRF T-API-284-DTO-400 T-API-284-SCOPE-OWN requires a current authorized public Offering', { timeout: 30_000 }, async () => {
  const path = reportPath(target.id);
  const body = { expectedRevision: target.revision, operationId: randomUUID() };
  expect((await originalFetch(new URL(path, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await first.page.request.post(path, { headers: { ...first.headers, Origin: live.origin }, data: body })).status()).toBe(403);
  await refreshCsrf(owner);
  expect((await submit(owner, path, body)).status()).toBe(403);
  await refreshCsrf(first);
  for (const invalid of [{}, { ...body, expectedRevision: 1 }, { ...body, expectedRevision: '0' },
    { ...body, operationId: 'invalid' }, { ...body, offeringId: target.id }]) {
    const response = await submit(first, path, invalid);
    expect(response.status(), (await response.json()).code).toBe(400);
  }
  expect((await submit(first, reportPath(target.id, randomUUID()), body)).status()).toBe(404);
  expect((await submit(first, reportPath(randomUUID()), body)).status()).toBe(404);
  expect((await submit(first, reportPath(separate.id), { ...body, expectedRevision: separate.revision })).status()).toBe(404);
  const stale = (BigInt(target.revision) + 1n).toString();
  expect((await submit(first, path, { ...body, expectedRevision: stale })).status()).toBe(409);
  const db = live.profile.operator;
  const { rows } = await db.query('SELECT offering_id FROM tnm_private.offering_revision_reports WHERE offering_id IN ($1,$2)', [target.id, separate.id]);
  expect(rows).toEqual([]);
});

test('T-API-284-MUTATION T-API-284-RACE-STATE leaves one report per actor and removes the hidden revision from discovery', { timeout: 45_000 }, async () => {
  const db = live.profile.operator;
  const offering = await seedOffering(db, 'Lớp chỉ dùng cho báo cáo đồng thời', 'active');
  const path = reportPath(offering.id);
  const input = { expectedRevision: offering.revision, operationId: randomUUID() };
  await refreshCsrf(first);
  const repeats = await Promise.all([submit(first, path, input), submit(first, path, input)]);
  const receipt = { offeringId: offering.id, revision: offering.revision, state: 'queued' };
  for (const replay of repeats) {
    expect(replay.status(), replay.ok() ? 'successful report' : (await replay.json()).code).toBe(200);
    expect(replay.headers()['cache-control']).toBe('private, no-store');
    expect(await replay.json()).toEqual(receipt);
  }
  const newOperation = await submit(first, path, { ...input, operationId: randomUUID() });
  expect(newOperation.status()).toBe(200);
  expect(await newOperation.json()).toEqual(receipt);
  expect((await read(first, detailPath(offering.id))).status()).toBe(200);
  const independent = { ...input, operationId: randomUUID() };
  await refreshCsrf(second);
  const next = await submit(second, path, independent);
  expect(next.status(), next.ok() ? 'independent report' : (await next.json()).code).toBe(200);
  expect(await next.json()).toEqual({ ...receipt, state: 'hidden' });
  const firstRetry = await submit(first, path, input);
  expect(firstRetry.status()).toBe(200);
  expect(await firstRetry.json()).toEqual(receipt);
  const secondRetry = await submit(second, path, independent);
  expect(secondRetry.status()).toBe(200);
  expect(await secondRetry.json()).toEqual({ ...receipt, state: 'hidden' });
  expect((await read(first, detailPath(offering.id))).status()).toBe(404);
  expect((await read(first, detailPath(target.id))).status()).toBe(200);
  const discovery = await read(first, '/api/tutors?limit=50');
  expect(discovery.status()).toBe(200);
  const data = JSON.stringify((await discovery.json()).data);
  expect(data).toContain(target.id);
  expect(data).not.toContain(offering.id);
  const { rows } = await db.query(`SELECT actor_id,public_revision::text AS revision,reported_description,result_state
    FROM tnm_private.offering_revision_reports WHERE offering_id=$1 ORDER BY reported_at`, [offering.id]);
  expect(rows).toEqual([first, second].map((actor, index) => ({
    actor_id: actor.id, revision: offering.revision, reported_description: description, result_state: index ? 'hidden' : 'queued',
  })));
});

test('T-API-284-WEB-SYNC reports exactly the revision displayed, recovers after a source error and reacts to hiding', { timeout: 60_000 }, async () => {
  const url = `/tutors/${owner.tutorId}?offering=${target.id}`;
  const path = reportPath(target.id);
  const observeReport = page => page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST');
  const firstPage = first.page;
  const secondPage = second.page;
  await Promise.all([firstPage.goto(url), secondPage.goto(url)]);
  const displayedOffering = page => page.getByRole('combobox', { name: 'Lớp học gia sư công bố' });
  for (const page of [firstPage, secondPage]) {
    await expect(displayedOffering(page)).toHaveValue(target.id);
    await expect(page.getByText(description, { exact: true })).toBeVisible();
  }
  const openReport = page => page.getByRole('button', { name: 'Báo cáo lớp gia sư', exact: true }).click();
  const confirm = page => page.getByRole('dialog', { name: 'Báo cáo lớp gia sư' }).getByRole('button', { name: 'Gửi báo cáo', exact: true });
  const routeError = route => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, headers: { 'x-request-id': 's2-offering-report-fixture' }, json: { message: 'Tạm thời chưa thể gửi báo cáo.' } })
    : route.continue();
  await firstPage.route('**' + path, routeError, { times: 1 });
  await openReport(firstPage);
  const failure = observeReport(firstPage);
  await confirm(firstPage).click();
  const failed = await failure;
  expect(failed.status()).toBe(500);
  const firstBody = failed.request().postDataJSON();
  expect(firstBody).toEqual({ expectedRevision: target.revision, operationId: expect.any(String) });
  await expect(firstPage.getByRole('alert')).toContainText('s2-offering-report-fixture');
  const submitted = observeReport(firstPage);
  await confirm(firstPage).click();
  const queued = await submitted;
  expect(queued.status()).toBe(200);
  expect(queued.request().postDataJSON()).toEqual(firstBody);
  expect(await queued.json()).toMatchObject({ state: 'queued' });
  await expect(firstPage.getByRole('status').filter({ hasText: 'Đã gửi báo cáo' })).toBeVisible();
  const originalDocument = await secondPage.evaluate(() => performance.timeOrigin);
  await openReport(secondPage);
  const moderation = observeReport(secondPage);
  await confirm(secondPage).click();
  const hidden = await moderation;
  expect(hidden.status()).toBe(200);
  expect(hidden.request().postDataJSON()).toMatchObject({ expectedRevision: target.revision });
  expect(await hidden.json()).toMatchObject({ state: 'hidden' });
  await expect(secondPage.getByText('Lớp gia sư đang tạm ẩn để kiểm duyệt.')).toBeVisible();
  await expect(displayedOffering(secondPage)).toHaveCount(0);
  expect(await secondPage.evaluate(() => performance.timeOrigin)).toBe(originalDocument);
});
