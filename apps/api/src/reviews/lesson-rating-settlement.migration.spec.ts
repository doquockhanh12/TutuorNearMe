import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(new URL('../../../../supabase/migrations/20261128003048_lock_lesson_rating_at_class_settlement.sql', import.meta.url), 'utf8');
const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

it('updates one participant rating before settlement and preserves it after settlement', async () => {
  const db = new PGlite();
  const [learner, tutor, profile, request, lesson, other] = [1, 2, 3, 4, 5, 6].map(id);
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text, identity_verification_status text);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY, request_id uuid, learner_id uuid, tutor_id uuid, status varchar);
      CREATE TABLE public.lesson_reviews(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lesson_id uuid, reviewer_id uuid, reviewee_id uuid,
        direction varchar, rating smallint, comment text, moderation_status varchar,
        moderated_by uuid, moderated_at timestamptz, moderation_reason text,
        created_at timestamptz DEFAULT now(), UNIQUE(lesson_id, reviewer_id)
      );
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(uuid) RETURNS text
        LANGUAGE sql AS 'SELECT ''completed''::text';
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend, authenticated;
      INSERT INTO public.users VALUES ('${learner}', 'learner', 'active', 'verified'), ('${other}', 'learner', 'active', 'verified');
      INSERT INTO public.tutor_profiles VALUES ('${profile}', '${tutor}');
      INSERT INTO public.tutoring_requests VALUES ('${request}');
      INSERT INTO public.lessons VALUES ('${lesson}', '${request}', '${learner}', '${profile}', 'scheduled');
    `);
    await db.exec(migration);
    const write = (actor: string, rating: number) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id', $1, true)", [actor]);
      return (await tx.query<{ id: string; rating: number; moderation_status: string }>(
        'SELECT id, rating, moderation_status FROM tnm_private.write_learner_lesson_rating($1, $2::smallint, NULL)',
        [lesson, rating],
      )).rows;
    });

    expect(await write(other, 8)).toEqual([]);
    const [first] = await write(learner, 8);
    await db.exec("UPDATE public.lesson_reviews SET moderation_status = 'approved'");
    expect(await write(learner, 9)).toEqual([{ id: first.id, rating: 9, moderation_status: 'pending' }]);
    await db.query('INSERT INTO tnm_private.class_financial_settlements VALUES($1)', [request]);
    expect(await write(learner, 10)).toEqual([]);
    await expect(db.exec('UPDATE public.lesson_reviews SET rating = 10')).rejects.toMatchObject({ code: 'TR001' });
    expect((await db.query('SELECT id, rating FROM public.lesson_reviews')).rows).toEqual([{ id: first.id, rating: 9 }]);
    expect((await db.query(`SELECT has_function_privilege('authenticated',
      'tnm_private.write_learner_lesson_rating(uuid,smallint,text)', 'EXECUTE') AS can_write`)).rows).toEqual([{ can_write: false }]);
  } finally {
    await db.close();
  }
}, 20_000);
