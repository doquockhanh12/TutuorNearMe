// Real runtime role privilege probes. Every write probe rolls back and uses
// either WHERE false or missing mandatory fields; no fixture/history deletion.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import pg from 'pg';
if (process.env.TNM_ATTENDANCE_STAGING_GO !== 'yes')
  throw Error('Explicit Staging approval required');
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
assert.equal(
  decodeURIComponent(new URL(env.DATABASE_URL).username),
  'tnm_backend.gxplhjprdiomwdrmjwge',
);
assert.equal(
  new URL(env.SUPABASE_URL).hostname,
  'gxplhjprdiomwdrmjwge.supabase.co',
);
const db = new pg.Client({ connectionString: env.DATABASE_URL }),
  checks = [];
await db.connect();
try {
  assert.equal(
    (await db.query('SELECT current_user role')).rows[0].role,
    'tnm_backend',
  );
  await db.query('BEGIN');
  for (const table of [
    'tnm_private.lesson_attendance_captures',
    'tnm_private.lesson_attendance_gps_attempts',
  ]) {
    for (const [name, sql] of [
      ['read', `SELECT * FROM ${table} LIMIT 1`],
      ['insert', `INSERT INTO ${table} DEFAULT VALUES`],
      ['delete', `DELETE FROM ${table} WHERE false`],
    ]) {
      await db.query('SAVEPOINT denied');
      let code;
      try {
        await db.query(sql);
      } catch (error) {
        code = error.code;
      }
      await db.query('ROLLBACK TO SAVEPOINT denied');
      checks.push({
        table,
        operation: name,
        expected: '42501',
        actual: code ?? 'unexpected_success',
        result: code === '42501' ? 'PASS' : 'FAIL',
      });
    }
  }
  await db.query('SAVEPOINT legacy');
  let code;
  try {
    await db.query(
      "SELECT tnm_private.lesson_workflow('1baac0d2-a9e4-43fe-9198-38357c27a7dd','159b4aba-912e-4b5f-9bc1-c1fa784b8f8d','attendance','{}')",
    );
  } catch (error) {
    code = error.code;
  }
  await db.query('ROLLBACK TO SAVEPOINT legacy');
  checks.push({
    operation: 'legacy attendance bypass',
    expected: 'AT020',
    actual: code ?? 'unexpected_success',
    result: code === 'AT020' ? 'PASS' : 'FAIL',
  });
  assert.ok(checks.every((c) => c.result === 'PASS'));
} finally {
  await db.query('ROLLBACK');
  await db.end();
  fs.writeFileSync(
    new URL(
      '../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/runtime-privileges.json',
      import.meta.url,
    ),
    JSON.stringify(
      { project: 'gxplhjprdiomwdrmjwge', at: new Date().toISOString(), checks },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      pass: checks.filter((c) => c.result === 'PASS').length,
      fail: checks.filter((c) => c.result === 'FAIL').length,
    }),
  );
}
