import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = readFileSync(new URL('../../../../supabase/migrations/20261021213648_tutor_new_class_restrictions.sql', import.meta.url), 'utf8');
const tutor = '00000000-0000-4000-8000-000000000001';
const learner = '00000000-0000-4000-8000-000000000002';
const profile = '00000000-0000-4000-8000-000000000003';
const post = '00000000-0000-4000-8000-000000000004';

describe('new obligation SQL admission defense', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    // Only this migration is under test. Prior adjudication is an explicit fixture,
    // not evidence for multi-session concurrency or the full deployed ledger chain.
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.class_posts(id uuid PRIMARY KEY,learner_id uuid);
      CREATE TABLE public.class_applications(tutor_id uuid,class_post_id uuid);
      CREATE TABLE public.tutoring_requests(tutor_id uuid,learner_id uuid,status text DEFAULT 'pending');
      CREATE TABLE public.confirmed_schedule_slots(tutor_id uuid,learner_id uuid);
      CREATE TABLE public.commercial_offers(tutor_user_id uuid,learner_user_id uuid);
      CREATE TABLE tnm_private.admission_fixture(blocked boolean);
      INSERT INTO tnm_private.admission_fixture VALUES(false);
      CREATE FUNCTION tnm_private.tutor_new_class_allowed(uuid) RETURNS boolean LANGUAGE sql STABLE AS
        $$ SELECT NOT blocked FROM tnm_private.admission_fixture $$;
      INSERT INTO public.users VALUES('${tutor}'),('${learner}');
      INSERT INTO public.tutor_profiles VALUES('${profile}','${tutor}');
      INSERT INTO public.class_posts VALUES('${post}','${learner}');`);
    await db.exec(sql);
  }, 60000);
  afterAll(async () => { await db?.close(); });

  it.each([
    ['class_applications', `'${profile}','${post}'`],
    ['tutoring_requests', `'${profile}','${learner}','pending'`],
    ['confirmed_schedule_slots', `'${profile}','${learner}'`],
    ['commercial_offers', `'${tutor}','${learner}'`],
  ])('rejects a new %s while preserving existing records', async (table, values) => {
    await db.exec('UPDATE tnm_private.admission_fixture SET blocked=false');
    await db.exec(`INSERT INTO public.${table} VALUES(${values})`);
    const before = await db.query(`SELECT count(*)::integer AS n FROM public.${table}`);
    await db.exec('UPDATE tnm_private.admission_fixture SET blocked=true');
    await expect(db.exec(`INSERT INTO public.${table} VALUES(${values})`)).rejects.toMatchObject({ code: 'TE001' });
    expect((await db.query(`SELECT count(*)::integer AS n FROM public.${table}`)).rows).toEqual(before.rows);
  });
  it('leaves existing obligations updateable and denies direct trigger execution to runtime/browser roles', async () => {
    await db.exec("UPDATE public.tutoring_requests SET status='accepted'");
    expect((await db.query("SELECT status FROM public.tutoring_requests")).rows).toEqual([{ status: 'accepted' }]);
    const { rows } = await db.query<{ rolname: string; allowed: boolean }>(`SELECT rolname,
      has_function_privilege(oid,'tnm_private.guard_tutor_new_obligation()','EXECUTE') AS allowed
      FROM pg_roles WHERE rolname IN('anon','authenticated','tnm_backend') ORDER BY rolname`);
    expect(rows).toHaveLength(3);
    expect(rows.every(row => row.allowed === false)).toBe(true);
    expect(sql).toContain('ORDER BY id FOR UPDATE');
    expect(sql).toContain('SECURITY DEFINER SET search_path=pg_catalog');
  });
});
