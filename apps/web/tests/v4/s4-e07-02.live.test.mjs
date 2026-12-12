import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { db, learner, live, post } from './s2-learner-direct-fixture.mjs';

// The profile injects a signer scoped to its isolated, loopback-only backend.
// No key is exposed to this test or persisted in evidence.
test('TE-E07-02: signed simulator replay and disabled PayOS preserve one credit', { timeout: 120_000 }, async () => {
  assert.equal(process.env.TNM_S4_SIMULATED, '1');
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
  const sign = globalThis[Symbol.for('tnm.s4.sign')];
  assert.equal(typeof sign, 'function', 'isolated simulator signer is required');

  const amount = '10000';
  const initialBalance = BigInt(await balance());
  const intent = await post(learner, '/api/payments/intents', {
    operationId: randomUUID(), amountMinor: amount, currency: 'VND',
  }, 201);
  assert.equal(intent.status, 'pending');
  const body = Buffer.from(JSON.stringify({ eventId: intent.id, operationId: intent.id,
    status: 'succeeded', amountMinor: amount, currency: 'VND' }));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signedHeaders = { 'Content-Type': 'application/json', 'X-Provider-Timestamp': timestamp,
    'X-Provider-Signature': sign(timestamp, body) };
  const webhook = headers => learner.page.request.post('/api/payments/webhooks/provider', {
    headers, data: body.toString('utf8'),
  });
  const before = await snapshot(intent.id);
  const invalid = await webhook({ ...signedHeaders, 'X-Provider-Signature': '0'.repeat(64) });
  assert.equal(invalid.status(), 401);
  assert.equal((await invalid.json()).code, 'INVALID_PROVIDER_SIGNATURE');
  const payos = await learner.page.request.post('/api/payments/webhooks/payos', {
    headers: { 'Content-Type': 'application/json' }, data: {},
  });
  assert.equal(payos.status(), 401);
  assert.equal((await payos.json()).code, 'INVALID_PROVIDER_SIGNATURE');
  assert.deepEqual(await snapshot(intent.id), before, 'invalid callbacks must not alter finance state');
  assert.equal(BigInt(await balance()), initialBalance);

  const csrf = await learner.page.request.get('/api/auth/csrf/session', { headers: learner.headers });
  assert.equal(csrf.status(), 200);
  const { csrfToken } = await csrf.json();
  const [first, duplicate, processed] = await Promise.all([
    webhook(signedHeaders), webhook(signedHeaders),
    learner.page.request.post(`/api/payments/${intent.id}/process`, {
      headers: { ...learner.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
      data: { operationId: randomUUID() },
    }),
  ]);
  assert.equal(first.status(), 200);
  assert.equal(duplicate.status(), 200);
  assert.equal(processed.status(), 201);
  assert.equal((await processed.json()).status, 'succeeded');
  const eventResults = await Promise.all([first.json(), duplicate.json()]);
  assert.ok(eventResults.every(result => result.received === true));
  assert.ok(eventResults.some(result => result.duplicate === true));
  const settled = await snapshot(intent.id);
  assert.equal(settled.operation.status, 'succeeded');
  assert.equal(settled.events, 1);
  assert.equal(settled.transactions.length, 1);
  assert.deepEqual(settled.transactions[0], { status: 'posted', type: 'deposit', entries: ['-10000', '10000'] });
  assert.equal(BigInt(await balance()) - initialBalance, BigInt(amount));

  const replay = await webhook(signedHeaders);
  assert.equal(replay.status(), 200);
  assert.equal((await replay.json()).duplicate, true);
  assert.deepEqual(await snapshot(intent.id), settled, 'replay must not alter event, operation or ledger');
  assert.equal(BigInt(await balance()) - initialBalance, BigInt(amount));
});

async function balance() {
  const { rows: [row] } = await db.query(`SELECT coalesce(sum(e.amount_minor),0)::text AS amount
    FROM public.financial_accounts a JOIN public.ledger_entries e ON e.financial_account_id=a.id
    JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted'
    WHERE a.owner_user_id=$1 AND a.account_type='user_available' AND a.currency='VND'`, [learner.id]);
  return row.amount;
}

async function snapshot(id) {
  const { rows: [operation] } = await db.query(`SELECT status,final_transaction_id FROM tnm_private.wallet_sandbox_operations WHERE id=$1`, [id]);
  const { rows: [count] } = await db.query(`SELECT count(*)::int AS n FROM tnm_private.wallet_sandbox_events WHERE operation_id=$1`, [id]);
  const { rows: transactions } = await db.query(`SELECT t.status,t.transaction_type AS type,
    array_agg(e.amount_minor::text ORDER BY e.amount_minor) AS entries
    FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
    WHERE t.reference_id=$1 GROUP BY t.id ORDER BY t.id`, [id]);
  return { operation, events: count.n, transactions };
}


