import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
const require = createRequire(new URL('../../../api/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');
const tutor = '11111111-1111-4111-8111-111111111111';
const learner = '22222222-2222-4222-8222-222222222222';
const actor = '33333333-3333-4333-8333-333333333333';
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('DV-05 DV-06 fixed scheduling window and lease boundaries', { timeout: 45000 }, async () => {
  const db = new PGlite();
  try {
    const spec = await readFile(new URL('../../../api/src/scheduling/scheduling.migration.spec.ts', import.meta.url), 'utf8');
    const schema = spec.match(/\/\/ Existing finance routines[\s\S]*?await db\.exec\(`([\s\S]*?)`\);/)?.[1];
    assert.ok(schema);
    await db.exec(schema);
    await db.exec(`CREATE FUNCTION tnm_private.fixture_clock() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT current_setting('tnm.fixture_clock')::timestamptz $$`);
    const migration = await readFile(new URL('../../../../supabase/migrations/20261020175141_scheduling_v3_microbatches.sql', import.meta.url), 'utf8');
    assert.ok(migration.includes('clock_timestamp()'));
    await db.exec(migration.replaceAll('clock_timestamp()', 'tnm_private.fixture_clock()'));
    await db.query('INSERT INTO public.users(id) VALUES($1),($2)', [learner, actor]);
    await db.query('INSERT INTO public.tutor_profiles(id,user_id) VALUES($1,$2)', [tutor, actor]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
    for (const id of [1,2,3]) {
      await db.query("INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,status,funded) VALUES($1,$2,$3,'direct','pending',true)",[uuid(id),learner,tutor]);
      await db.query("INSERT INTO public.request_schedule_slots VALUES($1,'2040-01-01T00:00:00Z','2040-01-01T01:00:00Z','proposed')",[uuid(id)]);
    }
    const setClock = async t => db.query("SELECT set_config('tnm.fixture_clock',$1,false)",[t]);
    const enqueue = async id => (await db.query('SELECT tnm_private.enqueue_scheduling_candidate($1,$2,$3) AS result',[actor,uuid(id),uuid(id+1000)])).rows[0].result;
    const claim = async () => (await db.query('SELECT tnm_private.claim_scheduling_batch() AS result')).rows[0].result;
    await setClock('2030-01-01T00:00:00.000Z');
    const first = await enqueue(1);
    await setClock('2030-01-01T00:00:00.999Z');
    const last = await enqueue(2);
    assert.equal(last.batchId, first.batchId);
    assert.equal(last.openedAt, first.openedAt);
    assert.equal(last.closesAt, first.closesAt);
    assert.equal(new Date(first.closesAt).getTime()-new Date(first.openedAt).getTime(),1000);
    assert.equal(await claim(), null);
    await setClock('2030-01-01T00:00:01.000Z');
    const next = await enqueue(3);
    assert.notEqual(next.batchId,first.batchId);
    assert.equal(new Date(next.openedAt).getTime(),new Date(first.closesAt).getTime());
    assert.deepEqual(await enqueue(1),first);
    const lease = await claim();
    assert.equal(lease.id, first.batchId);
    assert.deepEqual(lease.members.map(member=>member.requestId), [uuid(1),uuid(2)]);
    assert.equal(await claim(),null);
    await setClock('2030-01-01T00:00:30.999Z');
    await db.query('SELECT tnm_private.assert_scheduling_lease($1,$2)',[lease.id,lease.leaseToken]);
    assert.equal(await claim(),null);
    await setClock('2030-01-01T00:00:31.000Z');
    await assert.rejects(db.query('SELECT tnm_private.assert_scheduling_lease($1,$2)',[lease.id,lease.leaseToken]), {code:'TS004'});
    const renewed = await claim();
    assert.equal(renewed.id,first.batchId);
    assert.equal(renewed.attempt,2);
    assert.notEqual(renewed.leaseToken,lease.leaseToken);
    assert.equal(await claim(),null);
  } finally { await db.close(); }
});
