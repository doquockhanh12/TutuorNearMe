import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const fee = 180000;
const sessionsPerClass = 4;
const totalHold = fee * sessionsPerClass;
const shortDeposit = fee * (sessionsPerClass - 1);
const topUpDeposit = fee * 5;
const fundedBalance = shortDeposit + topUpDeposit;
const remainingBalance = fundedBalance - totalHold;
const ownerName = 'Học viên kiểm số dư chọn gia sư';
const subject = 'Đại số kiểm số dư liên vai trò';
const levelName = 'Cấp độ luyện đại số kiểm số dư';
const title = 'Lớp đại số kiểm số dư và chọn ứng viên';

async function creditSandboxDeposit(db, userId, amountMinor, tag) {
  const depositId = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    $3,$4)`, [userId, depositId, amountMinor, `${tag}-${depositId}`]);
  return depositId;
}

async function csrfHeaders(actor, origin) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  assert.equal(csrf.status(), 200);
  return { ...actor.headers, Origin: origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
}

async function readDbBalance(db, userId) {
  const { rows } = await db.query(`SELECT balance_minor::text AS balance
    FROM public.financial_account_balances
    WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'`, [userId]);
  assert.equal(rows.length, 1);
  return rows[0].balance;
}

async function readApiBalance(actor) {
  const response = await actor.page.request.get('/api/wallet/me', { headers: actor.headers });
  assert.equal(response.status(), 200);
  const wallet = await response.json();
  const vnd = wallet.data.find(item => item.account_type === 'user_available' && item.currency === 'VND');
  assert.ok(vnd, 'Expected VND user_available wallet account');
  return vnd.balance_minor;
}

async function assertLedgerBalanced(db) {
  const { rows } = await db.query(`SELECT t.id, t.transaction_type,
    count(e.id)::int AS entry_count, COALESCE(sum(e.amount_minor), 0)::text AS net_minor
    FROM public.ledger_transactions t
    LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
    GROUP BY t.id`);
  assert.ok(rows.length > 0, 'Expected posted ledger transactions');
  for (const row of rows) {
    assert.ok(row.entry_count >= 2, `Ledger transaction ${row.id} has fewer than 2 entries`);
    assert.equal(row.net_minor, '0', `Ledger transaction ${row.id} (${row.transaction_type}) is unbalanced`);
  }
}

async function assertBoundInvariants({
  db, learner, owner, classId, requestId, winner, loser, winningTutor, losingTutor, snapshot,
}) {
  assert.deepEqual(
    (await db.query('SELECT status, selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows,
    [{ status: 'matched', selected_application_id: winner.applicationId }],
  );

  const apps = (await db.query(`SELECT id, tutor_id, status, selected_at
    FROM public.class_applications WHERE class_post_id=$1 ORDER BY id`, [classId])).rows;
  assert.equal(apps.length, 2);
  const selectedApps = apps.filter(item => item.status === 'selected');
  assert.deepEqual(selectedApps.map(item => ({ id: item.id, tutor_id: item.tutor_id })),
    [{ id: winner.applicationId, tutor_id: winningTutor.tutorId }]);
  assert.ok(selectedApps[0].selected_at);
  const loserApp = apps.find(item => item.id === loser.applicationId);
  assert.ok(loserApp);
  assert.equal(loserApp.tutor_id, losingTutor.tutorId);
  assert.ok(['submitted', 'rejected'].includes(loserApp.status));
  assert.equal(loserApp.selected_at, null);

  assert.deepEqual(
    (await db.query(`SELECT id, class_post_id, class_application_id, tutor_id, learner_id, status
      FROM public.tutoring_requests ORDER BY id`)).rows,
    [{
      id: requestId, class_post_id: classId, class_application_id: winner.applicationId,
      tutor_id: winningTutor.tutorId, learner_id: owner.id, status: 'accepted',
    }],
  );

  assert.deepEqual(
    (await db.query(`SELECT request_id, amount_minor::text AS amount, session_count AS sessions, status
      FROM tnm_private.request_tuition_reservations ORDER BY request_id`)).rows,
    [{ request_id: requestId, amount: String(totalHold), sessions: sessionsPerClass, status: 'bound' }],
  );

  const lessons = (await db.query(`SELECT id, request_id, request_schedule_slot_id, confirmed_schedule_slot_id,
    learner_id, tutor_id, starts_at, ends_at, status, fee_per_session_minor::text AS fee, currency
    FROM public.lessons ORDER BY starts_at, id`)).rows;
  assert.equal(lessons.length, sessionsPerClass);
  assert.equal(new Set(lessons.map(item => item.id)).size, sessionsPerClass);
  assert.equal(new Set(lessons.map(item => item.request_schedule_slot_id)).size, sessionsPerClass);
  assert.equal(new Set(lessons.map(item => item.confirmed_schedule_slot_id)).size, sessionsPerClass);
  assert.equal(new Set(lessons.map(item => item.starts_at.getTime())).size, sessionsPerClass);
  assert.deepEqual(
    lessons.map(item => ({
      request_id: item.request_id, learner_id: item.learner_id, tutor_id: item.tutor_id,
      status: item.status, fee: item.fee, currency: item.currency,
      minutes: (item.ends_at - item.starts_at) / 60000,
    })),
    Array(sessionsPerClass).fill({
      request_id: requestId, learner_id: owner.id, tutor_id: winningTutor.tutorId,
      status: 'scheduled', fee: String(fee), currency: 'VND', minutes: 45,
    }),
  );
  assert.deepEqual(
    lessons.slice(1).map((item, index) => item.starts_at - lessons[index].starts_at),
    Array(sessionsPerClass - 1).fill(7 * 86400000),
  );

  const slots = (await db.query(`SELECT id, request_id, learner_id, tutor_id
    FROM public.confirmed_schedule_slots ORDER BY id`)).rows;
  assert.equal(slots.length, sessionsPerClass);
  assert.deepEqual(
    slots.map(item => item.id).sort(),
    lessons.map(item => item.confirmed_schedule_slot_id).sort(),
  );
  for (const slot of slots) {
    assert.equal(slot.request_id, requestId);
    assert.equal(slot.learner_id, owner.id);
    assert.equal(slot.tutor_id, winningTutor.tutorId);
  }

  const allocations = (await db.query(`SELECT request_id, lesson_id, amount_minor::text AS amount
    FROM tnm_private.request_tuition_allocations ORDER BY lesson_id`)).rows;
  assert.equal(allocations.length, sessionsPerClass);
  assert.deepEqual(allocations.map(item => item.lesson_id).sort(), lessons.map(item => item.id).sort());
  for (const allocation of allocations) {
    assert.equal(allocation.request_id, requestId);
    assert.equal(allocation.amount, String(fee));
  }
  assert.equal(allocations.reduce((sum, item) => sum + BigInt(item.amount), 0n), BigInt(totalHold));

  const holds = (await db.query(`SELECT t.id, t.reference_id, t.transaction_type AS type, t.status, t.currency,
    array_agg(e.amount_minor::text ORDER BY e.amount_minor) AS entries
    FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
    WHERE t.transaction_type='escrow_hold'
    GROUP BY t.id ORDER BY t.id`)).rows;
  assert.equal(holds.length, 1);
  assert.deepEqual(
    { reference_id: holds[0].reference_id, type: holds[0].type, status: holds[0].status, currency: holds[0].currency, entries: holds[0].entries },
    { reference_id: requestId, type: 'escrow_hold', status: 'posted', currency: 'VND', entries: [String(-totalHold), String(totalHold)] },
  );

  const holdEntries = (await db.query(`SELECT e.amount_minor::text AS amount, a.owner_user_id, a.account_type, a.currency
    FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=$1 ORDER BY e.amount_minor`, [holds[0].id])).rows;
  assert.equal(holdEntries.length, 2);
  assert.deepEqual(holdEntries[0], {
    amount: String(-totalHold), owner_user_id: owner.id, account_type: 'user_available', currency: 'VND',
  });
  assert.equal(holdEntries[1].amount, String(totalHold));
  assert.notEqual(holdEntries[1].account_type, 'user_available');
  assert.equal(holdEntries[1].currency, 'VND');

  const ownerMovements = (await db.query(`SELECT t.transaction_type AS type, count(*)::int AS count
    FROM public.ledger_transactions t
    JOIN public.ledger_entries e ON e.transaction_id=t.id
    JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE a.owner_user_id=$1 AND a.account_type='user_available' AND a.currency='VND' AND t.status='posted'
    GROUP BY t.transaction_type ORDER BY t.transaction_type`, [owner.id])).rows;
  assert.deepEqual(ownerMovements, [
    { type: 'deposit', count: 2 },
    { type: 'escrow_hold', count: 1 },
  ]);

  await assertLedgerBalanced(db);
  assert.equal(await readDbBalance(db, owner.id), String(remainingBalance));
  assert.equal(await readApiBalance(learner), String(remainingBalance));

  const current = {
    holdId: holds[0].id,
    lessonIds: lessons.map(item => item.id).sort(),
    slotIds: slots.map(item => item.id).sort(),
  };
  if (snapshot) assert.deepEqual(current, snapshot);
  return current;
}

test('FIN-09 short balance leaves no phantom class/hold; concurrent accept binds one winner, one hold, four unique sessions and safe replays', { timeout: 175_000 }, async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('FIN-09 fixture blocked outbound request');
    }
    return originalFetch(input, options);
  };

  let live, browser;
  try {
    live = await startLiveBackend(startPortableAuthProfile);
    browser = await browserFixture();
    const db = live.profile.operator;
    await seedPolicies(db);

    const owner = await seedAccount(db, 'learner', ownerName, 682);
    const tutorNames = ['Gia sư ứng tuyển kiểm số dư một', 'Gia sư ứng tuyển kiểm số dư hai'];
    const teachers = [];
    for (const [index, name] of tutorNames.entries()) {
      teachers.push(await seedAccount(db, 'tutor', name, 683 + index));
    }

    const { rows: [{ id: disciplineId }] } = await db.query(`INSERT INTO public.disciplines(name,slug,level_scheme)
      VALUES($1,'s4-accept-balance','academic') RETURNING id`, [subject]);
    const { rows: [{ id: levelId }] } = await db.query(
      "INSERT INTO public.education_levels(name,code) VALUES($1,'S4_ACCEPT_BALANCE') RETURNING id",
      [levelName],
    );
    await db.query('UPDATE tnm_private.learner_student_profiles SET education_level_id=$2 WHERE account_id=$1', [owner.id, levelId]);
    await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])', [[owner.id, ...teachers.map(tutor => tutor.id)]]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND')", [owner.id]);

    // Seed a short balance (3 sessions < 4 required sessions) before testing accept failure.
    await creditSandboxDeposit(db, owner.id, shortDeposit, 's4-fin09-short');

    async function enter(account, role, path) {
      const context = await browser.newContext({
        baseURL: live.origin, viewport: { width: 1440, height: 900 },
        timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const page = await context.newPage();
      return { account, context, page, headers: await signIn(page, account, role, path) };
    }

    const learner = await enter(owner, 'learner', '/learner/my-classes');
    const tutorActors = [];
    for (const teacher of teachers) tutorActors.push(await enter(teacher, 'tutor', '/tutor/find-students'));

    for (const tutor of tutorActors) {
      tutor.offeringId = randomUUID();
      await db.query('BEGIN');
      try {
        await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status)
          VALUES($1,$2,$3,'Gói luyện đại số kiểm số dư',45,'active')`, [tutor.offeringId, tutor.account.tutorId, disciplineId]);
        await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)', [tutor.offeringId, fee]);
        await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [tutor.offeringId, levelId]);
        await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [tutor.offeringId]);
        await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
          VALUES($1,$2,1,'17:00','Asia/Ho_Chi_Minh',1)`, [randomUUID(), tutor.offeringId]);
        await db.query('COMMIT');
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }
    }

    // Create the real class post as the signed-in learner and have both tutors apply.
    const createResponse = await learner.page.request.post('/api/classes', {
      headers: await csrfHeaders(learner, live.origin),
      data: {
        operationId: randomUUID(),
        disciplineId,
        title,
        learningGoal: 'Luyện giải đại số và kiểm giữ học phí một lần qua Website.',
        feePerSessionMinor: String(fee),
        sessionMinutes: 45,
        format: 'online',
        educationLevelIds: [levelId],
        schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 1, startsAt: '18:00' }] },
        studentDeclaration: {
          fullName: ownerName,
          ageCategory: 'adult',
          schoolAttendance: 'not_enrolled',
          educationLevelId: levelId,
          authorizedToEnroll: true,
          voluntaryParticipation: true,
        },
      },
    });
    assert.equal(createResponse.status(), 201);
    const createdClass = await createResponse.json();
    assert.equal(createdClass.status, 'open');
    assert.equal(createdClass.moderation_status, 'approved');
    assert.equal(createdClass.feePerSessionMinor, String(fee));
    assert.equal(createdClass.currency, 'VND');
    const classId = createdClass.id;

    const applicationsPath = `/api/classes/${classId}/applications`;
    const applicationIds = [];
    for (const tutor of tutorActors) {
      const response = await tutor.page.request.post(applicationsPath, {
        headers: await csrfHeaders(tutor, live.origin),
        data: { operationId: randomUUID(), offeringId: tutor.offeringId, coverNote: 'Đề xuất nhận lớp đúng mức học phí đã đăng.' },
      });
      assert.equal(response.status(), 201);
      applicationIds.push((await response.json()).id);
    }
    await delay(1100);

    // 1) Short balance must fail with business code INSUFFICIENT_BALANCE and zero side effects.
    assert.equal(await readDbBalance(db, owner.id), String(shortDeposit));
    assert.equal(await readApiBalance(learner), String(shortDeposit));
    const shortOpId = randomUUID();
    const shortAccept = await learner.page.request.post(`${applicationsPath}/${applicationIds[0]}/accept`, {
      headers: await csrfHeaders(learner, live.origin),
      data: { operationId: shortOpId, paymentConsent: true },
    });
    assert.equal(shortAccept.status(), 409);
    const shortBody = await shortAccept.json();
    assert.equal(shortBody.code, 'INSUFFICIENT_BALANCE');

    assert.deepEqual(
      (await db.query('SELECT status, selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows,
      [{ status: 'open', selected_application_id: null }],
    );
    assert.deepEqual(
      (await db.query('SELECT status, selected_at FROM public.class_applications WHERE class_post_id=$1 ORDER BY id', [classId])).rows,
      [{ status: 'submitted', selected_at: null }, { status: 'submitted', selected_at: null }],
    );
    assert.deepEqual((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows, []);
    assert.deepEqual((await db.query('SELECT id FROM public.lessons WHERE learner_id=$1', [owner.id])).rows, []);
    assert.deepEqual((await db.query('SELECT id FROM public.confirmed_schedule_slots WHERE learner_id=$1', [owner.id])).rows, []);
    assert.deepEqual((await db.query('SELECT request_id FROM tnm_private.request_tuition_reservations')).rows, []);
    assert.deepEqual((await db.query('SELECT lesson_id FROM tnm_private.request_tuition_allocations')).rows, []);
    assert.deepEqual((await db.query("SELECT id FROM public.ledger_transactions WHERE transaction_type='escrow_hold'")).rows, []);
    assert.deepEqual(
      (await db.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [owner.id, shortOpId])).rows,
      [],
    );
    await assertLedgerBalanced(db);
    assert.equal(await readDbBalance(db, owner.id), String(shortDeposit));
    assert.equal(await readApiBalance(learner), String(shortDeposit));

    // 2) Top up via authorized simulated deposit fixture so balance covers two full classes (proving concurrency lock, not balance exhaustion).
    await creditSandboxDeposit(db, owner.id, topUpDeposit, 's4-fin09-topup');
    assert.equal(await readDbBalance(db, owner.id), String(fundedBalance));
    assert.equal(await readApiBalance(learner), String(fundedBalance));

    // 3) Submit concurrent accepts for both applicants with valid separate operationIds.
    const acceptHeaders = await csrfHeaders(learner, live.origin);
    const opIds = [randomUUID(), randomUUID()];
    const concurrent = await Promise.all(applicationIds.map(async (applicationId, index) => {
      const response = await learner.page.request.post(`${applicationsPath}/${applicationId}/accept`, {
        headers: acceptHeaders,
        data: { operationId: opIds[index], paymentConsent: true },
      });
      return { index, applicationId, operationId: opIds[index], status: response.status(), body: await response.json() };
    }));

    const winners = concurrent.filter(item => item.status === 200);
    const losers = concurrent.filter(item => item.status !== 200);
    assert.equal(winners.length, 1, `Expected 1 concurrent winner, got ${JSON.stringify(concurrent)}`);
    assert.equal(losers.length, 1, `Expected 1 concurrent loser, got ${JSON.stringify(concurrent)}`);
    const [winner] = winners;
    const [loser] = losers;
    assert.equal(loser.status, 409);
    assert.equal(loser.body.code, 'CLASS_APPLICATION_NOT_SELECTABLE');
    assert.ok(winner.body.requestId, 'Winning accept must return requestId');
    const requestId = winner.body.requestId;
    const winningTutor = teachers[winner.index];
    const losingTutor = teachers[loser.index];

    // Wait for the scheduling worker to bind the winning request and allocate its 4 sessions.
    await expect.poll(async () => {
      const { rows: [row] } = await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [requestId]);
      return row?.status ?? null;
    }, { timeout: 25_000 }).toBe('accepted');

    const schedulingReply = await learner.page.request.get(`/api/requests/${requestId}/scheduling`, { headers: learner.headers });
    assert.equal(schedulingReply.status(), 200);
    const schedulingStatus = await schedulingReply.json();
    assert.equal(schedulingStatus.status, 'completed');
    assert.deepEqual(schedulingStatus.winnerIds, [requestId]);

    const boundSnapshot = await assertBoundInvariants({
      db, learner, owner, classId, requestId, winner, loser, winningTutor, losingTutor,
    });

    // 4) Replay checks: same winner operationId, fresh winner operationId, loser replay, and conflicting operationId reuse.
    const replayHeaders = await csrfHeaders(learner, live.origin);

    const replaySameWinnerOp = await learner.page.request.post(`${applicationsPath}/${winner.applicationId}/accept`, {
      headers: replayHeaders,
      data: { operationId: winner.operationId, paymentConsent: true },
    });
    assert.equal(replaySameWinnerOp.status(), 200);
    assert.equal((await replaySameWinnerOp.json()).requestId, requestId);

    const replayFreshWinnerOp = await learner.page.request.post(`${applicationsPath}/${winner.applicationId}/accept`, {
      headers: replayHeaders,
      data: { operationId: randomUUID(), paymentConsent: true },
    });
    assert.equal(replayFreshWinnerOp.status(), 200);
    assert.deepEqual(await replayFreshWinnerOp.json(), {
      id: requestId, status: 'accepted', feePerSessionMinor: String(fee), currency: 'VND',
    });

    const replayLoser = await learner.page.request.post(`${applicationsPath}/${loser.applicationId}/accept`, {
      headers: replayHeaders,
      data: { operationId: loser.operationId, paymentConsent: true },
    });
    assert.equal(replayLoser.status(), 409);
    assert.equal((await replayLoser.json()).code, 'CLASS_APPLICATION_NOT_SELECTABLE');

    const replayConflictingOp = await learner.page.request.post(`${applicationsPath}/${loser.applicationId}/accept`, {
      headers: replayHeaders,
      data: { operationId: winner.operationId, paymentConsent: true },
    });
    assert.equal(replayConflictingOp.status(), 409);

    assert.deepEqual(
      (await db.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=ANY($2::uuid[])',
        [owner.id, [shortOpId, loser.operationId]])).rows,
      [],
    );

    await assertBoundInvariants({
      db, learner, owner, classId, requestId, winner, loser, winningTutor, losingTutor, snapshot: boundSnapshot,
    });

    console.log('FIN-09 short balance rejected cleanly; concurrent accept bound one winner, one balanced hold, four unique sessions and idempotent replays');
  } finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = originalFetch; }
    }
  }
});
