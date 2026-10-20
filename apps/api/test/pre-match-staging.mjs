// Imported by the root-controlled Staging harness after its project, backup and deployment gates.
// This module never reads credentials, opens a connection, logs in, or runs on import.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const canonicalFee = '200000';
const canonicalSessions = 5;
const canonicalTotal = 1000000n;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const operation = () => ({ operationId: randomUUID() });

export async function createPreMatchFixtures(runtime, { testRun, futureBase = '2031-02-01T00:00:00.000Z' }) {
  assert.match(testRun, /^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  const { tutor, call } = runtime;
  const disciplines = (await call(tutor, 'catalog/disciplines', 200)).data;
  const levels = (await call(tutor, 'catalog/education-levels', 200)).data;
  const discipline = disciplines.find(row => row.level_scheme === 'academic') ?? disciplines[0];
  assert.ok(discipline, 'Active catalog discipline is required');
  const level = levels.find(row => row.is_selectable);
  const offerings = new Map();
  let cursor = Math.max(Date.parse(futureBase), Date.now() + 365 * 86400000);
  const makeDirect = async (label, { feeMinor, sessionCount, startsAt } = {}) => {
    assert.ok(label.startsWith(`${testRun}:`));
    assert.ok(Number.isInteger(sessionCount) && sessionCount > 0 && sessionCount <= 100);
    let offeringId = offerings.get(feeMinor);
    if (!offeringId) {
      const offering = (await call(tutor, 'tutors/me/offerings', 201, { ...operation(), disciplineId: discipline.id,
        title: `${testRun} tuition ${feeMinor}`, description: 'Namespaced authorized Staging synthetic tuition fixture.',
        feePerSessionMinor: feeMinor, sessionMinutes: 15, formats: ['online'], status: 'active',
        ...(['academic', 'mixed'].includes(discipline.level_scheme) && level ? { educationLevelIds: [level.id] } : {}) })).data;
      assert.equal(offering.feePerSessionMinor, feeMinor); offeringId = offering.id; offerings.set(feeMinor, offeringId);
    }
    let first = startsAt ? Date.parse(startsAt) : cursor;
    for (let attempt = 0; attempt < 20; attempt++) {
      const proposed = Array.from({ length: sessionCount }, (_, index) => ({
        startsAt: new Date(first + index * 30 * 60000).toISOString(), endsAt: new Date(first + index * 30 * 60000 + 15 * 60000).toISOString(),
      }));
      const from = new Date(first - 1).toISOString(), to = new Date(Date.parse(proposed.at(-1).endsAt) + 1).toISOString();
      const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const current = (await call(tutor, `tutors/me/availability?${query}`, 200)).data;
      const confirmed = await runtime.asActor(tutor, async tx => (await tx.query(`SELECT EXISTS(
        SELECT 1 FROM public.confirmed_schedule_slots c JOIN public.tutor_profiles t ON t.id=c.tutor_id
        WHERE t.user_id=$1 AND c.status='confirmed' AND c.starts_at<$3::timestamptz AND c.ends_at>$2::timestamptz) AS conflict`,
        [tutor.account.appUserId,from,to])).rows[0].conflict);
      const conflicts = confirmed || current.slots.some(slot => slot.status === 'available' && proposed.some(next => Date.parse(slot.starts_at) < Date.parse(next.endsAt)
        && Date.parse(slot.ends_at) > Date.parse(next.startsAt)));
      if (conflicts) {
        assert.ok(!startsAt, 'Near-term fixture conflicts with an existing slot; never overwrite it');
        first += 86400000; continue;
      }
      const unchanged = current.slots.filter(slot => slot.status === 'available').map(slot => ({ startsAt: slot.starts_at, endsAt: slot.ends_at }));
      assert.ok(unchanged.every(slot => Date.parse(slot.startsAt) >= Date.parse(from) && Date.parse(slot.endsAt) <= Date.parse(to)),
        'Existing availability crosses update boundary; do not edit that range');
      assert.ok(unchanged.length + proposed.length <= 200);
      await call(tutor, 'tutors/me/availability', 200, { expectedRevision: current.availability_revision, from, to,
        slots: [...unchanged, ...proposed].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt)) }, { method: 'PUT' });
      const saved = (await call(tutor, `tutors/me/availability?${query}`, 200)).data;
      const added = proposed.map(slot => saved.slots.find(row => row.status === 'available'
        && Date.parse(row.starts_at) === Date.parse(slot.startsAt) && Date.parse(row.ends_at) === Date.parse(slot.endsAt)));
      assert.ok(added.every(Boolean));
      for (const old of current.slots.filter(slot => slot.status === 'available')) assert.ok(saved.slots.some(slot => slot.id === old.id && slot.status === 'available'));
      if (!startsAt) cursor = Date.parse(proposed.at(-1).endsAt) + 15 * 60000;
      return { offeringId, availabilitySlotIds: added.map(slot => slot.id), startsAt: proposed[0].startsAt, endsAt: proposed.at(-1).endsAt };
    }
    throw new Error('No isolated availability range found without modifying existing slots');
  };
  return { testRun, makeDirect, disciplineId: discipline.id, educationLevelId: level?.id };
}

export async function preparePreMatchCompletion(runtime, fixtures, { labels = ['completion'], leadSeconds = 120 } = {}) {
  assert.ok(leadSeconds >= 60);
  const [{ now }] = (await runtime.db.query('SELECT clock_timestamp() AS now')).rows;
  const prepared = [];
  for (const [index, label] of labels.entries()) {
    const startsAt = new Date(new Date(now).getTime() + leadSeconds * 1000 + index * 16 * 60000).toISOString();
    const fixture = await fixtures.makeDirect(`${fixtures.testRun}:${label}`, { feeMinor: canonicalFee, sessionCount: 1, startsAt });
    const request = (await runtime.call(runtime.learner, 'requests', 201, { ...operation(), offeringId: fixture.offeringId,
      availabilitySlotIds: fixture.availabilitySlotIds, format: 'online', goal: `${fixtures.testRun}:${label}` })).data;
    await runtime.call(runtime.learner, `requests/${request.id}/fund`, 200, operation());
    await runtime.call(runtime.tutor, `requests/${request.id}/accept`, 200, {});
    const lessons = await runtime.asActor(runtime.learner, async client => (await client.query(
      'SELECT id,starts_at,ends_at,fee_per_session_minor::text AS fee FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id', [request.id])).rows);
    assert.equal(lessons.length, 1); assert.equal(lessons[0].fee, canonicalFee);
    prepared.push({ label, requestId: request.id, ...lessons[0] });
    runtime.objects.completionLessons = [...prepared];
    runtime.save('objects.json', runtime.objects);
  }
  return prepared;
}

/**
 * runtime: { db: pg.Pool, asActor(client,work(conn)), learner, tutor, call(client,path,status|statuses,body?), record(label,result,extra?), wait? }
 * fixtures: { testRun, makeDirect(label,{feeMinor,sessionCount,startsAt?}), application?, offer?, maxExpiryWaitMs? }
 * makeDirect must provision only the authorized pair and return {requestId} or
 * {offeringId,availabilitySlotIds}; all offerings and immutable session prices must match its inputs.
 * Optional application={classId,applicationId}; offer={offerId}; both must be namespaced five-session 200k fixtures.
 */
export async function runPreMatchStaging(runtime, fixtures) {
  const { db, learner, tutor, call, record } = runtime;
  const { testRun, makeDirect } = fixtures;
  assert.match(testRun, /^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  assert.equal(typeof makeDirect, 'function');
  assert.notEqual(learner.account.appUserId, tutor.account.appUserId);
  const pending = new Set();
  const requestIds = [];
  const operationIds = [];
  const fundingTimes = [];
  const wait = runtime.wait ?? delay;
  const mark = (label, extra = {}) => record(label, 'PASS', extra);

  async function facts(id, receiptIds = []) {
    return runtime.asActor(learner, async client => {
      const [request] = (await client.query(`SELECT id,status,fee_per_session_minor::text AS fee,currency,goal,
        (SELECT count(*)::int FROM public.request_schedule_slots WHERE request_id=r.id) AS sessions,
        (SELECT count(*)::int FROM public.lessons WHERE request_id=r.id) AS lessons,
        (SELECT count(*)::int FROM public.confirmed_schedule_slots WHERE request_id=r.id) AS confirmed,
        tnm_private.request_tuition_summary(r.id) AS funding
        FROM public.tutoring_requests r WHERE id=$1 AND learner_id=$2
        AND EXISTS(SELECT 1 FROM public.tutor_profiles t WHERE t.id=r.tutor_id AND t.user_id=$4)
        AND (r.goal LIKE $3 OR EXISTS(SELECT 1 FROM public.class_posts p WHERE p.id=r.class_post_id AND p.learning_goal LIKE $3)
          OR EXISTS(SELECT 1 FROM public.tutor_offerings o WHERE o.id=r.offering_id AND o.title LIKE $5))`,
      [id, learner.account.appUserId, `${testRun}:%`, tutor.account.appUserId, `${testRun} %`])).rows;
      assert.ok(request, 'Expected an owned namespaced request');
      const escrows = (await client.query(`SELECT o.id,o.lesson_id,o.amount_minor::text AS amount,o.status,o.initial_transaction_id,
        l.fee_per_session_minor::text AS fee,l.status AS lesson_status
        FROM tnm_private.wallet_sandbox_operations o JOIN public.lessons l ON l.id=o.lesson_id
        WHERE l.request_id=$1 AND o.owner_user_id=$2 ORDER BY o.id`, [id, learner.account.appUserId])).rows;
      const ledger = (await client.query(`SELECT t.id,t.transaction_type,t.idempotency_key,t.status,
        COALESCE(sum(e.amount_minor),0)::text AS net,count(e.id)::int AS entries
        FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
        WHERE t.reference_id=$1 GROUP BY t.id ORDER BY t.id`, [id])).rows;
      const audits = await runtime.readRequestAudits(id);
      const receipts = receiptIds.length ? (await client.query(`SELECT operation_id,operation_kind,response FROM public.core_api_mutation_receipts
        WHERE actor_user_id=$1 AND operation_id=ANY($2::uuid[]) ORDER BY operation_id`, [learner.account.appUserId, receiptIds])).rows : [];
      for (const posting of ledger) {
        assert.equal(posting.net, '0'); assert.equal(posting.entries, 2); assert.equal(posting.status, 'posted');
      }
      return { ...request, escrows, ledger, audits, receipts };
    });
  }

  async function available() {
    const wallet = (await call(learner, 'wallet/me', 200)).data;
    const account = wallet.data.find(row => row.currency === 'VND');
    assert.ok(account); return BigInt(account.balance_minor);
  }

  async function make(label, { feeMinor = canonicalFee, sessionCount = canonicalSessions, startsAt } = {}) {
    const fixture = await makeDirect(`${testRun}:${label}`, { feeMinor, sessionCount, startsAt });
    let id = fixture.requestId;
    if (!id) {
      assert.equal(fixture.availabilitySlotIds.length, sessionCount);
      const result = await call(learner, 'requests', 201, { ...operation(), offeringId: fixture.offeringId,
        availabilitySlotIds: fixture.availabilitySlotIds, format: 'online', goal: `${testRun}:${label}` });
      id = result.data.id;
    }
    pending.add(id); requestIds.push(id);
    runtime.objects.preMatch = { testRun, requestIds: [...requestIds], operationIds: [...operationIds] };
    runtime.save('objects.json', runtime.objects);
    const state = await facts(id);
    assert.equal(state.fee, feeMinor); assert.equal(state.sessions, sessionCount);
    assert.equal(state.status, 'pending'); assert.equal(state.funding.fundingStatus, 'unfunded');
    assert.equal(state.lessons, 0); assert.equal(state.confirmed, 0); assert.equal(state.ledger.length, 0);
    return id;
  }

  // Respect the deployed 20/minute command limit; do not change guard configuration for concurrency tests.
  async function fundingWindow(count = 1) {
    assert.ok(count >= 1 && count <= 20);
    while (true) {
      const cutoff = Date.now() - 61000;
      while (fundingTimes[0] < cutoff) fundingTimes.shift();
      if (fundingTimes.length + count <= 20) break;
      await wait(Math.min(2000, Math.max(1, fundingTimes[0] + 61001 - Date.now())));
    }
    for (let index = 0; index < count; index++) fundingTimes.push(Date.now());
  }

  async function fund(id, body = operation(), statuses = 200, paced = true) {
    if (paced) await fundingWindow();
    operationIds.push(body.operationId);
    return call(learner, `requests/${id}/fund`, statuses, body);
  }

  async function cancel(id) {
    await call(learner, `requests/${id}/cancel`, 200, {});
    pending.delete(id);
  }

  function checkHeld(state, status = 'reserved', count = canonicalSessions, fee = canonicalFee) {
    assert.equal(state.funding.fundingStatus, status);
    assert.equal(state.funding.amountMinor, (BigInt(fee) * BigInt(count)).toString());
    assert.equal(state.funding.currency, 'VND'); assert.equal(state.funding.sessionCount, count);
    assert.equal(state.ledger.filter(row => row.transaction_type === 'escrow_hold').length, 1);
    assert.equal(state.audits.filter(row => row.action === 'request.tuition.reserved').length, 1);
  }

  function checkBound(state) {
    checkHeld(state, 'bound'); assert.equal(state.status, 'accepted');
    assert.equal(state.lessons, canonicalSessions); assert.equal(state.confirmed, canonicalSessions);
    assert.equal(state.escrows.length, canonicalSessions);
    for (const escrow of state.escrows) {
      assert.equal(escrow.amount, canonicalFee); assert.equal(escrow.fee, canonicalFee);
      assert.equal(escrow.status, 'held'); assert.equal(escrow.lesson_status, 'scheduled');
    }
    assert.equal(new Set(state.escrows.map(row => row.initial_transaction_id)).size, 1);
    assert.equal(state.escrows[0].initial_transaction_id, state.ledger.find(row => row.transaction_type === 'escrow_hold').id);
    assert.equal(state.audits.filter(row => row.action === 'request.tuition.bound').length, 1);
  }

  async function budgetCases() {
    const original = await available();
    assert.ok(original > canonicalTotal, 'Fixture must have enough available money for a temporary ballast hold');
    const ballastFee = original - canonicalTotal;
    assert.ok(ballastFee <= 50000000n, 'Ballast must satisfy the existing sandbox per-session cap');
    const ballast = await make('temporary-budget-reserve', { feeMinor: ballastFee.toString(), sessionCount: 1 });
    await fund(ballast); assert.equal(await available(), canonicalTotal);

    const exact = await make('exact-one-million');
    assert.equal(await available(), canonicalTotal, 'Pending creation must not debit a wallet');
    const unfunded = await call(tutor, `requests/${exact}/accept`, 409, {});
    assert.equal(unfunded.data.code, 'TUITION_NOT_FUNDED');
    const body = operation();
    const first = await fund(exact, body);
    assert.equal(first.data.amountMinor, canonicalTotal.toString()); assert.equal(await available(), 0n);
    assert.deepEqual((await fund(exact, body)).data, first.data);
    const held = await facts(exact, [body.operationId]); checkHeld(held);
    assert.equal(held.receipts.length, 1); assert.equal(held.receipts[0].operation_kind, 'request_tuition_funding');
    assert.equal(held.lessons, 0); assert.equal(held.confirmed, 0);
    const denied = await make('insufficient-whole-class');
    const failedBody = operation(); const failure = await fund(denied, failedBody, 409);
    assert.equal(failure.data.code, 'INSUFFICIENT_BALANCE');
    const deniedState = await facts(denied, [failedBody.operationId]);
    assert.equal(deniedState.funding.fundingStatus, 'unfunded'); assert.equal(deniedState.ledger.length, 0);
    assert.equal(deniedState.lessons, 0); assert.equal(deniedState.receipts.length, 0); assert.equal(deniedState.audits.length, 0);
    for (const [kind, source] of [['application', fixtures.application], ['offer', fixtures.offer]]) {
      if (!source) continue;
      const receipt = { ...operation(), paymentConsent: true };
      operationIds.push(receipt.operationId);
      const path = kind === 'application' ? `classes/${source.classId}/applications/${source.applicationId}/accept`
        : `commercial-offers/${source.offerId}/accept`;
      const failed = await call(learner, path, 409, receipt);
      assert.equal(failed.data.code, 'INSUFFICIENT_BALANCE');
      await runtime.asActor(learner, async client => {
        const sql = kind === 'application' ? `SELECT a.status,p.status AS class_status,p.selected_application_id,
          (SELECT count(*)::int FROM public.tutoring_requests WHERE class_application_id=a.id) AS requests
          FROM public.class_applications a JOIN public.class_posts p ON p.id=a.class_post_id
          WHERE a.id=$1 AND p.learner_id=$2 AND p.learning_goal LIKE $3`
          : `SELECT o.status,o.accepted_at,(SELECT count(*)::int FROM public.tutoring_requests WHERE commercial_offer_id=o.id) AS requests
          FROM public.commercial_offers o JOIN public.messages m ON m.id=o.source_message_id
          WHERE o.id=$1 AND o.learner_user_id=$2 AND (m.body LIKE $3 OR EXISTS(
            SELECT 1 FROM public.class_posts p WHERE p.id=o.class_post_id AND p.learning_goal LIKE $3))`;
        const [state] = (await client.query(sql, [kind === 'application' ? source.applicationId : source.offerId,
          learner.account.appUserId, `${testRun}:%`])).rows;
        assert.ok(state, 'Expected a namespaced acceptance source'); assert.equal(state.requests, 0);
        if (kind === 'application') {
          assert.equal(state.status, 'submitted'); assert.equal(state.class_status, 'open'); assert.equal(state.selected_application_id, null);
        } else { assert.equal(state.status, 'pending'); assert.equal(state.accepted_at, null); }
        const [count] = (await client.query(`SELECT count(*)::int AS count FROM public.core_api_mutation_receipts
          WHERE actor_user_id=$1 AND operation_id=$2`, [learner.account.appUserId, receipt.operationId])).rows;
        assert.equal(count.count, 0);
      });
      assert.equal(await available(), 0n);
      mark(`B: underfunded ${kind} acceptance rolls back source selection, request and operation receipt`);
    }
    await cancel(exact); await cancel(exact); assert.equal(await available(), canonicalTotal);
    const refunded = await facts(exact); assert.equal(refunded.funding.fundingStatus, 'refunded');
    assert.equal(refunded.ledger.filter(row => row.transaction_type === 'refund').length, 1);
    assert.equal(refunded.audits.filter(row => row.action === 'request.tuition.refunded').length, 1);
    await cancel(denied); mark('B: exact balance, no partial hold, receipt replay and one-time pending refund');

    for (const concurrency of [2, 5, 10, 20]) {
      const ids = [];
      for (let index = 0; index < concurrency; index++) ids.push(await make(`fund-race-${concurrency}-${index}`));
      const inputs = ids.map(() => operation()); await fundingWindow(concurrency);
      const results = await Promise.all(ids.map((id, index) => fund(id, inputs[index], [200, 409], false)));
      assert.equal(results.filter(row => row.status === 200).length, 1);
      assert.equal(results.filter(row => row.data.code === 'INSUFFICIENT_BALANCE').length, concurrency - 1);
      assert.equal(await available(), 0n);
      for (const [index, id] of ids.entries()) {
        const state = await facts(id, [inputs[index].operationId]);
        if (results[index].status === 200) { checkHeld(state); assert.equal(state.receipts.length, 1); }
        else { assert.equal(state.funding.fundingStatus, 'unfunded'); assert.equal(state.ledger.length, 0); assert.equal(state.receipts.length, 0); }
        assert.equal(state.lessons, 0); assert.equal(state.confirmed, 0);
        await cancel(id);
      }
      assert.equal(await available(), canonicalTotal);
      mark(`C: ${concurrency} simultaneous different-request funding attempts cannot double-spend`);
    }
    await cancel(ballast); assert.equal(await available(), original);
    mark('B/C: temporary budget reservations fully restored through pending cancellation');
  }

  async function matchingCases() {
    const id = await make('direct-funded-match'); const before = await available();
    await fund(id); assert.equal(await available(), before - canonicalTotal);
    await call(tutor, `requests/${id}/accept`, 200, {}); pending.delete(id);
    checkBound(await facts(id)); assert.equal(await available(), before - canonicalTotal);
    await call(tutor, `requests/${id}/accept`, 200, {});
    checkBound(await facts(id)); assert.equal(await available(), before - canonicalTotal);
    await call(learner, `requests/${id}/cancel`, 409, {});
    mark('D: five-session direct match binds the one full hold without another debit; accepted retry is stable');

    const race = await make('funded-accept-cancel-race'); const raceBefore = await available();
    await fund(race);
    const outcomes = await Promise.all([
      call(tutor, `requests/${race}/accept`, [200, 409], {}),
      call(learner, `requests/${race}/cancel`, [200, 409], {}),
    ]);
    assert.deepEqual(outcomes.map(row => row.status).sort(), [200, 409]);
    const state = await facts(race); pending.delete(race);
    if (state.status === 'accepted') { checkBound(state); assert.equal(await available(), raceBefore - canonicalTotal); }
    else {
      assert.equal(state.status, 'cancelled'); assert.equal(state.funding.fundingStatus, 'refunded');
      assert.equal(state.lessons, 0); assert.equal(state.confirmed, 0); assert.equal(state.escrows.length, 0);
      assert.equal(state.ledger.filter(row => row.transaction_type === 'refund').length, 1);
      assert.equal(await available(), raceBefore);
    }
    mark('D: funded accept versus cancellation has one complete outcome and no partial lesson set');

    for (const [label, source] of [['application', fixtures.application], ['offer', fixtures.offer]]) {
      if (!source) { record(`D: ${label} acceptance`, 'BLOCKED', { reason: 'Root-managed namespaced fixture not supplied' }); continue; }
      const path = label === 'application' ? `classes/${source.classId}/applications/${source.applicationId}/accept`
        : `commercial-offers/${source.offerId}/accept`;
      const receipt = { ...operation(), paymentConsent: true };
      const beforeMatch = await available();
      for (const paymentConsent of [undefined, false, 'true']) await call(learner, path, 400, { ...receipt, paymentConsent });
      assert.equal(await available(), beforeMatch);
      const accepted = (await call(learner, path, 200, receipt)).data;
      requestIds.push(accepted.id); operationIds.push(receipt.operationId);
      assert.deepEqual((await call(learner, path, 200, receipt)).data, accepted);
      checkBound(await facts(accepted.id, [receipt.operationId]));
      assert.equal(await available(), beforeMatch - canonicalTotal);
      mark(`D: ${label} acceptance requires explicit consent and atomically reserves/binds once`);
    }
  }

  async function rollbackCase() {
    const id = await make('transaction-rollback'); const before = await available();
    const client = await db.connect();
    await client.query('BEGIN');
    try {
      await client.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner.account.appUserId]);
      const [reserved] = (await client.query('SELECT tnm_private.reserve_request_tuition($1::uuid) AS funding', [id])).rows;
      assert.equal(reserved.funding.amountMinor, canonicalTotal.toString());
      await assert.rejects(() => client.query('SELECT 1/0'), error => error.code === '22012');
    } finally { await client.query('ROLLBACK'); client.release(); }
    const state = await facts(id);
    assert.equal(state.funding.fundingStatus, 'unfunded'); assert.equal(state.ledger.length, 0);
    assert.equal(state.audits.length, 0); assert.equal(state.lessons, 0); assert.equal(state.confirmed, 0);
    assert.equal(await available(), before); await cancel(id);
    mark('C: rollback after real reservation leaves no hold, ledger posting, audit or confirmed session');
  }

  async function expiryCase() {
    const [{ now }] = (await db.query('SELECT clock_timestamp() AS now')).rows;
    const startsAt = new Date(new Date(now).getTime() + 90000).toISOString();
    const id = await make('autonomous-expiry', { startsAt }); const before = await available();
    await fund(id); const held = await facts(id); checkHeld(held);
    const deadline = Date.parse(held.funding.expiresAt);
    assert.ok(deadline > Date.now());
    const maximumWait = fixtures.maxExpiryWaitMs ?? 210000;
    assert.ok(deadline - Date.now() < maximumWait - 60000, 'Fixture expiry must be reachable without editing its immutable schedule');
    const end = Date.now() + maximumWait;
    let state = held;
    while (Date.now() < end) {
      await wait(2000);
      state = await facts(id);
      if (state.funding.fundingStatus === 'expired') break;
    }
    assert.equal(state.funding.fundingStatus, 'expired', 'Autonomous expiry worker did not release the due hold');
    assert.equal(state.status, 'pending'); assert.equal(state.lessons, 0); assert.equal(state.confirmed, 0);
    assert.equal(state.ledger.filter(row => row.transaction_type === 'refund').length, 1);
    assert.equal(state.audits.filter(row => row.action === 'request.tuition.expired').length, 1);
    assert.equal(await available(), before);
    const late = await fund(id, operation(), 409); assert.equal(late.data.code, 'FUNDING_EXPIRED');
    await cancel(id); assert.equal(await available(), before);
    mark('D: earliest original session deadline expires and refunds once without traffic-triggered mutation');
  }

  try {
    const groups = fixtures.groups ?? ['budget', 'rollback', 'matching', 'expiry'];
    if (groups.includes('budget')) await budgetCases();
    if (groups.includes('rollback')) await rollbackCase();
    if (groups.includes('matching')) await matchingCases();
    if (groups.includes('expiry')) await expiryCase();
    return { testRun, requestIds, operationIds };
  } finally {
    for (const id of pending) {
      try {
        const state = await facts(id);
        if (state.status === 'pending') await cancel(id);
      } catch (error) {
        record('Namespaced pending request cleanup', 'FAIL', { requestId: id, code: error.code ?? error.name });
      }
    }
  }
}
