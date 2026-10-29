// Read-only/rolled-back probes using the real restricted runtime connection. No provider requests.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
const env = { ...dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url))), ...process.env };
const auth = new URL(env.SUPABASE_URL), url = new URL(env.DATABASE_URL);
assert.equal(auth.origin, 'https://gxplhjprdiomwdrmjwge.supabase.co');
assert.equal(decodeURIComponent(url.username), 'tnm_backend.gxplhjprdiomwdrmjwge');
assert.ok(url.hostname.endsWith('.pooler.supabase.com'));
const db = new pg.Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 8000, statement_timeout: 8000 });
const checks = [];
try {
  await db.connect();
  assert.equal((await db.query('select current_user as name')).rows[0].name, 'tnm_backend');
  async function denied(name, sql, args, expected) {
    await db.query('BEGIN');
    try { await db.query(sql, args); assert.fail(`${name}: unexpectedly allowed`); }
    catch (e) { assert.equal(e.code, expected, `${name}: unexpected database error code`); checks.push({ name, result: 'PASS', sqlstate: expected }); }
    finally { await db.query('ROLLBACK'); }
  }
  await denied('direct_ledger_write', "insert into public.ledger_transactions(transaction_type,currency,idempotency_key) values('deposit','VND',$1)", ['payos-runtime-denied-'+randomUUID()], '42501');
  await denied('private_mapping_read', 'select * from tnm_private.payos_topups limit 1', [], '42501');
  await denied('unexposed_helper', 'select tnm_private.payos_topup_result($1::uuid)', [randomUUID()], '42501');
  await denied('missing_actor_binding', "select tnm_private.payos_topup_prepare($1::uuid,$2::uuid,'10000','VND')", [randomUUID(),randomUUID()], 'TP002');
  await denied('nonexistent_receipt_cannot_post', "select tnm_private.payos_topup_post($1::uuid,'PAID',$2,1,'10000','10000','10000')", [randomUUID(),'a'.repeat(32)], 'TP003');
  const candidates = await db.query("select id from public.users where role in ('learner','tutor') limit 1");
  if (candidates.rows.length) {
    await db.query('BEGIN');
    try {
      await db.query("select set_config('tnm.actor_user_id',$1,true)", [candidates.rows[0].id]);
      try { await db.query("select tnm_private.payos_topup_prepare($1::uuid,$2::uuid,'10000','VND')", [candidates.rows[0].id,randomUUID()]); assert.fail('Unverified account unexpectedly allowed'); }
      catch (e) { assert.equal(e.code,'TP002'); checks.push({name:'unverified_existing_account',result:'PASS',sqlstate:e.code}); }
    } finally { await db.query('ROLLBACK'); }
  } else checks.push({name:'unverified_existing_account',result:'BLOCKED',reason:'No visible test account'});
  console.log(JSON.stringify({ role: 'tnm_backend', checks }));
} catch (e) {
  console.error(JSON.stringify({ result: 'FAIL', error: e.name, code: e.code ?? null })); process.exitCode = 1;
} finally { await db.end(); }
