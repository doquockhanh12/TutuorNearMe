import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(new URL('../../../api/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');
const id = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const learner = id(81), session = id(82), request = id(83), tutorProfile = id(84), tutor = id(86), tutorSession = id(87);
const migration = name => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

test('E05-01 canonical SQL: no check-in requires two answers and retains teaching outcome', { timeout: 45000 }, async () => {
  const db = new PGlite();
  try {
    // Reuse the isolated SQL fixture; its funding and session checks are explicitly stubs.
    const source = readFileSync(new URL('../../../api/src/lessons/completion-outcome.migration.spec.ts', import.meta.url), 'utf8');
    const schema = source.match(/await db\.exec\(`([\s\S]*?)`\);/)?.[1];
    assert.ok(schema, 'completion-outcome fixture schema missing');
    await db.exec(schema.replace(/\$\{(learner|session|tutor|tutorSession)\}/g, (_, name) => ({ learner, session, tutor, tutorSession })[name]));
    for (const name of ['20261127152001_lesson_completion_windows', '20261127152004_learner_teaching_confirmation',
      '20261127152007_teaching_completion_timeout', '20261128107000_project_lesson_terminal_outcomes',
      '20261129132000_lock_completion_after_canonical_decision']) await db.exec(migration(name));
    const bilateral = migration('20261128035300_bilateral_appeal_decision_acceptance')
      .match(/CREATE TABLE tnm_private\.class_appeal_decision_acceptances[\s\S]+(?=CREATE FUNCTION tnm_private\.class_settlement_appeal_gate)/)?.[0];
    assert.ok(bilateral);
    await db.exec(bilateral);
    await db.query('INSERT INTO public.users(id) VALUES ($1)', [learner]);
    await db.query("INSERT INTO public.users(id,role) VALUES ($1,'tutor')", [tutor]);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,'pending',$2,$3)", [request, learner, tutorProfile]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',2)", [request]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [tutorProfile,tutor]);
    const now = Date.now();
    for (const [n,start,end] of [[1,-2,-1],[2,1,2]]) {
      const args = [id(n),request,learner,tutorProfile,new Date(now+start*3600000),new Date(now+end*3600000)];
      await db.query("INSERT INTO public.confirmed_schedule_slots VALUES ($1,$2,$3,$4,$5,$6,'confirmed')", args);
      await db.query("INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$1,$5,$6,'scheduled',NULL)", args);
    }
    await db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1", [request]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [learner]);
    const apply = input => db.query('SELECT tnm_private.confirm_lesson_teaching($1,$2,$3,$4) AS data', [learner,session,id(1),
      { expectedRevision:1, operationId:id(101), decision:'approve', assessment:'Buổi học đã diễn ra đầy đủ.', ...input }]);
    await assert.rejects(apply({ tutorOnTime: true }), error => error.code === 'TF001');
    const result = (await apply({ tutorOnTime:true, tutorTaughtFullDuration:false })).rows[0].data;
    assert.equal(result.status, 'completed');
    assert.deepEqual((await db.query('SELECT outcome,tutor_on_time,tutor_taught_full_duration FROM tnm_private.lesson_teaching_outcomes')).rows,
      [{ outcome:'completed', tutor_on_time:true, tutor_taught_full_duration:false }]);
    assert.deepEqual((await db.query('SELECT * FROM tnm_private.lesson_completions')).rows, []);
  } finally { await db.close(); }
});

