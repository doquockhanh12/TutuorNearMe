import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parse } from 'dotenv';
import pg from 'pg';

// Check the deployed function and run its verified query against rollback-only fixtures.
const migration = new URL('../../../supabase/migrations/20261128103000_attendance_intent_group_revision.sql', import.meta.url);
const source = readFileSync(migration, 'utf8');
const body = /CREATE FUNCTION tnm_private\.lesson_attendance_group[\s\S]+?AS \$\$([\s\S]+?)\$\$;/u.exec(source)?.[1];
assert.ok(body, 'Attendance projection definition unavailable');
const sql = body.replaceAll('public.', 'pg_temp.').replaceAll('p_actor', '$1::uuid').replaceAll('p_lesson', '$2::uuid');
const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const url = new URL(config.TNM_STAGING_RUNTIME_DATABASE_URL);
assert.equal(url.username, 'tnm_backend.gxplhjprdiomwdrmjwge');
assert.equal(url.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.ok(['require', 'verify-full'].includes(url.searchParams.get('sslmode')));
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 10000 });
const request = randomUUID(), adjacentRequest = randomUUID(), tutor = randomUUID(), profile = randomUUID(),
  learner = randomUUID(), outsider = randomUUID();
const ids = Array.from({length:5}, () => randomUUID());
const later = [randomUUID(), randomUUID()];
const adjacent = randomUUID();
try {
  await db.connect();
  await db.query('BEGIN READ ONLY');
  const definition = await db.query("SELECT prosrc FROM pg_proc WHERE oid='tnm_private.lesson_attendance_group(uuid,uuid)'::regprocedure");
  assert.equal(definition.rows[0].prosrc.trim(), body.replaceAll('\r\n', '\n').trim());
  assert.equal((await db.query('SELECT * FROM tnm_private.lesson_attendance_group($1,$2)', [learner, ids[0]])).rowCount, 0);
  await db.query('ROLLBACK');
  await db.query('BEGIN');
  await db.query(`CREATE TEMP TABLE lessons(id uuid,request_id uuid,learner_id uuid,tutor_id uuid,
    confirmed_schedule_slot_id uuid,starts_at timestamptz,ends_at timestamptz,status text,
    format text,address_snapshot text,meeting_url text);
    CREATE TEMP TABLE confirmed_schedule_slots (LIKE lessons);
    CREATE TEMP TABLE tutoring_requests(id uuid,status text);
    CREATE TEMP TABLE tutor_profiles(id uuid,user_id uuid);
    CREATE TEMP TABLE users(id uuid,role text,status text)`);
  await db.query("INSERT INTO tutoring_requests VALUES($1,'accepted'),($2,'accepted')",[request,adjacentRequest]);
  await db.query('INSERT INTO tutor_profiles VALUES($1,$2)',[profile,tutor]);
  await db.query("INSERT INTO users VALUES ($1,'learner','active'),($2,'tutor','active'),($3,'learner','active')", [learner,tutor,outsider]);
  const lesson = async (id, requestId, i) => {
    const time = Date.UTC(2030,0,1,i);
    const online = i % 2 === 1;
    await db.query("INSERT INTO lessons VALUES($1,$2,$3,$4,$1,$5,$6,'scheduled',$7,$8,$9)",
      [id,requestId,learner,profile,new Date(time),new Date(time+3600000),
        online ? 'online' : 'in_person',online ? null : `Phòng ${i}`,online ? `https://example.test/lesson-${i}` : null]);
  };
  for (const [i,id] of ids.entries()) await lesson(id,request,i);
  await lesson(adjacent,adjacentRequest,5);
  for (const [i,id] of later.entries()) await lesson(id,request,7+i);
  await db.query(`INSERT INTO confirmed_schedule_slots
    (id,request_id,learner_id,tutor_id,confirmed_schedule_slot_id,starts_at,ends_at,status)
    SELECT id,request_id,learner_id,tutor_id,id,starts_at,ends_at,'confirmed' FROM lessons`);
  const read = async (id, account=learner) => {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [account]);
    return (await db.query(sql, [account,id])).rows[0];
  };
  const whole = await read(ids[2]);
  assert.deepEqual(whole.array_agg,ids);
  assert.deepEqual(await read(ids[1],tutor),whole);
  assert.equal(await read(ids[1],outsider),undefined);
  assert.equal(await read(adjacent),undefined);
  const untouched = await read(later[0]);
  assert.deepEqual(untouched.array_agg,later);
  await db.query("UPDATE lessons SET status='cancelled' WHERE id=$1",[ids[1]]);
  assert.equal(await read(ids[0]),undefined);
  assert.equal(await read(ids[1]),undefined);
  const right=await read(ids[2]);
  assert.deepEqual(right.array_agg,ids.slice(2));
  assert.notEqual(right.encode,whole.encode);
  assert.deepEqual(await read(later[0]),untouched);
  assert.equal(await read(adjacent),undefined);
  await db.query("SET LOCAL timezone='America/New_York'");
  assert.equal((await read(ids[3])).encode,right.encode);
  await db.query('ROLLBACK');
  console.log('PASS · Staging function and runtime grant, temporary mixed-context five-lesson grouping and isolated split rolled back');
} catch (err) {
  console.error('FAIL',err.code ?? err.name);
  process.exitCode=1;
} finally {
  await db.query('ROLLBACK').catch(()=>{});
  await db.end();
}
