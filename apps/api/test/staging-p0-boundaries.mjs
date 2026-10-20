import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
import { createPreMatchFixtures } from './pre-match-staging.mjs';

const r = await createStagingRuntime({ testRun: process.env.TNM_E2E_RUN ?? 'p0-closeout-20261019T052200' });
assert.match(r.testRun, /^p0-closeout-[A-Za-z0-9_-]{6,80}$/);
try {
  for (const actor of [r.learner, r.tutor]) await r.login(actor);
  const fixtures = await createPreMatchFixtures(r, { testRun: r.testRun, futureBase: '2038-01-01T00:00:00.000Z' });
  if (process.argv.includes('--transport')) {
    const f = await fixtures.makeDirect(`${r.testRun}:transport-disconnect`, { feeMinor: '200000', sessionCount: 2 });
    const requestId = (await r.call(r.learner, 'requests', 201, { operationId: randomUUID(), offeringId: f.offeringId,
      availabilitySlotIds: f.availabilitySlotIds, format: 'online', goal: `${r.testRun}:transport-disconnect` })).data.id;
    const operationId = randomUUID(); r.objects.transport = { requestId, operationId }; r.save('objects.json', r.objects);
    const path = `/api/requests/${requestId}/fund`;
    let committedResponse = false;
    const proxy = http.createServer(async (req, res) => {
      try {
        assert.equal(req.method, 'POST'); assert.equal(req.url, path);
        const chunks = []; for await (const chunk of req) chunks.push(chunk);
        const headers = { ...req.headers }; delete headers.host; delete headers.connection; delete headers['content-length'];
        const upstream = await fetch(`http://127.0.0.1:3000${path}`, { method: 'POST', headers, body: Buffer.concat(chunks), signal: AbortSignal.timeout(35000) });
        const data = await upstream.json();
        assert.equal(upstream.status, 200); assert.equal(data.fundingStatus, 'reserved');
        const receipt = await r.asActor(r.learner, tx => tx.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2', [r.learner.account.appUserId, operationId]));
        assert.equal(receipt.rows.length, 1);
        committedResponse = true;
        r.record('Upstream HTTP committed full hold and receipt before downstream socket destruction', 'PASS', { requestId, operationId, upstreamStatus: upstream.status, httpRequestId: upstream.headers.get('x-request-id') });
        res.socket.destroy();
      } catch (error) { res.statusCode = 503; res.end('Controlled proxy precondition failed'); }
    });
    await new Promise(resolve => proxy.listen(3002, '127.0.0.1', resolve));
    try {
      await assert.rejects(fetch(`http://127.0.0.1:3002${path}`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173',
        'Content-Type': 'application/json', Cookie: [...r.learner.jar].map(([k, v]) => `${k}=${v}`).join('; '), 'X-CSRF-Token': r.learner.csrf },
        body: JSON.stringify({ operationId }), signal: AbortSignal.timeout(35000) }), error => error instanceof TypeError);
      assert.equal(committedResponse, true);
      const afterCommit = await r.securitySnapshot();
      const retry = (await r.call(r.learner, `requests/${requestId}/fund`, 200, { operationId })).data;
      assert.equal(retry.fundingStatus, 'reserved'); assert.equal(retry.amountMinor, '400000');
      assert.deepEqual(await r.securitySnapshot(), afterCommit);
      const ledger = await r.db.query('SELECT id FROM public.ledger_transactions WHERE reference_id=$1 AND transaction_type=$2', [requestId, 'escrow_hold']);
      assert.equal(ledger.rows.length, 1);
      r.record('Actual lost HTTP response after commit: same operation retry returns one posting', 'PASS', { requestId, operationId, ledgerTransactionId: ledger.rows[0].id });
      await r.call(r.learner, `requests/${requestId}/cancel`, 200, {});
    } finally { await new Promise(resolve => proxy.close(resolve)); }
  } else if (process.argv.includes('--funding-admission')) {
    const f = await fixtures.makeDirect(`${r.testRun}:unfunded-admission`, { feeMinor: '200000', sessionCount: 1 });
    const id = (await r.call(r.learner, 'requests', 201, { operationId: randomUUID(), offeringId: f.offeringId,
      availabilitySlotIds: f.availabilitySlotIds, format: 'online', goal: `${r.testRun}:unfunded-admission` })).data.id;
    r.objects.unfundedAdmission = { requestId: id }; r.save('objects.json', r.objects);
    const before = await r.securitySnapshot();
    const denied = await r.call(r.tutor, `requests/${id}/accept`, 409, {});
    assert.equal(denied.data.code, 'TUITION_NOT_FUNDED');
    const facts = await r.asActor(r.learner, tx => tx.query("SELECT r.status,tnm_private.request_tuition_summary(r.id) AS funding,(SELECT count(*) FROM public.lessons WHERE request_id=r.id)::int AS lessons,(SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id=r.id)::int AS confirmed FROM public.tutoring_requests r WHERE r.id=$1", [id]));
    assert.equal(facts.rows[0].status, 'pending'); assert.equal(facts.rows[0].funding.fundingStatus, 'unfunded');
    assert.equal(facts.rows[0].lessons, 0); assert.equal(facts.rows[0].confirmed, 0); assert.deepEqual(await r.securitySnapshot(), before);
    await r.call(r.learner, `requests/${id}/cancel`, 200, {});
    assert.equal((await r.db.query('SELECT count(*)::int AS n FROM public.ledger_transactions WHERE reference_id=$1', [id])).rows[0].n, 0);
    const other = r.clients.outsiderTutor; await r.login(other);
    const lessonId = r.objects.uiDispute.id;
    const [{ notEnded }] = (await r.db.query('SELECT ends_at>clock_timestamp() AS "notEnded" FROM public.lessons WHERE id=$1', [lessonId])).rows;
    assert.equal(notEnded, true, 'This negative case must run before the naturally ending fixture');
    const beforeEarly = await r.securitySnapshot();
    await r.call(other, `lessons/${lessonId}/evidence/upload-intent`, 409, { operationId: randomUUID() });
    await r.call(r.tutor, `lessons/${lessonId}/evidence/upload-intent`, 404, { operationId: randomUUID() });
    const state = (await r.call(other, `lessons/${lessonId}/completion`, 200)).data;
    assert.equal(state.evidence.length, 0); assert.equal(state.status, 'scheduled'); assert.equal(state.escrow.status, 'held');
    await r.call(other, `wallet/me/escrows/${state.escrow.id}/settle`, 403, { operationId: randomUUID() });
    assert.deepEqual(await r.securitySnapshot(), beforeEarly);
    r.record('Fresh unfunded request cannot match; unpaid cancellation posts nothing; early/cross-Tutor evidence and self-settlement denied', 'PASS', { requestId: id, lessonId });
  } else if (process.argv.includes('--ui-prepare')) {
    assert.ok(!r.objects.uiDispute, 'Do not overwrite a confirmed UI lesson');
    if (r.objects.uiBooking) {
      const oldId = r.objects.uiBooking.requestId;
      const old = await r.asActor(r.learner, tx => tx.query('SELECT status,goal FROM public.tutoring_requests WHERE id=$1 AND learner_id=$2', [oldId, r.learner.account.appUserId]));
      assert.equal(old.rows[0]?.goal, `${r.testRun}:ui-booking`); assert.equal(old.rows[0].status, 'pending');
      await r.call(r.learner, `requests/${oldId}/cancel`, 200, {});
      (r.objects.uiBookingHistory ??= []).push(oldId);
    }
    const f = await fixtures.makeDirect(`${r.testRun}:ui-booking`, { feeMinor: '150000', sessionCount: 1 });
    r.objects.uiBooking = { requestId: (await r.call(r.learner, 'requests', 201, { operationId: randomUUID(), offeringId: f.offeringId,
      availabilitySlotIds: f.availabilitySlotIds, format: 'online', goal: `${r.testRun}:ui-booking` })).data.id };
    r.save('objects.json', r.objects);
    const other = r.clients.outsiderTutor; await r.login(other);
    const otherFixtures = await createPreMatchFixtures({ ...r, tutor: other }, { testRun: r.testRun });
    const incomplete = await r.asActor(r.learner, tx => tx.query("SELECT r.id FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id WHERE r.learner_id=$1 AND t.user_id=$2 AND r.goal=$3 AND r.status='pending'", [r.learner.account.appUserId, other.account.appUserId, `${r.testRun}:ui-dispute`]));
    for (const old of incomplete.rows) await r.call(r.learner, `requests/${old.id}/cancel`, 200, {});
    const [{ now }] = (await r.db.query('SELECT clock_timestamp() AS now')).rows;
    const busy = await r.asActor(r.learner, tx => tx.query("SELECT starts_at,ends_at FROM public.confirmed_schedule_slots WHERE learner_id=$1 AND status='confirmed' AND ends_at>$2 AND starts_at<$2::timestamptz+interval '2 hours' ORDER BY starts_at", [r.learner.account.appUserId, now]));
    let next = new Date(now).getTime() + 120000;
    for (const slot of busy.rows) if (new Date(slot.starts_at).getTime() < next + 900000 && new Date(slot.ends_at).getTime() > next) next = new Date(slot.ends_at).getTime() + 60000;
    const near = await otherFixtures.makeDirect(`${r.testRun}:ui-dispute`, { feeMinor: '200000', sessionCount: 1,
      startsAt: new Date(next).toISOString() });
    const requestId = (await r.call(r.learner, 'requests', 201, { operationId: randomUUID(), offeringId: near.offeringId,
      availabilitySlotIds: near.availabilitySlotIds, format: 'online', goal: `${r.testRun}:ui-dispute` })).data.id;
    r.objects.uiDisputePending = { requestId }; r.save('objects.json', r.objects);
    await r.call(r.learner, `requests/${requestId}/fund`, 200, { operationId: randomUUID() });
    await r.call(other, `requests/${requestId}/accept`, 200, {});
    const lesson = (await r.asActor(r.learner, tx => tx.query('SELECT id,starts_at,ends_at FROM public.lessons WHERE request_id=$1', [requestId]))).rows[0];
    r.objects.uiDispute = { ...lesson, requestId, tutorEmail: other.account.email }; r.save('objects.json', r.objects);
    r.record('UI fixture ready: unpaid direct request and naturally ending funded second-Tutor lesson', 'PASS', { uiBooking: r.objects.uiBooking, uiDispute: r.objects.uiDispute });
  } else if (process.argv.includes('--class-prepare')) {
    const other = r.clients.outsiderTutor; await r.login(other);
    const second = await createPreMatchFixtures({ ...r, tutor: other }, { testRun: r.testRun, futureBase: '2039-01-01T00:00:00.000Z' });
    const a = await fixtures.makeDirect(`${r.testRun}:two-tutor-class`, { feeMinor: '200000', sessionCount: 2 });
    const b = await second.makeDirect(`${r.testRun}:two-tutor-class`, { feeMinor: '200000', sessionCount: 2, startsAt: a.startsAt });
    const slots = (await r.call(r.tutor, `tutors/me/availability?from=${encodeURIComponent(a.startsAt)}&to=${encodeURIComponent(a.endsAt)}`, 200)).data.slots.filter(x => a.availabilitySlotIds.includes(x.id));
    const body = { operationId: randomUUID(), disciplineId: fixtures.disciplineId, title: `${r.testRun} competing eligible Tutors`,
      learningGoal: `${r.testRun}:two-tutor-class`, feePerSessionMinor: '200000', sessionMinutes: 15, format: 'online',
      ...(fixtures.educationLevelId ? { educationLevelIds: [fixtures.educationLevelId] } : {}), slots: slots.map(x => ({ startsAt: x.starts_at, endsAt: x.ends_at })) };
    const created = (await r.call(r.learner, 'classes', 201, body)).data;
    r.objects.twoTutors = { classId: created.id, learningGoal: body.learningGoal, offerings: [a.offeringId, b.offeringId],
      tutorUserIds: [r.tutor.account.appUserId, other.account.appUserId] }; r.save('objects.json', r.objects);
    r.record('Two eligible Tutors retain independent offering/availability; class awaits scoped fixture moderation', 'NOT RUN', r.objects.twoTutors);
  } else if (process.argv.includes('--class-race')) {
    const fixture = r.objects.twoTutors; assert.ok(fixture);
    const other = r.clients.outsiderTutor; await r.login(other);
    const actors = [r.tutor, other], applications = [];
    for (let i = 0; i < actors.length; i++) applications.push((await r.call(actors[i], `classes/${fixture.classId}/applications`, 201,
      { operationId: randomUUID(), offeringId: fixture.offerings[i], coverNote: `${r.testRun}: accept exact Learner price and schedule; no negotiation.` })).data.id);
    fixture.applications = applications; r.save('objects.json', r.objects);
    const before = BigInt((await r.call(r.learner, 'wallet/me', 200)).data.data.find(x => x.currency === 'VND').balance_minor);
    const started = Date.now();
    const responses = await Promise.all(applications.map(id => r.request(r.learner, 'POST', `classes/${fixture.classId}/applications/${id}/accept`,
      { body: { operationId: randomUUID(), paymentConsent: true } })));
    assert.equal(responses.filter(x => x.status === 200).length, 1); assert.equal(responses.filter(x => x.status === 409).length, 1);
    const matches = await r.asActor(r.learner, tx => tx.query("SELECT r.id,r.status,(SELECT count(*) FROM public.lessons WHERE request_id=r.id)::int AS lessons,tnm_private.request_tuition_summary(r.id) AS funding FROM public.tutoring_requests r WHERE class_post_id=$1", [fixture.classId]));
    assert.equal(matches.rows.length, 1); const match = matches.rows[0]; assert.equal(match.status, 'accepted'); assert.equal(match.lessons, 2);
    assert.equal(match.funding.fundingStatus, 'bound'); assert.equal(match.funding.amountMinor, '400000');
    const after = BigInt((await r.call(r.learner, 'wallet/me', 200)).data.data.find(x => x.currency === 'VND').balance_minor);
    assert.equal(before - after, 400000n);
    fixture.result = { requestId: match.id, durationMs: Date.now() - started, responses: responses.map((x, i) => ({ tutorUserId: fixture.tutorUserIds[i], status: x.status, code: x.data?.code, requestId: x.requestId })) };
    r.save('objects.json', r.objects); r.record('Two distinct eligible Tutor applications: concurrent Learner accepts yield one funded match and one debit', 'PASS', fixture.result);
  } else throw new Error('Choose an explicit financial boundary phase');
  await r.integrity('After targeted financial boundary tests');
} catch (error) {
  r.record('Financial boundary closeout stopped', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 240) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
