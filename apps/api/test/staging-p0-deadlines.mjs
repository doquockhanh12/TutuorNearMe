import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
import { createPreMatchFixtures } from './pre-match-staging.mjs';
const parent = 'p0-closeout-20261019T052200';
const objects = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${parent}/objects.json`, import.meta.url)));
const r = await createStagingRuntime({ testRun: `${parent}-deadlines` });
try {
  for (const actor of [r.learner, r.tutor]) await r.login(actor);
  const deadline = new Date(Date.parse(objects.uiDispute.ends_at) + 120000).toISOString();
  assert.ok(Date.parse(deadline) > Date.now() + 60000);
  const factory = await createPreMatchFixtures(r, { testRun: r.testRun });
  const slot = await factory.makeDirect(`${r.testRun}:expiry`, { feeMinor: '200000', sessionCount: 1, startsAt: deadline });
  const ids = [];
  for (const action of ['accept', 'cancel']) {
    const id = (await r.call(r.learner, 'requests', 201, { operationId: randomUUID(), offeringId: slot.offeringId,
      availabilitySlotIds: slot.availabilitySlotIds, format: 'online', goal: `${r.testRun}:expiry-${action}` })).data.id;
    await r.call(r.learner, `requests/${id}/fund`, 200, { operationId: randomUUID() }); ids.push(id);
  }
  r.objects.deadlines = { deadline, requestIds: ids }; r.save('objects.json', r.objects);
  r.record('Expiry race requests fully reserved; waiting for natural DB deadline', 'PASS', r.objects.deadlines);
  const [{ now }] = (await r.db.query('SELECT clock_timestamp() AS now')).rows;
  await r.wait(Math.max(0, Date.parse(deadline) - new Date(now).getTime() - 100));
  const balance = async () => BigInt((await r.db.query("SELECT balance_minor::text AS amount FROM public.financial_account_balances WHERE owner_user_id=$1 AND account_type='user_available'", [r.learner.account.appUserId])).rows[0].amount);
  const before = await balance(), start = Date.now();
  const expiry = id => r.asActor(r.learner, tx => tx.query('SELECT clock_timestamp() AS executed_at,tnm_private.expire_request_tuition($1::uuid) AS expired', [id]));
  const [accept, expireAccept, cancel, expireCancel] = await Promise.all([
    r.request(r.tutor, 'POST', `requests/${ids[0]}/accept`, { body: {} }), expiry(ids[0]),
    r.request(r.learner, 'POST', `requests/${ids[1]}/cancel`, { body: {} }), expiry(ids[1]),
  ]);
  assert.ok([200, 409].includes(accept.status)); assert.equal(cancel.status, 200);
  const states = await r.asActor(r.learner, tx => tx.query(`SELECT r.id,r.status,tnm_private.request_tuition_summary(r.id) AS funding,
    (SELECT count(*) FROM public.lessons WHERE request_id=r.id)::int AS lessons,
    (SELECT count(*) FROM public.ledger_transactions WHERE reference_id=r.id AND transaction_type='refund')::int AS refunds
    FROM public.tutoring_requests r WHERE id=ANY($1::uuid[]) ORDER BY id`, [ids]));
  const accepted = states.rows.find(x => x.id === ids[0]), cancelled = states.rows.find(x => x.id === ids[1]);
  assert.equal(cancelled.status, 'cancelled'); assert.ok(['expired', 'refunded'].includes(cancelled.funding.fundingStatus));
  assert.equal(cancelled.lessons, 0); assert.equal(cancelled.refunds, 1);
  if (accepted.status === 'accepted') { assert.equal(accepted.funding.fundingStatus, 'bound'); assert.equal(accepted.lessons, 1); assert.equal(accepted.refunds, 0); }
  else { assert.equal(accepted.funding.fundingStatus, 'expired'); assert.equal(accepted.lessons, 0); assert.equal(accepted.refunds, 1); }
  assert.equal(await balance(), before + (accepted.status === 'accepted' ? 200000n : 400000n));
  r.record('Expiry vs real HTTP accept and cancel: each request has one consistent financial outcome', 'PASS',
    { workers: 4, durationMs: Date.now() - start, accept: { status: accept.status, code: accept.data?.code, requestId: accept.requestId },
      cancel: { status: cancel.status, code: cancel.data?.code, requestId: cancel.requestId },
      expiry: [expireAccept.rows[0], expireCancel.rows[0]], states: states.rows, availableMinor: (await balance()).toString(),
      limitation: 'Dispatch is near the real deadline; exact microsecond clock equality is not controlled or claimed.' });
  if (accepted.status !== 'accepted') await r.call(r.learner, `requests/${ids[0]}/cancel`, 200, {});
  await r.integrity('Deadline accept/cancel/expiry races reconciled');
} catch (error) {
  r.record('Deadline closeout failed', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 200) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
