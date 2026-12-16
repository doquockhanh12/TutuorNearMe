import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { db, learner, live, post } from './s2-learner-direct-fixture.mjs';

const simulated = process.env.TNM_S4_SIMULATED === '1';
test(`S4 profile [${simulated ? 'simulated' : 'original'}]: loopback health, authentication and finance policy`, { timeout: 120_000 }, async () => {
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
  const { rows: [identity] } = await db.query("SELECT current_setting('listen_addresses') AS addresses, current_database() AS database");
  assert.equal(identity.addresses, '127.0.0.1');
  assert.equal(identity.database, 'tnm_s1_auth');
  assert.equal((await fetch(live.origin + '/')).status, 200);
  assert.equal((await fetch(live.origin + '/api/health')).status, 401);
  assert.equal((await learner.page.request.get('/api/health', { headers: learner.headers })).status(), 200);
  const health = await learner.page.request.get('/api/health/db', { headers: learner.headers });
  assert.equal(health.status(), 200);
  assert.equal((await health.json()).database, 'connected');
  assert.equal((await fetch(live.origin + '/api/charity-fund/balance')).status, 401);
  const charity = await learner.page.request.get('/api/charity-fund/balance', { headers: learner.headers });
  assert.equal(charity.status(), simulated ? 200 : 503);
  if (!simulated) {
    await post(learner, `/api/payments/${randomUUID()}/process`, {operationId: randomUUID()}, 503);
    return;
  }
  const sign = globalThis[Symbol.for('tnm.s4.sign')];
  assert.equal(typeof sign, 'function');
  assert.match(sign(String(Math.floor(Date.now() / 1000)), Buffer.from('{}')), /^[a-f0-9]{64}$/);
  const { rows: [balance] } = await db.query(`SELECT round(coalesce(sum(balance_exact),0),2)::text AS balance FROM public.financial_account_balances WHERE account_type='tutor_reward_sandbox_donation' AND owner_user_id IS NULL AND currency='VND'`);
  assert.equal((await charity.json()).balanceExact, balance.balance);
  const created = await post(learner, '/api/payments/intents', {operationId:randomUUID(), amountMinor:'10000', currency:'VND'}, 201);
  assert.equal(created.status, 'pending');
  const result = await post(learner, `/api/payments/${created.id}/process`, {operationId:randomUUID()}, 201);
  assert.equal(result.status, 'succeeded');
  const { rows } = await db.query('SELECT status FROM tnm_private.wallet_sandbox_operations WHERE id=$1', [created.id]);
  assert.equal(rows[0].status, 'succeeded');
});


