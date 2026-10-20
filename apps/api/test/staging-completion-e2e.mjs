// Imported by the root-owned Staging runner; no login, execution or clock changes at import.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const op = () => ({ operationId: randomUUID() });
function crc32(bytes) { let crc = 0xffffffff; for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), crc = Buffer.alloc(4); size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, crc]); }
export function stagingEvidencePng(red = 30) {
  const header = Buffer.alloc(13); header.writeUInt32BE(2, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, red, 100, 70, 255, 60, 120, 80, 255]))), chunk('IEND', Buffer.alloc(0))]);
}
function imageForm(bytes = stagingEvidencePng(), type = 'image/png') { const form = new FormData(); form.append('file', new Blob([bytes], { type }), 'synthetic-test.png'); return form; }

/** lessons: [{label:'approval'|'admin-refund'|'admin-release',id}]. All must already be fully funded. */
export async function runCompletionStaging(r, lessons = []) {
  assert.equal(r.projectRef ?? r.project, 'axluynjbepziayabjlnv', 'Refusing non-staging target');
  const { learner, tutor, admin, outsiderLearner } = r.clients;
  const record = (label, result = 'PASS', extra = {}) => r.record(label, result, extra);
  const blocked = label => record(label, 'BLOCKED', { reason: 'Required existing authenticated identity or real lesson fixture absent' });
  const input = Array.isArray(lessons) ? lessons : Object.entries(lessons).map(([label, value]) => ({ label, ...(typeof value === 'string' ? { id: value } : value) }));
  const selected = ['approval', 'admin-refund', 'admin-release'].map(label => input.find(row => row.label === label));
  if (selected.some(row => !row?.id)) { blocked('E/F/G/H: three naturally ending funded lesson fixtures'); return; }
  assert.equal(new Set(selected.map(row => row.id)).size, 3);
  const objects = { testRunId: r.testRun, lessons: {}, payouts: [], operations: [] };
  const save = () => r.save('completion-objects.local.json', objects);
  const remember = (client, path, body) => {
    if (body?.operationId) { objects.operations.push({ actor: client?.role, path, operationId: body.operationId,
      decision: body.decision, outcome: body.outcome, evidenceIds: body.evidenceIds }); save(); }
  };
  let lastEvidenceUploadAt = 0;
  const call = (client, path, status, body, options) => {
    remember(client, path, body);
    if (/\/evidence\/[^/]+\/content$/.test(path)) lastEvidenceUploadAt = Date.now();
    return r.call(client, path, status, body, options);
  };
  const request = (client, path, body) => { remember(client, path, body); return r.request(client, 'POST', path, { body }); };
  const state = async lesson => (await call(learner, `lessons/${lesson.id}/completion`, 200)).data;
  const earnings = async () => (await call(tutor, 'wallet/me/earnings', 200)).data;
  const wallet = async client => BigInt((await call(client, 'wallet/me', 200)).data.data.find(row => row.currency === 'VND').balance_minor);
  const initialEarnings = await earnings();
  const initialWithdrawable = BigInt(initialEarnings.withdrawableEarningsMinor);
  const initialSettled = BigInt(initialEarnings.settledEarningsMinor);
  assert.ok(initialWithdrawable < 30000000n, 'Fixture-cash rejection needs less than 30m attributable earnings');
  await call(tutor, 'payout-requests', 409, { ...op(), amountMinor: '30000000', currency: 'VND' });
  record('H: the 30m fixture wallet balance is not withdrawable teaching income');
  const rows = (await r.db.query(`SELECT l.id,l.request_id,l.learner_id,l.tutor_id,l.starts_at,l.ends_at,l.fee_per_session_minor::text AS fee,t.user_id AS tutor_user_id
    FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.id=ANY($1::uuid[])`, [selected.map(row => row.id)])).rows;
  assert.equal(rows.length, 3, 'All provided lesson IDs must exist');
  for (const lesson of selected) {
    Object.assign(lesson, rows.find(row => row.id === lesson.id));
    assert.equal(lesson.learner_id, learner.account.appUserId);
    assert.equal(lesson.tutor_user_id, tutor.account.appUserId);
    assert.ok(new Date(lesson.ends_at) - new Date(lesson.starts_at) >= 15 * 60000, 'Real lesson duration must be at least 15 minutes');
    const current = await state(lesson); assert.equal(current.escrow?.status, 'held');
    assert.equal(current.escrow.amount_minor, lesson.fee);
    lesson.escrowId = current.escrow.id;
    objects.lessons[lesson.label] = { id: lesson.id, requestId: lesson.request_id, escrowId: lesson.escrowId, fee: lesson.fee, startsAt: lesson.starts_at, endsAt: lesson.ends_at };
  }
  save();

  const waitForEnd = async lesson => {
    for (;;) {
      const [clock] = (await r.db.query('SELECT clock_timestamp() AS now,ends_at FROM public.lessons WHERE id=$1', [lesson.id])).rows;
      const remaining = new Date(clock.ends_at).getTime() - new Date(clock.now).getTime();
      if (remaining < 0) break;
      console.log(`WAIT ${lesson.label}: ${Math.ceil(remaining / 1000)}s until natural DB ends_at`);
      await r.wait(Math.min(remaining + 100, 30000));
    }
  };
  const reviewBody = decision => ({ ...op(), decision, assessment: `${r.testRun}: reviewed the lesson report, evidence and agreed learning outcomes.`, rating: 1 });
  const resolveBody = outcome => ({ ...op(), outcome, reason: `${r.testRun}: reviewed participant evidence and assessment; full ${outcome} decision.` });
  const rollback = async (actor, lesson, action, body) => {
    const before = await r.securitySnapshot(), beforeState = await state(lesson);
    await assert.rejects(r.asActor(actor, async tx => {
      await tx.query('SELECT tnm_private.lesson_workflow($1::uuid,$2::uuid,$3,$4::jsonb) AS data',
        [actor.account.appUserId, lesson.id, action, JSON.stringify(body)]);
      await tx.query('SELECT 1/0');
    }), error => error.code === '22012', 'Workflow must succeed before intentional transaction failure');
    assert.deepEqual(await r.securitySnapshot(), before);
    assert.deepEqual(await state(lesson), beforeState);
    record(`${lesson.label}: actual ${action} rolls back workflow and posted ledger on transaction failure`);
  };
  const upload = async (actor, lesson) => {
    const intent = (await call(actor, `lessons/${lesson.id}/evidence/upload-intent`, 201, op())).data;
    await call(actor, `lessons/${lesson.id}/evidence/${intent.evidenceId}/content`, 201, imageForm());
    objects.lessons[lesson.label].evidenceIds ??= [];
    objects.lessons[lesson.label].evidenceIds.push(intent.evidenceId); save();
    return intent.evidenceId;
  };
  let signedEvidence;
  const prepare = async (lesson, detailed = false) => {
    await waitForEnd(lesson);
    // Content uploads share an IP throttle even when all lesson end times have already passed.
    const cooldown = lastEvidenceUploadAt + 61000 - Date.now();
    if (cooldown > 0) await r.wait(cooldown);
    let evidenceId;
    if (detailed) {
      const intent = (await call(tutor, `lessons/${lesson.id}/evidence/upload-intent`, 201, op())).data;
      evidenceId = intent.evidenceId;
      const path = `lessons/${lesson.id}/evidence/${evidenceId}/content`;
      await call(tutor, path, 400, new FormData());
      await call(tutor, path, 400, imageForm(Buffer.from('<svg onload="alert(1)"/>')));
      await call(tutor, path, 400, imageForm(stagingEvidencePng(), 'image/jpeg'));
      await call(tutor, path, 413, imageForm(Buffer.alloc(5242881)));
      await call(learner, path, 404, imageForm());
      await call(tutor, path, 201, imageForm());
      await call(tutor, path, 409, imageForm(stagingEvidencePng(31)));
      await call(tutor, path, 201, imageForm());
      await call(learner, `lessons/${lesson.id}/evidence/${evidenceId}`, 404);
      objects.lessons[lesson.label].evidenceIds = [evidenceId]; save();
    } else evidenceId = await upload(tutor, lesson);
    const report = { ...op(), report: `${r.testRun}: synthetic Staging lesson completed; agreed exercises and learning outcomes reviewed.`, evidenceIds: [evidenceId] };
    await call(learner, `lessons/${lesson.id}/completion-submit`, 403, report);
    await call(tutor, `lessons/${lesson.id}/completion-submit`, 400, { ...report, evidenceIds: [] });
    await call(tutor, `lessons/${lesson.id}/completion-submit`, 400, { ...report, report: '' });
    // The workflow rejects unknown evidence as invalid input (TF001), before any submission is written.
    await call(tutor, `lessons/${lesson.id}/completion-submit`, 400, { ...op(), report: report.report, evidenceIds: [randomUUID()] });
    await call(tutor, `lessons/${lesson.id}/completion-submit`, 400, { ...report, status: 'completed', amountMinor: '1' });
    await call(tutor, `lessons/${lesson.id}/completion-submit`, 200, report);
    const submitted = await r.securitySnapshot();
    await call(tutor, `lessons/${lesson.id}/completion-submit`, 200, report);
    assert.deepEqual(await r.securitySnapshot(), submitted);
    assert.equal((await state(lesson)).status, 'awaiting_learner_confirmation');
    await call(tutor, `wallet/me/escrows/${lesson.escrowId}/settle`, 403, op());
    await call(learner, `payments/${lesson.escrowId}/refund-request`, 409,
      { ...op(), reason: 'Completion funds require an authorized dispute decision' });
    if (outsiderLearner) {
      await call(outsiderLearner, `lessons/${lesson.id}/completion`, 404);
      await call(outsiderLearner, `lessons/${lesson.id}/evidence/${evidenceId}`, 404);
      await call(outsiderLearner, `lessons/${lesson.id}/evidence/upload-intent`, 404, op());
    } else blocked(`${lesson.label}: foreign real lesson/evidence access`);
    if (detailed) {
      const signed = (await call(learner, `lessons/${lesson.id}/evidence/${evidenceId}`, 200)).data;
      assert.equal(signed.expiresIn, 60);
      signedEvidence = { url: signed.url, issuedAt: Date.now() };
      const url = new URL(signed.url); assert.equal(url.hostname, 'axluynjbepziayabjlnv.supabase.co');
      assert.ok(url.pathname.startsWith('/storage/v1/object/sign/lesson-evidence-private/'));
      const content = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
      assert.equal(content.status, 200);
      assert.equal(createHash('sha256').update(Buffer.from(await content.arrayBuffer())).digest('hex'), createHash('sha256').update(stagingEvidencePng()).digest('hex'));
      url.pathname = url.pathname.replace('/object/sign/', '/object/public/'); url.search = '';
      const publicRead = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
      assert.ok([400, 401, 403, 404].includes(publicRead.status));
      record('E: evidence content immutable; participant signed access succeeds; public bucket access denied');
    }
    return evidenceId;
  };
  const assertFinal = async (lesson, status) => {
    const final = await state(lesson); assert.equal(final.escrow.status, status);
    const [posting] = (await r.db.query(`SELECT count(*)::int AS count,COALESCE(sum(e.amount_minor) FILTER(WHERE e.amount_minor>0),0)::text AS amount
      FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
      WHERE t.reference_id=$1::uuid AND t.status='posted' AND t.transaction_type IN('lesson_settlement','refund')`, [lesson.escrowId])).rows;
    // Each balanced two-entry transaction contributes two rows to this join.
    assert.equal(posting.count, 2); assert.equal(posting.amount, lesson.fee);
    record(`${lesson.label}: exactly one full-fee ${status} ledger result`);
  };
  const adminResolve = async (lesson, outcome, concurrent = false) => {
    if (!admin?.authenticated) { blocked(`${lesson.label}: authenticated Admin full ${outcome}`); return false; }
    const current = await state(lesson); assert.equal(current.escrow.status, 'disputed');
    const disputeId = current.dispute.id, body = resolveBody(outcome);
    objects.lessons[lesson.label].disputeId = disputeId; save();
    const resolution = { ...body, disputeId };
    await rollback(admin, lesson, 'resolve', resolution);
    await call(tutor, `admin/finance/disputes/${disputeId}/resolve`, 403, body);
    await call(admin, `admin/finance/disputes/${disputeId}`, 200);
    const beforeWallet = await wallet(outcome === 'refund' ? learner : tutor);
    let winner = body;
    if (concurrent) {
      const attempts = [body, resolveBody(outcome)];
      const results = await Promise.all(attempts.map(input => request(admin, `admin/finance/disputes/${disputeId}/resolve`, input)));
      assert.deepEqual(results.map(row => row.status).sort(), [201, 409]);
      winner = attempts[results.findIndex(row => row.status === 201)];
      record('G: concurrent resolutions by the same authenticated Admin post one result');
      blocked('G: concurrent resolution by two distinct Admin identities');
    } else await call(admin, `admin/finance/disputes/${disputeId}/resolve`, 201, body);
    await call(admin, `admin/finance/disputes/${disputeId}/resolve`, 201, winner);
    await call(admin, `admin/finance/disputes/${disputeId}/resolve`, 409,
      resolveBody(outcome === 'release' ? 'refund' : 'release'));
    assert.equal(await wallet(outcome === 'refund' ? learner : tutor), beforeWallet + BigInt(lesson.fee));
    await assertFinal(lesson, outcome === 'release' ? 'settled' : 'refunded');
    return true;
  };

  const [approval, refund, release] = selected;
  const [clock] = (await r.db.query('SELECT clock_timestamp() AS now')).rows;
  if (new Date(approval.ends_at) > new Date(clock.now)) {
    await call(tutor, `lessons/${approval.id}/evidence/upload-intent`, 409, op());
    record('E: evidence cannot be submitted before natural DB ends_at');
  } else blocked('E: pre-end evidence admission (lesson already ended)');
  await prepare(approval, true);
  const approve = reviewBody('approve'), dispute = reviewBody('dispute');
  await call(tutor, `lessons/${approval.id}/completion-review`, 403, approve);
  await call(learner, `lessons/${approval.id}/completion-review`, 403, approve, { csrf: false });
  await rollback(learner, approval, 'review', approve);
  let firstFinished = false;
  const first = request(learner, `lessons/${approval.id}/completion-review`, approve).finally(() => { firstFinished = true; });
  await r.wait(20);
  const overlap = !firstFinished;
  const second = request(learner, `lessons/${approval.id}/completion-review`, dispute);
  const race = await Promise.all([first, second]);
  assert.deepEqual(race.map(row => row.status).sort(), [200, 409]);
  record('F: approve-vs-dispute race selects exactly one transition', 'PASS', { overlappingRequests: overlap, winner: race[0].status === 200 ? 'approve' : 'dispute' });
  if (!overlap) record('F: measured overlapping approve-vs-dispute requests', 'BLOCKED', { reason: 'First real HTTP request finished before the second was dispatched' });
  const firstApproved = race[0].status === 200;
  await call(learner, `lessons/${approval.id}/completion-review`, 200, firstApproved ? approve : dispute);
  if (firstApproved) await assertFinal(approval, 'settled');
  else if (!await adminResolve(approval, 'release', true)) return objects;

  await prepare(refund);
  if (signedEvidence) {
    const remaining = signedEvidence.issuedAt + 61000 - Date.now();
    if (remaining > 0) await r.wait(remaining);
    const expired = await fetch(signedEvidence.url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
    assert.ok([400, 401, 403, 404].includes(expired.status));
    record('E: original signed evidence URL expires after its real 60-second lifetime');
  }
  await call(learner, `lessons/${refund.id}/completion-review`, 200, reviewBody('dispute'));
  const responseEvidence = await upload(learner, refund);
  await call(tutor, `lessons/${refund.id}/evidence/${responseEvidence}`, 404);
  await call(learner, `lessons/${refund.id}/disputes/evidence`, 201, { ...op(), evidenceId: responseEvidence });
  await call(tutor, `lessons/${refund.id}/evidence/${responseEvidence}`, 200);
  if (!await adminResolve(refund, 'refund')) return objects;

  await prepare(release);
  if (firstApproved) {
    await call(learner, `lessons/${release.id}/completion-review`, 200, reviewBody('dispute'));
    if (!await adminResolve(release, 'release', true)) return objects;
  } else {
    const body = reviewBody('approve');
    await Promise.all([call(learner, `lessons/${release.id}/completion-review`, 200, body), call(learner, `lessons/${release.id}/completion-review`, 200, body)]);
    await assertFinal(release, 'settled');
    blocked('G: concurrent resolutions by two distinct Admin identities');
  }
  const earned = BigInt(approval.fee) + BigInt(release.fee);
  const after = await earnings();
  assert.equal(BigInt(after.settledEarningsMinor), initialSettled + earned);
  assert.equal(BigInt(after.withdrawableEarningsMinor), initialWithdrawable + earned);
  record('F/G: two confirmed settlements add exactly their fees; full refund creates no earnings');
  await r.integrity('E/F/G completion, disputes and finality');

  const available = BigInt(after.withdrawableEarningsMinor), raceAmount = available / 2n + 1n;
  if (available + 1n <= 50000000n) await call(tutor, 'payout-requests', 409,
    { ...op(), amountMinor: (available + 1n).toString(), currency: 'VND' });
  else blocked('H: valid-size payout exceeding attributable earnings');
  if (raceAmount <= 50000000n && raceAmount <= available) {
    const results = await Promise.all([0, 1].map(() => request(tutor, 'payout-requests',
      { ...op(), amountMinor: raceAmount.toString(), currency: 'VND' })));
    assert.deepEqual(results.map(row => row.status).sort(), [201, 409]);
    const pending = results.find(row => row.status === 201).data;
    objects.payouts.push(pending); save();
    assert.equal(BigInt((await earnings()).withdrawableEarningsMinor), available - raceAmount);
    await call(tutor, `payout-requests/${pending.id}/cancel`, 201, op());
    assert.equal(BigInt((await earnings()).withdrawableEarningsMinor), available);
    record('H: concurrent payouts cannot double-spend; legitimate cancellation restores eligibility');
  } else blocked('H: concurrent >half-eligible payouts within sandbox amount limit');
  const amount = (available < 10000n ? available : 10000n).toString();
  if (BigInt(amount) < 1n) { blocked('H: positive confirmed earnings for provider lifecycle'); return objects; }
  const createPayout = async () => {
    const payout = (await call(tutor, 'payout-requests', 201, { ...op(), amountMinor: amount, currency: 'VND' })).data;
    objects.payouts.push(payout); save(); return payout;
  };
  const failed = await createPayout(); await r.provider(failed, 'failed');
  assert.equal(BigInt((await earnings()).withdrawableEarningsMinor), available);
  const paid = await createPayout(), eventId = randomUUID();
  await r.provider(paid, 'succeeded', { eventId });
  const credited = await r.securitySnapshot();
  await r.provider(paid, 'succeeded', { eventId });
  assert.deepEqual(await r.securitySnapshot(), credited);
  assert.equal(BigInt((await earnings()).withdrawableEarningsMinor), available - BigInt(amount));
  await call(tutor, `payout-requests/${paid.id}/cancel`, 409, op());
  record('H: failed payout restores earnings; duplicate success consumes attributed earnings once');
  const [attribution] = (await r.asActor(tutor, tx => tx.query(`SELECT count(*)::int AS count,COALESCE(sum(amount_minor::bigint),0)::text AS amount
    FROM tnm_private.tutor_earning_history($1::uuid,51,0,'desc',NULL,NULL) WHERE lesson_id=ANY($2::uuid[])`,
    [tutor.account.appUserId, selected.map(row => row.id)]))).rows;
  assert.equal(attribution.count, 2); assert.equal(attribution.amount, earned.toString());
  record('H: new earning lots trace to exactly two confirmed lesson settlements, excluding fixture balance');
  await r.integrity('H payouts and earning attribution'); save();
  return objects;
}
