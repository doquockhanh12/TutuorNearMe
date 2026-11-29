import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const load = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const [tutor, learner, profile, post, request] = Array.from({ length: 5 }, randomUUID);
const [oldSchool, school] = Array.from({ length: 2 }, randomUUID);

describe('bilateral admission restriction', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid);
      CREATE TABLE public.account_restrictions(user_id uuid, restriction_type text, starts_at timestamptz,
        ends_at timestamptz, lifted_at timestamptz);
      CREATE TABLE public.class_posts(id uuid PRIMARY KEY, learner_id uuid);
      CREATE TABLE public.class_applications(tutor_id uuid, class_post_id uuid);
      CREATE TABLE public.tutoring_requests(tutor_id uuid, learner_id uuid, status text);
      CREATE TABLE public.confirmed_schedule_slots(tutor_id uuid, learner_id uuid);
      CREATE TABLE public.commercial_offers(tutor_user_id uuid, learner_user_id uuid);
      CREATE TABLE public.lessons(id uuid, tutor_id uuid, request_id uuid);
      CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid, revision integer, decision text);
      CREATE TABLE tnm_private.request_tuition_reservations(tutor_user_id uuid, learner_id uuid, status text);
      CREATE TABLE tnm_private.class_fee_snapshots(request_id uuid, platform_fee_bps integer);
      CREATE TABLE tnm_private.school_catalog(id uuid PRIMARY KEY,successor_id uuid,status text DEFAULT 'active');
      CREATE TABLE tnm_private.tutor_occupations(tutor_id uuid,kind text,school_id uuid);
      CREATE TABLE tnm_private.tutor_school_workplace_declarations(tutor_id uuid,school_id uuid,ended_at timestamptz);
      CREATE TABLE tnm_private.fixture_student(id uuid,attendance text,canonical_school_id uuid);
      CREATE FUNCTION tnm_private.school_catalog_resolve(uuid) RETURNS uuid LANGUAGE sql
        AS 'SELECT coalesce(s.successor_id,s.id) FROM tnm_private.school_catalog s WHERE s.id=$1';
      CREATE FUNCTION tnm_private.learner_student_declaration_for_admission(uuid)
        RETURNS TABLE(attendance text,canonical_school_id uuid) LANGUAGE sql
        AS 'SELECT s.attendance,s.canonical_school_id FROM tnm_private.fixture_student s WHERE s.id=$1';
      CREATE FUNCTION tnm_private.tutor_new_class_allowed(uuid) RETURNS boolean LANGUAGE sql
        AS 'SELECT true';
      CREATE FUNCTION tnm_private.assert_new_class_identity(uuid,uuid) RETURNS void LANGUAGE plpgsql AS $$
        BEGIN
          IF current_setting('fixture.identity_ineligible',true)='yes' THEN
            RAISE EXCEPTION 'Class identity eligibility requirements were not met' USING ERRCODE='TE003';
          END IF;
        END
      $$;
      CREATE FUNCTION tnm_private.new_class_identity_failure(uuid,uuid) RETURNS text LANGUAGE sql AS $$
        SELECT CASE WHEN current_setting('fixture.identity_ineligible',true)='yes' THEN 'TE003' END
      $$;
      CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v3(uuid,uuid) RETURNS jsonb LANGUAGE sql
        AS $$ SELECT '{"requests":[{"id":"${request}","learner_id":"${learner}","tutor_profiles":{"user_id":"${tutor}"},"contractValid":true}]}'::jsonb $$;
      INSERT INTO public.users VALUES ('${tutor}'),('${learner}');
      INSERT INTO public.tutor_profiles VALUES ('${profile}','${tutor}');
      INSERT INTO public.class_posts VALUES ('${post}','${learner}');
      INSERT INTO tnm_private.class_fee_snapshots VALUES ('${request}',1500);
    `);
    await db.exec(load('20261021213648_tutor_new_class_restrictions.sql'));
    await db.exec(load('20261127191843_scheduling_frozen_class_fee.sql'));
    await db.exec(load('20261128004213_bilateral_new_class_restrictions.sql'));
    await db.exec(load('20261128010047_class_school_conflict_admission.sql'));
    await db.exec(load('20261128101000_class_school_conflict_independent_workplaces.sql'));
  }, 60_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => { await db.exec('BEGIN'); });
  afterEach(async () => { await db.exec('ROLLBACK'); });

  const deny = async (work: () => Promise<unknown>, error: string) => {
    await db.exec('SAVEPOINT denied');
    await expect(work()).rejects.toMatchObject({ code: error });
    await db.exec('ROLLBACK TO SAVEPOINT denied');
  };
  const restrict = (account: string, type: string) =>
    db.query("INSERT INTO public.account_restrictions VALUES($1,$2,clock_timestamp()-interval '1 day',NULL,NULL)", [account, type]);
  const requestClass = () =>
    db.query("INSERT INTO public.tutoring_requests VALUES($1,$2,'pending')", [profile, learner]);
  const learnerPost = () => db.query("INSERT INTO public.class_posts VALUES(gen_random_uuid(),$1)", [learner]);
  const snapshot = () => db.query<{ contract_valid: boolean; fee: number }>(`
    SELECT (item->>'contractValid')::boolean AS contract_valid, (item->>'platformFeeBps')::integer AS fee
    FROM jsonb_array_elements(tnm_private.scheduling_batch_snapshot_v4(gen_random_uuid(),gen_random_uuid())->'requests') item
  `);

  it('blocks the applicable restricted learner admissions and ignores withdrawal-only restrictions', async () => {
    await restrict(learner, 'cannot_post_classes');
    await deny(learnerPost, 'TE004');
    await requestClass();
    await restrict(learner, 'cannot_accept_classes');
    await deny(requestClass, 'TE004');
    await deny(() => db.query('INSERT INTO public.class_applications VALUES($1,$2)', [profile, post]), 'TE004');
    await deny(() => db.query('INSERT INTO public.confirmed_schedule_slots VALUES($1,$2)', [profile, learner]), 'TE004');
    await deny(() => db.query('INSERT INTO public.commercial_offers VALUES($1,$2)', [tutor, learner]), 'TE004');
    await deny(() => db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,$2,'reserved')", [tutor, learner]), 'TE004');
    await db.exec("UPDATE public.account_restrictions SET lifted_at=clock_timestamp()");
    await restrict(learner, 'cannot_withdraw');
    await learnerPost();
    await requestClass();
  });

  it('excludes restricted learners from a queued batch while leaving existing class records intact', async () => {
    await requestClass();
    await db.exec("UPDATE public.tutoring_requests SET status='accepted'");
    expect((await snapshot()).rows).toEqual([{ contract_valid: true, fee: 1500 }]);
    await restrict(learner, 'appeal_only');
    expect((await snapshot()).rows).toEqual([{ contract_valid: false, fee: 1500 }]);
    expect((await db.query('SELECT status FROM public.tutoring_requests')).rows).toEqual([{ status: 'accepted' }]);
    await db.exec("UPDATE public.account_restrictions SET ends_at=clock_timestamp()-interval '1 second'");
    expect((await snapshot()).rows).toEqual([{ contract_valid: true, fee: 1500 }]);
  });

  it('blocks a restricted tutor and keeps restriction internals private', async () => {
    await restrict(tutor, 'cannot_accept_classes');
    await deny(requestClass, 'TE001');
    expect((await db.query(`SELECT has_function_privilege(
      'authenticated','tnm_private.class_restriction_active(uuid,boolean)','EXECUTE'
    ) AS allowed`)).rows).toEqual([{ allowed: false }]);
  });

  it('retains the pre-existing identity eligibility check for every paired admission', async () => {
    await db.exec("SET LOCAL fixture.identity_ineligible='yes'");
    await deny(requestClass,'TE003');
    await deny(() => db.query('INSERT INTO public.class_applications VALUES($1,$2)', [profile,post]),'TE003');
    await deny(() => db.query('INSERT INTO public.confirmed_schedule_slots VALUES($1,$2)', [profile,learner]),'TE003');
    await deny(() => db.query('INSERT INTO public.commercial_offers VALUES($1,$2)', [tutor,learner]),'TE003');
    await deny(() => db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,$2,'reserved')", [tutor,learner]),'TE003');
    await learnerPost();
  });

  it('rejects conflicts at another active workplace through a school alias and permits not enrolled', async () => {
    await db.query('INSERT INTO tnm_private.school_catalog VALUES ($1,NULL),($2,$1)', [school,oldSchool]);
    await db.query("INSERT INTO tnm_private.tutor_occupations VALUES ($1,'school_teacher',NULL)", [profile]);
    await db.query("INSERT INTO tnm_private.tutor_school_workplace_declarations VALUES ($1,$2,NULL)", [profile,oldSchool]);
    await db.query("INSERT INTO tnm_private.fixture_student VALUES ($1,'enrolled',$2)", [learner,school]);
    await deny(requestClass,'TE005');
    expect((await snapshot()).rows).toEqual([{ contract_valid:false,fee:1500 }]);
    await db.exec("UPDATE tnm_private.fixture_student SET attendance='not_enrolled',canonical_school_id=NULL");
    await requestClass();
    expect((await snapshot()).rows).toEqual([{ contract_valid:true,fee:1500 }]);
  });

  it('enforces independent current workplaces after a Tutor changes or clears occupation', async () => {
    await db.query(`INSERT INTO tnm_private.school_catalog VALUES ($1,NULL,'active'),($2,$1,'archived')`, [school,oldSchool]);
    await db.query("INSERT INTO tnm_private.tutor_occupations VALUES ($1,'school_teacher',NULL)", [profile]);
    await db.query('INSERT INTO tnm_private.tutor_school_workplace_declarations VALUES ($1,$2,NULL)', [profile,oldSchool]);
    await db.query("INSERT INTO tnm_private.fixture_student VALUES ($1,'enrolled',$2)", [learner,school]);
    await deny(requestClass,'TE005');
    await db.exec("UPDATE tnm_private.tutor_occupations SET kind='other'");

    await deny(requestClass,'TE005');
    await deny(() => db.query('INSERT INTO public.class_applications VALUES($1,$2)', [profile,post]),'TE005');
    await deny(() => db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,$2,'reserved')", [tutor,learner]),'TE005');
    expect((await snapshot()).rows).toEqual([{ contract_valid:false,fee:1500 }]);
    await deny(() => db.query('INSERT INTO public.confirmed_schedule_slots VALUES($1,$2)', [profile,learner]),'TE005');
    await db.exec('DELETE FROM tnm_private.tutor_occupations');
    await deny(requestClass,'TE005');

    await db.exec("UPDATE tnm_private.school_catalog SET status='archived'");
    await requestClass();
    expect((await snapshot()).rows).toEqual([{ contract_valid:true,fee:1500 }]);
    await db.query("UPDATE tnm_private.school_catalog SET status='active' WHERE id=$1", [school]);
    await db.exec('UPDATE tnm_private.tutor_school_workplace_declarations SET ended_at=clock_timestamp()');
    await requestClass();
    expect((await snapshot()).rows).toEqual([{ contract_valid:true,fee:1500 }]);
  });

  it('retains an active school-teacher occupation conflict without a workplace declaration', async () => {
    await db.query('INSERT INTO tnm_private.school_catalog VALUES ($1,NULL)', [school]);
    await db.query("INSERT INTO tnm_private.tutor_occupations VALUES ($1,'school_teacher',$2)", [profile,school]);
    await db.query("INSERT INTO tnm_private.fixture_student VALUES ($1,'enrolled',$2)", [learner,school]);
    await deny(requestClass,'TE005');
    await db.exec("UPDATE tnm_private.tutor_occupations SET kind='other'");
    await requestClass();
    expect((await snapshot()).rows).toEqual([{ contract_valid:true,fee:1500 }]);
  });
});
