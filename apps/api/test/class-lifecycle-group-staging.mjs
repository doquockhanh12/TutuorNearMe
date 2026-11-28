import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parse } from 'dotenv';
import pg from 'pg';

// Exercise the production read projection. No persistent fixture or real Lesson is created.
const source = readFileSync(new URL('../src/lessons/lessons.service.ts', import.meta.url), 'utf8');
const start = source.indexOf('WITH slots AS (');
assert.ok(start >= 0);
const variables = [];
const sql = source.slice(start, source.indexOf('`;', start)).replace(/\$\{([\w.]+)\}/g, (_, key) => {
  variables.push(key);
  return '$' + variables.length;
});
const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const url = new URL(config.TNM_STAGING_RUNTIME_DATABASE_URL);
assert.equal(url.username, 'tnm_backend.gxplhjprdiomwdrmjwge');
assert.equal(url.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.ok(['require', 'verify-full'].includes(url.searchParams.get('sslmode')));
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 10000 });
const request = randomUUID(), tutor = randomUUID(), profile = randomUUID(), learner = randomUUID();
const ids = Array.from({length:4}, () => randomUUID());
const values = (id, role, actor) => variables.map(key => ({
  'row.request_id': request, id, 'user.role': role, 'user.userId': actor,
})[key]);
try {
  await db.connect();
  await db.query('BEGIN READ ONLY');
  // Execute against real relations first to catch missing runtime grants.
  assert.equal((await db.query(sql, values(ids[0], 'learner', learner))).rowCount, 0);
  await db.query('ROLLBACK');
  await db.query('BEGIN');
  await db.query(`CREATE TEMP TABLE lessons(id uuid,request_id uuid,learner_id uuid,tutor_id uuid,
    confirmed_schedule_slot_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
    CREATE TEMP TABLE confirmed_schedule_slots (LIKE lessons);
    CREATE TEMP TABLE tutoring_requests(id uuid,status text);
    CREATE TEMP TABLE tutor_profiles(id uuid,user_id uuid)`);
  await db.query("INSERT INTO tutoring_requests VALUES($1,'accepted')",[request]);
  await db.query('INSERT INTO tutor_profiles VALUES($1,$2)',[profile,tutor]);
  for (const [i,id] of ids.entries()) {
    const time = Date.UTC(2030,0,1,i);
    await db.query("INSERT INTO lessons VALUES($1,$2,$3,$4,$1,$5,$6,'scheduled')",
      [id,request,learner,profile,new Date(time),new Date(time+3600000)]);
  }
  await db.query("INSERT INTO confirmed_schedule_slots SELECT id,request_id,learner_id,tutor_id,id,starts_at,ends_at,'confirmed' FROM lessons");
  const local = sql.replaceAll('public.', 'pg_temp.');
  const read = async (id, role='learner', account=learner) =>
    (await db.query(local, values(id,role,account))).rows[0];
  const whole = await read(ids[2]);
  assert.deepEqual(whole.groupLessonIds,ids);
  assert.deepEqual(await read(ids[1],'tutor',tutor),whole);
  assert.equal(await read(ids[1],'learner',randomUUID()),undefined);
  await db.query("UPDATE lessons SET status='cancelled' WHERE id=$1",[ids[1]]);
  assert.equal(await read(ids[0]),undefined);
  assert.equal(await read(ids[1]),undefined);
  const right=await read(ids[2]);
  assert.deepEqual(right.groupLessonIds,ids.slice(2));
  assert.notEqual(right.groupRevision,whole.groupRevision);
  await db.query("SET LOCAL timezone='America/New_York'");
  assert.equal((await read(ids[3])).groupRevision,right.groupRevision);
  console.log('PASS · runtime grant check on actual Staging schema and rollback-only temporary four-lesson projection');
} catch (err) {
  console.error('FAIL',err.code ?? err.name);
  process.exitCode=1;
} finally {
  await db.query('ROLLBACK').catch(()=>{});
  await db.end();
}
