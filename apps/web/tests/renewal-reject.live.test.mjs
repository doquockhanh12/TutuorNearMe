import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './v4/s0-browser-fixture.js';
import { startPortableAuthProfile } from './v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './v4/s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './v4/s2-live/marketplace-fixture.mjs';

const api = '/api/renewal-proposals';
const week = 7 * 86400000;
const fee = '175000';
const originalFee = '180000';
const duration = 45 * 60000;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const acceptButtonName = 'Chấp thuận đề xuất';
const rejectButtonName = /^Từ chối(?:\s+đề xuất)?$/;
const nativeFetch = globalThis.fetch;
const contexts = [];
let live, browser, learner, tutor, outsider, original, rateStart;

async function login(actor, role) {
  const context = await browser.newContext({
    baseURL: live.origin,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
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

const proposalFor = (start, feePerSessionMinor = fee) => ({
  operationId: randomUUID(),
  feePerSessionMinor,
  format: 'online',
  sessions: sessionsFrom(start),
});

const createPath = (requestId = original) => `/api/requests/${requestId}/renewal-proposals`;

async function successful(response, status) {
  const body = await response.json();
  expect(response.status(), body.code).toBe(status);
  expect(response.headers()).toMatchObject({
    'cache-control': 'private, no-store',
    'content-type': expect.stringMatching(/^application\/json/),
  });
  return body;
}

function expectRejectedShape(actual, created) {
  expect(actual).toMatchObject({
    proposalId: created.proposalId,
    originalRequestId: created.originalRequestId,
    proposerRole: created.proposerRole,
    responderRole: created.responderRole,
    status: 'rejected',
    requestId: null,
    acceptedAt: null,
    fundingDeadline: null,
    fundingStatus: 'unavailable',
    classCreated: false,
    notifiedAt: created.notifiedAt,
    consentDeadline: created.consentDeadline,
    terms: created.terms,
    originalTerms: created.originalTerms,
  });
  expect(Date.parse(actual.consentDeadline) - Date.parse(actual.notifiedAt)).toBe(86400000);
}

async function assertNoNewObligation(proposalId, requestId = null) {
  const { rows } = await live.profile.operator.query(`SELECT
    (SELECT count(*)::int FROM public.tutoring_requests WHERE renewal_proposal_id=$1) AS requests,
    (SELECT count(*)::int FROM public.lessons WHERE request_id=$2) AS lessons,
    (SELECT count(*)::int FROM tnm_private.request_tuition_reservations WHERE request_id=$2) AS reserves,
    (SELECT count(*)::int FROM public.ledger_transactions WHERE reference_id IN ($1,$2)) AS ledger`, [proposalId, requestId]);
  expect(rows).toEqual([{ requests: requestId ? 1 : 0, lessons: 0, reserves: 0, ledger: 0 }]);
}

async function snapshotFinancialAndRequestState() {
  const [wallet, requests, originalRequest, originalLessons] = await Promise.all([
    read(learner, '/api/wallet/me').then(r => successful(r, 200)),
    read(learner, '/api/requests').then(r => successful(r, 200)),
    read(learner, `/api/requests/${original}`).then(r => successful(r, 200)),
    read(learner, `/api/lessons?requestId=${original}`).then(r => successful(r, 200)),
  ]);
  return { wallet, requests, originalRequest, originalLessons };
}

async function setupOriginal(db) {
  const offering = randomUUID();
  const weekday = 2;
  const { rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES('Toán gia hạn từ chối',$1,'academic') RETURNING id",
    ['renewal-reject-online'],
  );
  const { rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES('Cấp học gia hạn từ chối',$1) RETURNING id",
    ['RENEWAL_REJECT_ONLINE'],
  );
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,'Gói học kiểm thử từ chối gia hạn','Nội dung lớp tổng hợp cho kiểm thử từ chối đề xuất gia hạn.',45,'active')`,
      [offering, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offering]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offering]);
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
    720000,$3)`, [learner.id, deposit, 'renewal-reject-fixture-' + deposit]);

  const learn = await writer(learner);
  const teach = await writer(tutor);
  const response = await learn('/api/classes', {
    operationId: randomUUID(),
    title: 'Lớp học gốc kiểm thử từ chối gia hạn',
    disciplineId,
    educationLevelIds: [levelId],
    format: 'online',
    feePerSessionMinor: originalFee,
    sessionMinutes: 45,
    schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday, startsAt: '17:00' }] },
    learningGoal: 'Ôn tập bài tập định kỳ trong lớp học trực tuyến tổng hợp.',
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
  const cycle = () => db.query('SELECT tnm_private.class_renewal_cycle_end($1) AS ends_at', [requestId]);
  await expect.poll(async () => (await cycle()).rows[0].ends_at, { timeout: 25000 }).toBeInstanceOf(Date);
  return { requestId, firstRenewalStart: (await cycle()).rows[0].ends_at.getTime() + week };
}

async function rejectViaMountedPanel({ responder, proposer, proposal, responderPath, proposerPath, checkProposerWhilePending = false }) {
  const detailPath = `${api}/${proposal.proposalId}`;
  const rejectPath = `${detailPath}/reject`;

  if (checkProposerWhilePending) {
    await proposer.page.goto(proposerPath);
    const proposerSection = proposer.page.getByRole('region', { name: 'Gia hạn lớp học' });
    await proposerSection.getByTestId(`renewal-open-${proposal.proposalId}`).click();
    const proposerDetail = proposerSection.locator('article');
    await expect(proposerDetail.getByRole('status').first()).toContainText('Chờ phản hồi');
    await expect(proposerDetail.getByRole('button', { name: acceptButtonName, exact: true })).toHaveCount(0);
    await expect(proposerDetail.getByRole('button', { name: rejectButtonName })).toHaveCount(0);
  }

  await responder.page.goto(responderPath);
  const section = responder.page.getByRole('region', { name: 'Gia hạn lớp học' });
  await section.getByTestId(`renewal-open-${proposal.proposalId}`).click();
  const detailPanel = section.locator('article');
  await expect(detailPanel.getByTestId('renewal-consent-deadline')).toHaveAttribute('datetime', proposal.consentDeadline);
  await expect(detailPanel.getByRole('button', { name: acceptButtonName, exact: true })).toBeVisible();
  const rejectButton = detailPanel.getByRole('button', { name: rejectButtonName });
  await expect(rejectButton).toBeVisible();
  await expect(rejectButton).toBeEnabled();

  const rejectWrite = responder.page.waitForResponse(
    response => response.request().method() === 'POST' && new URL(response.url()).pathname === rejectPath,
  );
  await rejectButton.click();
  const rejectResponse = await rejectWrite;
  expect(rejectResponse.request().postDataJSON()).toEqual({ operationId: expect.stringMatching(uuidV4) });
  const rejected = await successful(rejectResponse, 200);
  expectRejectedShape(rejected, proposal);

  await expect(detailPanel.getByRole('button', { name: acceptButtonName, exact: true })).toHaveCount(0);
  await expect(detailPanel.getByRole('button', { name: rejectButtonName })).toHaveCount(0);
  await expect(section.getByRole('link', { name: 'Xem yêu cầu giữ học phí' })).toHaveCount(0);
  await expect(detailPanel.getByRole('status').first()).toContainText(/từ chối/i);
  await expect(detailPanel.getByRole('status').first()).not.toContainText('Chờ phản hồi');
  await expect(section.getByTestId(`renewal-open-${proposal.proposalId}`)).toContainText(/từ chối/i);

  const reloadedList = responder.page.waitForResponse(
    response => response.request().method() === 'GET' && new URL(response.url()).pathname === api && response.status() === 200,
  );
  await responder.page.reload();
  expect(await (await reloadedList).json()).toContainEqual(rejected);

  const reloadedDetail = responder.page.waitForResponse(
    response => response.request().method() === 'GET' && new URL(response.url()).pathname === detailPath && response.status() === 200,
  );
  await section.getByTestId(`renewal-open-${proposal.proposalId}`).click();
  expect(await (await reloadedDetail).json()).toEqual(rejected);
  await expect(detailPanel.getByRole('status').first()).toContainText(/từ chối/i);
  await expect(detailPanel.getByTestId('renewal-consent-deadline')).toHaveAttribute('datetime', proposal.consentDeadline);
  await expect(detailPanel.getByRole('button', { name: acceptButtonName, exact: true })).toHaveCount(0);
  await expect(detailPanel.getByRole('button', { name: rejectButtonName })).toHaveCount(0);
  await expect(section.getByRole('link', { name: 'Xem yêu cầu giữ học phí' })).toHaveCount(0);

  for (const actor of [responder, proposer]) {
    expect(await successful(await read(actor, api), 200)).toContainEqual(rejected);
    expect(await successful(await read(actor, detailPath), 200)).toEqual(rejected);
  }

  const proposerList = proposer.page.waitForResponse(
    response => response.request().method() === 'GET' && new URL(response.url()).pathname === api && response.status() === 200,
  );
  if (checkProposerWhilePending) await proposer.page.reload();
  else await proposer.page.goto(proposerPath);
  expect(await (await proposerList).json()).toContainEqual(rejected);

  const proposerSection = proposer.page.getByRole('region', { name: 'Gia hạn lớp học' });
  const proposerDetailRead = proposer.page.waitForResponse(
    response => response.request().method() === 'GET' && new URL(response.url()).pathname === detailPath && response.status() === 200,
  );
  await proposerSection.getByTestId(`renewal-open-${proposal.proposalId}`).click();
  expect(await (await proposerDetailRead).json()).toEqual(rejected);
  const proposerDetail = proposerSection.locator('article');
  await expect(proposerDetail.getByRole('status').first()).toContainText(/từ chối/i);
  await expect(proposerDetail.getByRole('button', { name: acceptButtonName, exact: true })).toHaveCount(0);
  await expect(proposerDetail.getByRole('button', { name: rejectButtonName })).toHaveCount(0);
  await expect(proposerSection.getByRole('link', { name: 'Xem yêu cầu giữ học phí' })).toHaveCount(0);

  return rejected;
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Renewal reject fixture denied outbound request');
    }
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  const learn = await seedAccount(db, 'learner', 'Học viên kiểm thử từ chối gia hạn', 641);
  const teach = await seedAccount(db, 'tutor', 'Gia sư kiểm thử từ chối gia hạn', 642);
  const next = await seedAccount(db, 'learner', 'Người ngoài lớp từ chối gia hạn', 643);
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

test('Learner proposal rejected by Tutor via mounted UI persists across reload with guards and zero funding or request changes', { timeout: 45000 }, async () => {
  const baseline = await snapshotFinancialAndRequestState();
  const learnPost = await writer(learner);
  const tutorPost = await writer(tutor);
  const outsiderPost = await writer(outsider);

  const proposal = await successful(await learnPost(createPath(), proposalFor(rateStart)), 201);
  expect(Date.parse(proposal.consentDeadline) - Date.parse(proposal.notifiedAt)).toBe(86400000);
  const detailPath = `${api}/${proposal.proposalId}`;
  const rejectPath = `${detailPath}/reject`;

  expect((await nativeFetch(new URL(rejectPath, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await tutor.page.request.post(rejectPath, {
    headers: { ...tutor.headers, Origin: live.origin },
    data: { operationId: randomUUID() },
  })).status()).toBe(403);
  expect((await outsiderPost(rejectPath, { operationId: randomUUID() })).status()).toBe(404);
  expect((await tutorPost(`${api}/${randomUUID()}/reject`, { operationId: randomUUID() })).status()).toBe(404);
  expect([403, 404]).toContain((await learnPost(rejectPath, { operationId: randomUUID() })).status());
  expect((await tutorPost(rejectPath, { operationId: 'invalid-uuid' })).status()).toBe(400);
  expect((await tutorPost(rejectPath, { operationId: randomUUID(), feePerSessionMinor: '176000' })).status()).toBe(400);
  expect(await successful(await read(tutor, detailPath), 200)).toEqual(proposal);
  await assertNoNewObligation(proposal.proposalId);

  await rejectViaMountedPanel({
    responder: tutor,
    proposer: learner,
    proposal,
    responderPath: `/tutor/classes/${original}`,
    proposerPath: `/learner/classes/${original}`,
    checkProposerWhilePending: true,
  });

  await assertNoNewObligation(proposal.proposalId);
  expect(await snapshotFinancialAndRequestState()).toEqual(baseline);
});

test('Cross-role Tutor proposal rejected by Learner via mounted UI persists and allows a fresh proposal', { timeout: 45000 }, async () => {
  const baseline = await snapshotFinancialAndRequestState();
  const tutorPost = await writer(tutor);

  const proposal = await successful(await tutorPost(createPath(), proposalFor(rateStart + week)), 201);
  expect(proposal).toMatchObject({ proposerRole: 'tutor', responderRole: 'learner', status: 'pending' });
  expect(Date.parse(proposal.consentDeadline) - Date.parse(proposal.notifiedAt)).toBe(86400000);

  expect([403, 404]).toContain((await tutorPost(`${api}/${proposal.proposalId}/reject`, { operationId: randomUUID() })).status());
  expect(await successful(await read(learner, `${api}/${proposal.proposalId}`), 200)).toEqual(proposal);

  await rejectViaMountedPanel({
    responder: learner,
    proposer: tutor,
    proposal,
    responderPath: `/learner/classes/${original}`,
    proposerPath: `/tutor/classes/${original}`,
  });

  await assertNoNewObligation(proposal.proposalId);
  expect(await snapshotFinancialAndRequestState()).toEqual(baseline);

  const replacement = await successful(await tutorPost(createPath(), proposalFor(rateStart + 2 * week, '170000')), 201);
  expect(replacement).toMatchObject({
    originalRequestId: original,
    proposerRole: 'tutor',
    responderRole: 'learner',
    status: 'pending',
    requestId: null,
    fundingStatus: 'unavailable',
    classCreated: false,
    terms: { feePerSessionMinor: '170000', format: 'online' },
  });
  expect(Date.parse(replacement.consentDeadline) - Date.parse(replacement.notifiedAt)).toBe(86400000);
  await assertNoNewObligation(replacement.proposalId);
});

test('Reject idempotent replay and conflict on same or wrong operation across reject and accept', { timeout: 35000 }, async () => {
  const tutorPost = await writer(tutor);
  const learnerPost = await writer(learner);

  const first = await successful(await tutorPost(createPath(), proposalFor(rateStart + 3 * week)), 201);
  const firstDetail = `${api}/${first.proposalId}`;
  const firstReject = `${firstDetail}/reject`;
  const firstAccept = `${firstDetail}/accept`;
  const rejectOp = randomUUID();

  const [replayA, replayB] = await Promise.all([
    learnerPost(firstReject, { operationId: rejectOp }),
    learnerPost(firstReject, { operationId: rejectOp }),
  ]);
  const rejected = await successful(replayA, 200);
  expect(await successful(replayB, 200)).toEqual(rejected);
  expectRejectedShape(rejected, first);

  expect((await learnerPost(firstReject, { operationId: randomUUID() })).status()).toBe(409);
  expect((await learnerPost(firstAccept, { operationId: rejectOp })).status()).toBe(409);
  expect((await learnerPost(firstAccept, { operationId: randomUUID() })).status()).toBe(409);
  expect(await successful(await read(learner, firstDetail), 200)).toEqual(rejected);
  await assertNoNewObligation(first.proposalId);

  const second = await successful(await tutorPost(createPath(), proposalFor(rateStart + 4 * week)), 201);
  const secondDetail = `${api}/${second.proposalId}`;
  const secondReject = `${secondDetail}/reject`;
  const secondAccept = `${secondDetail}/accept`;

  expect((await learnerPost(secondReject, { operationId: rejectOp })).status()).toBe(409);
  expect(await successful(await read(learner, secondDetail), 200)).toEqual(second);

  const acceptOp = randomUUID();
  const accepted = await successful(await learnerPost(secondAccept, { operationId: acceptOp }), 200);
  expect(accepted).toMatchObject({
    proposalId: second.proposalId,
    requestId: expect.any(String),
    status: 'counterparty_consented',
    fundingStatus: 'unfunded',
    classCreated: false,
  });

  expect((await learnerPost(secondReject, { operationId: acceptOp })).status()).toBe(409);
  expect((await learnerPost(secondReject, { operationId: randomUUID() })).status()).toBe(409);
  expect(await successful(await read(learner, secondDetail), 200)).toEqual(accepted);
  await assertNoNewObligation(second.proposalId, accepted.requestId);
});

test('Concurrent reject vs accept race resolves atomically with a single winner', { timeout: 35000 }, async () => {
  const learnPost = await writer(learner);
  const tutorPost = await writer(tutor);

  const proposal = await successful(await learnPost(createPath(), proposalFor(rateStart + 5 * week)), 201);
  const detailPath = `${api}/${proposal.proposalId}`;
  const rejectPath = `${detailPath}/reject`;
  const acceptPath = `${detailPath}/accept`;
  const raceRejectOp = randomUUID();
  const raceAcceptOp = randomUUID();

  const [rejectResponse, acceptResponse] = await Promise.all([
    tutorPost(rejectPath, { operationId: raceRejectOp }),
    tutorPost(acceptPath, { operationId: raceAcceptOp }),
  ]);
  expect([rejectResponse.status(), acceptResponse.status()].sort((a, b) => a - b)).toEqual([200, 409]);

  if (rejectResponse.status() === 200) {
    const winner = await successful(rejectResponse, 200);
    expectRejectedShape(winner, proposal);
    for (const actor of [tutor, learner]) {
      expect(await successful(await read(actor, detailPath), 200)).toEqual(winner);
      expect(await successful(await read(actor, api), 200)).toContainEqual(winner);
    }
    await assertNoNewObligation(proposal.proposalId);
    expect(await successful(await tutorPost(rejectPath, { operationId: raceRejectOp }), 200)).toEqual(winner);
    expect((await tutorPost(acceptPath, { operationId: raceAcceptOp })).status()).toBe(409);
  } else {
    const winner = await successful(acceptResponse, 200);
    expect(winner).toMatchObject({
      proposalId: proposal.proposalId,
      originalRequestId: original,
      status: 'counterparty_consented',
      requestId: expect.any(String),
      acceptedAt: expect.any(String),
      fundingDeadline: expect.any(String),
      fundingStatus: 'unfunded',
      classCreated: false,
      terms: proposal.terms,
    });
    for (const actor of [tutor, learner]) {
      expect(await successful(await read(actor, detailPath), 200)).toEqual(winner);
      expect(await successful(await read(actor, api), 200)).toContainEqual(winner);
    }
    await assertNoNewObligation(proposal.proposalId, winner.requestId);
    expect(await successful(await tutorPost(acceptPath, { operationId: raceAcceptOp }), 200)).toEqual(winner);
    expect((await tutorPost(rejectPath, { operationId: raceRejectOp })).status()).toBe(409);
  }
});
