import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadContext, pool } from './runtime.mjs';
import { down, up } from './stack.mjs';

export async function snapshot(ctx) {
  const db = pool(ctx);
  try {
    const tables = ['users', 'learner_profiles', 'tutor_profiles', 'tutor_offerings', 'class_listing_prices',
      'tutor_availability_slots', 'class_posts', 'class_applications', 'tutoring_requests', 'lessons',
      'financial_accounts', 'ledger_transactions', 'ledger_entries'];
    const result = {};
    for (const table of tables) result[table] = (await db.query(`SELECT count(*)::int AS count,
      md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'')) AS digest FROM public.${table} t`)).rows[0];
    result.authIdentities = (await db.query(`SELECT count(*)::int AS count,
      md5(coalesce(string_agg(id::text||email||encrypted_password,',' ORDER BY id),'')) AS digest
      FROM auth.users WHERE email ~ '^(learner|tutor)[0-9]{2}@example[.]test$'`)).rows[0];
    result.credentialsDigest = createHash('sha256').update(readFileSync(ctx.accountsPath)).digest('hex');
    return result;
  } finally { await db.end(); }
}

export async function verifyPersistence() {
  const ctx = await loadContext(), before = await snapshot(ctx);
  await down(); await up();
  const after = await snapshot(await loadContext()); assert.deepEqual(after, before);
  const report = { status: 'PASS', check: 'Actual stop/start preserves business rows, Auth password hashes and credentials file', before, after };
  writeFileSync(`${ctx.artifactDir}/persistence-results.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
