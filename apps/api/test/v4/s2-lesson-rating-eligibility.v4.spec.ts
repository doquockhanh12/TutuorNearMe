import { readFileSync, existsSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const id = (sequence: number) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
const migration = new URL('../../../../supabase/migrations/20261209011000_lesson_rating_read_eligibility.sql', import.meta.url);

it('LRN-34 reads only the verified owning Learner rating and the final settlement gate', async () => {
  const db = new PGlite();
  const [learner, alternate, tutor, tutorProfile, request, lesson, review] = [1, 2, 3, 4, 5, 6, 7].map(id);
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text, identity_verification_status text);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid, status varchar);
      CREATE TABLE public.lesson_reviews(id uuid PRIMARY KEY, lesson_id uuid, reviewer_id uuid, reviewee_id uuid,
        direction varchar, rating smallint, comment text, moderation_status varchar);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
      INSERT INTO public.users VALUES ('${learner}','learner','active','verified'),('${alternate}','learner','active','verified'),('${tutor}','tutor','active','verified');
      INSERT INTO public.tutor_profiles VALUES ('${tutorProfile}','${tutor}');
      INSERT INTO public.lessons VALUES ('${lesson}','${request}','${learner}','${tutorProfile}','scheduled');`);
    if (existsSync(migration)) await db.exec(readFileSync(migration, 'utf8'));
    const read = (scope: string, queryActor = scope) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id', $1, true)", [scope]);
      return (await tx.query<{ data: unknown }>('SELECT tnm_private.learner_lesson_rating_state($1,$2) AS data', [queryActor, lesson])).rows[0].data;
    });
    expect(await read(learner)).toEqual({ canWrite: false, review: null });
    await db.query("UPDATE public.lessons SET status='completed' WHERE id=$1", [lesson]);
    expect(await read(learner)).toEqual({ canWrite: true, review: null });
    expect(await read(alternate)).toBeNull();
    expect(await read(alternate, learner)).toBeNull();
    expect(await read(tutor)).toBeNull();
    await db.query("INSERT INTO public.lesson_reviews VALUES($1,$2,$3,$4,'learner_to_tutor',9,'Đã lưu đánh giá','pending')", [review, lesson, learner, tutor]);
    const row = { id: review, rating: 9, comment: 'Đã lưu đánh giá', moderationStatus: 'pending' };
    expect(await read(learner)).toEqual({ canWrite: true, review: row });
    await db.query('INSERT INTO tnm_private.class_financial_settlements VALUES($1)', [request]);
    expect(await read(learner)).toEqual({ canWrite: false, review: row });
    await db.query("UPDATE public.users SET status='suspended' WHERE id=$1", [learner]);
    expect(await read(learner)).toEqual({ canWrite: false, review: row });
    const { rows } = await db.query("SELECT has_function_privilege('authenticated','tnm_private.learner_lesson_rating_state(uuid,uuid)','execute') AS allowed");
    expect(rows).toEqual([{ allowed: false }]);
  } finally {
    await db.close();
  }
}, 20_000);
