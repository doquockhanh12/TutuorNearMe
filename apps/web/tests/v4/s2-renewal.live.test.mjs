import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const api = '/api/renewal-proposals';
const week = 7 * 86400000;
const fee = '175000';
const originalFee = '180000';
const duration = 45 * 60000;
const nativeFetch = globalThis.fetch;
const contexts = [];
let live, browser, learner, tutor, outsider, original, rateStart, homeCourse;

async function login(actor, role) {
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, actor, role, role === 'tutor' ? '/tutor/requests' : '/requests');
  return { ...actor, page, headers };
}

const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
async function writer(actor) {
  const response = await read(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  const headers = { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken };
  return (path, data) => actor.page.request.post(path, { headers, data });
}

const sessionsFrom = start => Array.from({ length: 4 }, (_, index) => {
  const startsAt = start + week * index;
  return { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(startsAt + duration).toISOString() };
});
const proposalFor = start => ({ operationId: randomUUID(), feePerSessionMinor: fee, format: 'online', sessions: sessionsFrom(start) });
const createPath = (requestId = original) => `/api/requests/${requestId}/renewal-proposals`;

async function setupOriginal(db, { format = 'online', addressId } = {}) {
  const offering = randomUUID();
  const weekday = format === 'online' ? 2 : 4;
  const { rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES('Toán gia hạn',$1,'academic') RETURNING id", [`s2-renewal-${format}`],
  );
  const { rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES('Cấp học gia hạn',$1) RETURNING id", [`S2_RENEWAL_${format.toUpperCase()}`],
  );
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,'Gói học cho lớp gia hạn','Nội dung lớp học tổng hợp cho chu kỳ mới.',45,'active')`, [offering, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offering]);
    await db.query('INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,$2)', [offering, format]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offering, levelId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,$2,'17:00','Asia/Ho_Chi_Minh',1)`, [offering, weekday]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING', [[learner.id, tutor.id]]);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [learner.id]);
  const deposit = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [learner.id, deposit, 's2-renewal-fixture-' + deposit]);

  const learn = await writer(learner);
  const teach = await writer(tutor);
  const response = await learn('/api/classes', {
    operationId: randomUUID(), title: 'Lớp học trước khi đề xuất gia hạn', disciplineId, educationLevelIds: [levelId], format,
    ...(addressId ? { addressId } : {}),
    feePerSessionMinor: originalFee, sessionMinutes: 45, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday, startsAt: '17:00' }] },
    learningGoal: 'Luyện tập phương pháp giải phương trình trong lớp tổng hợp.',
  });
  expect(response.status(), response.ok() ? 'original class post' : (await response.json()).code).toBe(201);
  const classPost = await response.json();
  const applications = `/api/classes/${classPost.id}/applications`;
  const application = await teach(applications, { operationId: randomUUID(), offeringId: offering });
  expect(application.status(), application.ok() ? 'application' : (await application.json()).code).toBe(201);
  const { id } = await application.json();
  const matched = await learn(`${applications}/${id}/accept`, { operationId: randomUUID(), paymentConsent: true });
  expect(matched.status(), matched.ok() ? 'application acceptance' : (await matched.json()).code).toBe(200);
  const { requestId } = await matched.json();
  const cycle = () => db.query(`SELECT tnm_private.class_renewal_cycle_end($1) AS ends_at`, [requestId]);
  await expect.poll(async () => (await cycle()).rows[0].ends_at, { timeout: 25000 }).toBeInstanceOf(Date);
  return { requestId, firstRenewalStart: (await cycle()).rows[0].ends_at.getTime() + week };
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Renewal fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  const learn = await seedAccount(db, 'learner', 'Học viên đề xuất chu kỳ mới', 611);
  const teach = await seedAccount(db, 'tutor', 'Gia sư nhận đề xuất chu kỳ mới', 612);
  const next = await seedAccount(db, 'learner', 'Học viên ngoài lớp gia hạn', 613);
  [learner, tutor, outsider] = await Promise.all([login(learn, 'learner'), login(teach, 'tutor'), login(next, 'learner')]);
  const course = await setupOriginal(db);
  original = course.requestId;
  rateStart = course.firstRenewalStart;
}, { timeout: 110000 });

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

async function successful(response, status) {
  const body = await response.json();
  expect(response.status(), body.code).toBe(status);
  expect(response.headers()).toMatchObject({ 'cache-control': 'private, no-store', 'content-type': expect.stringMatching(/^application\/json/) });
  return body;
}

async function assertNoNewObligation(proposalId, requestId = null) {
  const { rows } = await live.profile.operator.query(`SELECT
    (SELECT count(*)::int FROM public.tutoring_requests WHERE renewal_proposal_id=$1) AS requests,
    (SELECT count(*)::int FROM public.lessons WHERE request_id=$2) AS lessons,
    (SELECT count(*)::int FROM tnm_private.request_tuition_reservations WHERE request_id=$2) AS reserves,
    (SELECT count(*)::int FROM public.ledger_transactions WHERE reference_id IN ($1,$2)) AS ledger`, [proposalId, requestId]);
  expect(rows).toEqual([{ requests: requestId ? 1 : 0, lessons: 0, reserves: 0, ledger: 0 }]);
}

test('API-107/108/273/279 real renewal list, projected terms, guards and replay retain one unfunded request', { timeout: 35000 }, async () => {
  const create = await writer(learner);
  const respond = await writer(tutor);
  const trespass = await writer(outsider);
  const path = createPath();
  const payload = proposalFor(rateStart);
  expect((await nativeFetch(new URL(path, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await learner.page.request.post(path, { headers: { ...learner.headers, Origin: live.origin }, data: payload })).status()).toBe(403);
  expect((await trespass(path, payload)).status()).toBe(404);
  for (const change of [{ feePerSessionMinor: '1.50' }, { sessions: payload.sessions.slice(0, 3) }, { unexpected: true }]) {
    expect((await create(path, { ...payload, ...change })).status()).toBe(400);
  }
  const first = await Promise.all([create(path, payload), create(path, payload)]);
  const proposal = await successful(first[0], 201);
  expect(await successful(first[1], 201)).toEqual(proposal);
  const { proposalId } = proposal;
  const detail = `${api}/${proposalId}`;
  expect(proposal).toMatchObject({ proposalId: expect.any(String), originalRequestId: original, proposerRole: 'learner', responderRole: 'tutor',
    status: 'pending', requestId: null, acceptedAt: null, fundingDeadline: null, fundingStatus: 'unavailable', classCreated: false,
    terms: { feePerSessionMinor: fee, format: 'online', sessions: payload.sessions },
    originalTerms: { feePerSessionMinor: originalFee, currency: 'VND' },
  });
  expect(Date.parse(proposal.consentDeadline) - Date.parse(proposal.notifiedAt)).toBe(86400000);
  expect((await create(path, { ...payload, feePerSessionMinor: '176000' })).status()).toBe(409);
  for (const target of [api, detail]) expect((await nativeFetch(new URL(target, live.origin))).status).toBe(401);
  for (const actor of [learner, tutor]) {
    expect(await successful(await read(actor, api), 200)).toEqual([proposal]);
    expect(await successful(await read(actor, detail), 200)).toEqual(proposal);
  }
  expect(await successful(await read(outsider, api), 200)).toEqual([]);
  expect((await read(outsider, detail)).status()).toBe(404);
  expect((await read(learner, `${api}/${randomUUID()}`)).status()).toBe(404);
  await assertNoNewObligation(proposalId);
  const decision = { operationId: randomUUID() };
  const accept = `${detail}/accept`;
  expect((await nativeFetch(new URL(accept, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await tutor.page.request.post(accept, { headers: { ...tutor.headers, Origin: live.origin }, data: decision })).status()).toBe(403);
  expect((await trespass(accept, decision)).status()).toBe(404);
  expect((await create(accept, decision)).status()).toBe(404);
  expect((await respond(accept, { ...decision, feePerSessionMinor: '178000' })).status()).toBe(400);
  const replies = await Promise.all([respond(accept, decision), respond(accept, decision)]);
  const accepted = await successful(replies[0], 200);
  expect(await successful(replies[1], 200)).toEqual(accepted);
  expect(accepted).toMatchObject({ proposalId, requestId: expect.any(String), status: 'counterparty_consented',
    acceptedAt: expect.any(String), fundingDeadline: expect.any(String), fundingStatus: 'unfunded', classCreated: false, terms: proposal.terms });
  expect((await respond(accept, { operationId: randomUUID() })).status()).toBe(409);
  expect(await successful(await read(learner, detail), 200)).toEqual(accepted);
  await assertNoNewObligation(proposalId, accepted.requestId);
  const { rows } = await live.profile.operator.query(`SELECT status,source_type,offering_id,fee_per_session_minor::text
    FROM public.tutoring_requests WHERE id=$1`, [accepted.requestId]);
  expect(rows).toEqual([{ status: 'pending', source_type: 'renewal', offering_id: null, fee_per_session_minor: fee }]);
});

test('API-107/108 desktop reads renewal terms with an explicit source error and retry', { timeout: 25000 }, async () => {
  const { page } = tutor;
  const proposal = await successful(await (await writer(learner))(createPath(), proposalFor(rateStart + week)), 201);
  const section = page.getByRole('region', { name: 'Gia hạn lớp học' });
  const listError = 's2-renewal-list-source';
  await page.route(`**${api}`, route => route.fulfill({ status: 500, json: { requestId: listError } }), { times: 1 });
  await page.goto(`/tutor/classes/${original}`);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(section.getByText(listError, { exact: false })).toBeVisible();
  const list = page.waitForResponse(response => new URL(response.url()).pathname === api && response.status() === 200);
  await section.getByRole('button', { name: 'Thử lại', exact: true }).click();
  expect((await (await list).json())).toContainEqual(proposal);
  const detail = `${api}/${proposal.proposalId}`;
  const detailError = 's2-renewal-detail-source';
  await page.route(`**${detail}`, route => route.fulfill({ status: 500, json: { requestId: detailError } }), { times: 1 });
  await section.getByTestId(`renewal-open-${proposal.proposalId}`).click();
  await expect(section.getByText(detailError, { exact: false })).toBeVisible();
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname === detail && response.status() === 200);
  await section.getByRole('button', { name: 'Thử lại', exact: true }).click();
  expect(await (await loaded).json()).toEqual(proposal);
  await expect(section.getByTestId('renewal-proposed-fee')).toContainText('175.000');
  await expect(section.getByTestId('renewal-original-fee')).toContainText('180.000');
  await expect(section.getByTestId('renewal-consent-deadline')).toHaveAttribute('datetime', proposal.consentDeadline);
});

test('API-279/273 Tutor proposes a four-week cycle and Learner consents without funding', { timeout: 30000 }, async () => {
  const { page } = tutor;
  await page.goto(`/tutor/classes/${original}`);
  const proposal = page.getByRole('region', { name: 'Gia hạn lớp học' });
  const open = proposal.getByRole('button', { name: 'Đề xuất gia hạn', exact: true });
  await expect(open).toBeVisible();
  await open.click();
  const starts = rateStart + 2 * week;
  const localInput = new Date(starts + 7 * 3600000).toISOString().slice(0, 16);
  await proposal.getByLabel('Học phí mỗi buổi').fill(fee);
  await proposal.getByLabel('Buổi đầu tiên').fill(localInput);
  await proposal.getByLabel('Thời lượng mỗi buổi').fill('45');
  const wrote = page.waitForResponse(response => new URL(response.url()).pathname === createPath() && response.request().method() === 'POST');
  await proposal.getByRole('button', { name: 'Gửi đề xuất', exact: true }).click();
  const created = await successful(await wrote, 201);
  expect(created).toMatchObject({ proposerRole: 'tutor', responderRole: 'learner', status: 'pending',
    fundingStatus: 'unavailable', classCreated: false, terms: { feePerSessionMinor: fee, format: 'online', sessions: sessionsFrom(starts) } });
  const { page: home } = learner;
  await home.goto(`/learner/classes/${original}`);
  const section = home.getByRole('region', { name: 'Gia hạn lớp học' });
  await section.getByTestId(`renewal-open-${created.proposalId}`).click();
  const acceptPath = `${api}/${created.proposalId}/accept`;
  const consent = home.waitForResponse(response => new URL(response.url()).pathname === acceptPath && response.request().method() === 'POST');
  await section.getByRole('button', { name: 'Chấp thuận đề xuất', exact: true }).click();
  const accepted = await successful(await consent, 200);
  expect(accepted).toMatchObject({ proposalId: created.proposalId, requestId: expect.any(String), status: 'counterparty_consented', fundingStatus: 'unfunded', classCreated: false });
  await expect(section.getByRole('link', { name: 'Xem yêu cầu giữ học phí' })).toHaveAttribute('href', `/requests/${accepted.requestId}`);
  await assertNoNewObligation(created.proposalId, accepted.requestId);
  await home.reload();
  await section.getByTestId(`renewal-open-${created.proposalId}`).click();
  await expect(section.getByRole('link', { name: 'Xem yêu cầu giữ học phí' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Chấp thuận đề xuất', exact: true })).toHaveCount(0);
});

async function setupHomeCourse() {
  if (homeCourse) return homeCourse;
  const db = live.profile.operator;
  const oldLocation = 'Địa chỉ lớp cũ tổng hợp';
  const alternateLocation = 'Địa chỉ khác tổng hợp';
  const { rows: [originalAddress, alternate, tutorAddress] } = await db.query(`
    INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude)
    VALUES ($1,$3,10.77,106.70),($1,$4,10.79,106.73),
      ($2,'Nơi ở gia sư tổng hợp',10.77,106.70) RETURNING id`, [learner.id, tutor.id, oldLocation, alternateLocation]);
  await db.query('UPDATE public.tutor_profiles SET base_address_id=$2 WHERE id=$1', [tutor.tutorId, tutorAddress.id]);
  await db.query('UPDATE public.users SET default_address_id=$2 WHERE id=$1', [learner.id, alternate.id]);
  const course = await setupOriginal(db, { format: 'in_person', addressId: originalAddress.id });
  homeCourse = { course, originalAddress, alternate, oldLocation, alternateLocation };
  return homeCourse;
}

test('API-279/273 a Tutor in-person renewal inherits only the original address and requires Learner confirmation', { timeout: 55000 }, async () => {
  const db = live.profile.operator;
  const { course, originalAddress, alternate } = await setupHomeCourse();
  const post = await writer(tutor);
  const payload = { ...proposalFor(course.firstRenewalStart), format: 'in_person' };
  const path = createPath(course.requestId);
  expect((await post(path, { ...payload, operationId: randomUUID(), addressId: alternate.id })).status()).toBe(400);
  const proposal = await successful(await post(path, payload), 201);
  expect(proposal).toMatchObject({ originalRequestId: course.requestId, proposerRole: 'tutor', responderRole: 'learner', status: 'pending' });
  expect(await successful(await post(path, payload), 201)).toEqual(proposal);
  const { rows } = await db.query(`SELECT proposed_terms->>'addressId' AS address_id FROM tnm_private.class_renewal_proposals WHERE id=$1`, [proposal.proposalId]);
  expect(rows).toEqual([{ address_id: originalAddress.id }]);
  const consent = await writer(learner);
  const operationId = randomUUID();
  const endpoint = `${api}/${proposal.proposalId}/accept`;
  expect((await consent(endpoint, { operationId, addressConfirmed: false })).status()).toBe(400);
  await assertNoNewObligation(proposal.proposalId);
  const accepted = await successful(await consent(endpoint, { operationId, addressConfirmed: true }), 200);
  expect(accepted).toMatchObject({ addressConfirmed: true, fundingStatus: 'unfunded', classCreated: false });
  expect((await db.query(`SELECT address_id FROM public.tutoring_requests WHERE id=$1`, [accepted.requestId])).rows)
    .toEqual([{ address_id: originalAddress.id }]);
  await assertNoNewObligation(proposal.proposalId, accepted.requestId);
});

async function assertRenewalBadRequest(response, code) {
  expect(response.status()).toBe(400);
  const error = await response.json();
  expect(error).toMatchObject({ statusCode: 400, code, requestId: expect.stringMatching(/^[\da-f-]{36}$/i) });
  expect(typeof error.message === 'string' || (Array.isArray(error.message) && error.message.length > 0)).toBe(true);
  expect(response.headers()['x-request-id']).toBe(error.requestId);
  return error.requestId;
}

function waitRenewalWrite(page, path) {
  return page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path);
}

const vietnamTime = value => new Date(value + 7 * 3600000).toISOString().slice(0, 16);

async function fillRenewalForm(section, start, format = 'online') {
  await section.getByRole('button', { name: 'Đề xuất gia hạn', exact: true }).click();
  await section.getByLabel('Học phí mỗi buổi').fill(fee);
  await section.getByLabel('Buổi đầu tiên').fill(vietnamTime(start));
  await section.getByLabel('Thời lượng mỗi buổi').fill('45');
  if (format === 'in_person') await section.getByLabel('Hình thức học').selectOption(format);
  return section.getByRole('button', { name: 'Gửi đề xuất', exact: true });
}

function observeFailedRenewalAcknowledgment(page, path, reference) {
  return page.route(`**${path}`, route => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill({ status: 503, json: { statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Synthetic source failure', requestId: reference } });
  }, { times: 1 });
}

test('supplemental T-API-279/273 DTO-400 and WEB-SYNC display rejection and replay the same operation after source failure', { timeout: 55000 }, async () => {
  const { page } = tutor;
  const path = createPath();
  const writerForTutor = await writer(tutor);
  await assertRenewalBadRequest(await writerForTutor(path, { ...proposalFor(rateStart), operationId: 'invalid' }), 'INVALID_INPUT');
  const before = await successful(await read(tutor, api), 200);
  await page.goto(`/tutor/classes/${original}`);
  const section = page.getByRole('region', { name: 'Gia hạn lớp học' });
  const create = await fillRenewalForm(section, rateStart - 2 * week);
  const invalidTime = waitRenewalWrite(page, path);
  await create.click();
  const badStartError = await assertRenewalBadRequest(await invalidTime, 'INVALID_RENEWAL_PROPOSAL');
  await expect(section.getByText('Học phí, lịch hoặc địa chỉ chưa hợp lệ.', { exact: false })).toContainText(badStartError);
  await expect(section.getByText('Renewal terms or schedule are invalid', { exact: false })).toHaveCount(0);
  expect(await successful(await read(tutor, api), 200)).toEqual(before);

  await section.getByLabel('Buổi đầu tiên').fill(vietnamTime(rateStart + 3 * week));
  const createReference = randomUUID();
  await observeFailedRenewalAcknowledgment(page, path, createReference);
  const interrupted = waitRenewalWrite(page, path);
  await create.click();
  const interruptedResponse = await interrupted;
  expect(interruptedResponse.status()).toBe(503);
  await expect(section.getByText('Chưa gửi được đề xuất.', { exact: false })).toContainText(createReference);
  expect(await successful(await read(tutor, api), 200)).toEqual(before);
  const renewed = waitRenewalWrite(page, path);
  await create.click();
  const renewedResponse = await renewed;
  expect(renewedResponse.request().postDataJSON()).toEqual(interruptedResponse.request().postDataJSON());
  const created = await successful(renewedResponse, 201);
  expect(created).toMatchObject({ proposerRole: 'tutor', responderRole: 'learner', status: 'pending' });
  expect(await successful(await read(tutor, api), 200)).toHaveLength(before.length + 1);

  const { page: learnerPage } = learner;
  const consentPath = `${api}/${created.proposalId}/accept`;
  await assertRenewalBadRequest(await (await writer(learner))(consentPath, { operationId: randomUUID(), addressConfirmed: 'not-a-boolean' }), 'INVALID_INPUT');
  await learnerPage.goto(`/learner/classes/${original}`);
  const learnerSection = learnerPage.getByRole('region', { name: 'Gia hạn lớp học' });
  await learnerSection.getByTestId(`renewal-open-${created.proposalId}`).click();
  const consent = learnerSection.getByRole('button', { name: 'Chấp thuận đề xuất', exact: true });
  await learnerPage.route(`**${consentPath}`, route => route.continue({
    postData: JSON.stringify({ ...route.request().postDataJSON(), addressConfirmed: 'not-a-boolean' }),
  }), { times: 1 });
  const invalidConsent = waitRenewalWrite(learnerPage, consentPath);
  await consent.click();
  const badConsentError = await assertRenewalBadRequest(await invalidConsent, 'INVALID_INPUT');
  const visibleConsentError = learnerSection.getByText('Chưa chấp thuận được đề xuất.', { exact: false });
  await expect(visibleConsentError).toContainText(badConsentError);
  await expect(visibleConsentError).not.toContainText('addressConfirmed');
  await assertNoNewObligation(created.proposalId);
  const consentReference = randomUUID();
  await observeFailedRenewalAcknowledgment(learnerPage, consentPath, consentReference);
  const failedConsent = waitRenewalWrite(learnerPage, consentPath);
  await consent.click();
  const failedConsentResponse = await failedConsent;
  expect(failedConsentResponse.status()).toBe(503);
  await expect(learnerSection.getByText('Chưa chấp thuận được đề xuất.', { exact: false })).toContainText(consentReference);
  await assertNoNewObligation(created.proposalId);
  const retry = waitRenewalWrite(learnerPage, consentPath);
  await consent.click();
  const retryResponse = await retry;
  expect(retryResponse.request().postDataJSON()).toEqual(failedConsentResponse.request().postDataJSON());
  const accepted = await successful(retryResponse, 200);
  expect(accepted).toMatchObject({ proposalId: created.proposalId, status: 'counterparty_consented', fundingStatus: 'unfunded', classCreated: false });
  await assertNoNewObligation(created.proposalId, accepted.requestId);
  await expect(learnerSection.getByRole('link', { name: 'Xem yêu cầu giữ học phí' })).toBeVisible();
  await expect(learnerSection.getByText(consentReference, { exact: false })).toHaveCount(0);
});

test('supplemental T-API-273/279-WEB-SYNC in-person desktop keeps the exact old address and waits for Learner confirmation', { timeout: 55000 }, async () => {
  const db = live.profile.operator;
  const { course, originalAddress: address, oldLocation: previousHome, alternateLocation: alternate } = await setupHomeCourse();

  const { page } = tutor;
  await page.goto(`/tutor/classes/${course.requestId}`);
  const tutorPanel = page.getByRole('region', { name: 'Gia hạn lớp học' });
  const create = await fillRenewalForm(tutorPanel, course.firstRenewalStart + week, 'in_person');
  const made = waitRenewalWrite(page, createPath(course.requestId));
  await create.click();
  const createResponse = await made;
  expect(createResponse.request().postDataJSON()).not.toHaveProperty('addressId');
  const created = await successful(createResponse, 201);
  await assertNoNewObligation(created.proposalId);

  const { page: learnerPage } = learner;
  await learnerPage.goto(`/learner/classes/${course.requestId}`);
  const learnerPanel = learnerPage.getByRole('region', { name: 'Gia hạn lớp học' });
  await learnerPanel.getByTestId(`renewal-open-${created.proposalId}`).click();
  const addressConfirm = learnerPanel.getByRole('checkbox', { name: `Tôi xác nhận học tại địa chỉ của lớp cũ: ${previousHome}` });
  const accept = learnerPanel.getByRole('button', { name: 'Chấp thuận đề xuất', exact: true });
  await expect(addressConfirm).toBeVisible();
  await expect(learnerPanel.getByText(alternate, { exact: false })).toHaveCount(0);
  await expect(accept).toBeDisabled();
  await assertNoNewObligation(created.proposalId);
  await addressConfirm.check();
  const consent = waitRenewalWrite(learnerPage, `${api}/${created.proposalId}/accept`);
  await accept.click();
  const consentResponse = await consent;
  expect(consentResponse.request().postDataJSON()).toEqual({ operationId: expect.any(String), addressConfirmed: true });
  const accepted = await successful(consentResponse, 200);
  expect(accepted).toMatchObject({ addressConfirmed: true, fundingStatus: 'unfunded', classCreated: false });
  expect((await db.query('SELECT address_id FROM public.tutoring_requests WHERE id=$1', [accepted.requestId])).rows)
    .toEqual([{ address_id: address.id }]);
  await assertNoNewObligation(created.proposalId, accepted.requestId);
});
