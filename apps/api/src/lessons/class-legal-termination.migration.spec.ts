import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = (filename: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${filename}`, import.meta.url), 'utf8');
const legalSource = migration('20261128106000_verified_legal_class_termination.sql');
const functionBody = (name: string, source = legalSource) => {
  const definition = source.match(new RegExp(`CREATE FUNCTION tnm_private\\.${name}\\([^]*?END \\$\\$;`));
  if (!definition) throw new Error(`Missing migration function ${name}`);
  return definition[0];
};

it('applies a verified legal decision during the only ongoing Lesson and preserves its teaching obligation', async () => {
  const db = new PGlite();
  try {
    const [admin, learner, tutor, profile, session, ongoing, finished, firstLesson, lastLesson, proof, finishedProof] =
      Array.from({ length: 11 }, randomUUID);
    await db.exec(`
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text DEFAULT 'active', identity_verification_status text DEFAULT 'verified');
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,starts_at timestamptz,ends_at timestamptz,
        status varchar,confirmed_schedule_slot_id uuid,tutor_id uuid,learner_id uuid,format text DEFAULT 'online',
        meeting_url text,updated_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.confirmed_schedule_slots(id uuid,status varchar,cancelled_at timestamptz,cancellation_reason text);
      CREATE TABLE public.lesson_cancellations(lesson_id uuid,cancelled_by_role text,cancellation_code text,
        cancelled_at timestamptz,reason text,class_termination_id uuid);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      CREATE TABLE tnm_private.lesson_evidence(id uuid,lesson_id uuid,status text,sha256 text,owner_user_id uuid);
      CREATE TABLE tnm_private.lesson_completion_windows(lesson_id uuid,group_lesson_ids uuid[]);
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid,status text);
      CREATE TABLE tnm_private.lesson_absence_resolutions(lesson_id uuid,actor_role text,subject_account_id uuid,
        decision text,revision int);
      CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid,tutor_user_id uuid,decision text,revision int);
      CREATE TABLE tnm_private.lesson_attendance_effective_events(id uuid,lesson_id uuid,tutor_user_id uuid,event_type text,
        verification_result text,recorded_at timestamptz);
      CREATE TABLE tnm_private.lesson_attendance_events(id uuid,capture_id uuid);
      CREATE TABLE tnm_private.lesson_attendance_captures(id uuid,group_lesson_ids uuid[]);
      CREATE TABLE tnm_private.class_legal_termination_decisions(
        id uuid DEFAULT gen_random_uuid(),request_id uuid UNIQUE,admin_account_id uuid,decision_reference text,
        issuing_authority text,legal_basis text,evidence_ids uuid[],verified_at timestamptz,effect text
      );
      CREATE TABLE tnm_private.class_terminations(
        id uuid DEFAULT gen_random_uuid(),request_id uuid UNIQUE,requested_by uuid,requested_role text,
        reason text,requested_at timestamptz,response_deadline timestamptz,voluntary_cutoff timestamptz,
        effective_at timestamptz,legal_decision_id uuid,revision int DEFAULT 1,
        CHECK (response_deadline=least(requested_at+interval '24 hours',voluntary_cutoff)),
        CHECK ((legal_decision_id IS NULL AND requested_role IN ('learner','tutor')
            AND (effective_at IS NULL OR effective_at<voluntary_cutoff))
          OR (legal_decision_id IS NOT NULL AND requested_role IN ('learner','tutor','admin') AND effective_at IS NOT NULL))
      );
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql AS $$
        SELECT EXISTS (SELECT 1 FROM public.users WHERE id::text=current_setting('tnm.actor_user_id',true) AND role='admin')
      $$;
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid)
      RETURNS TABLE(account_id uuid,role text,expires_at timestamptz) LANGUAGE sql AS $$
        SELECT '${admin}'::uuid,'admin'::text,clock_timestamp()+interval '1 hour' WHERE p_session='${session}'::uuid
      $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid, p_authorize boolean)
      RETURNS public.tutoring_requests LANGUAGE sql AS $$ SELECT r FROM public.tutoring_requests r WHERE r.id=p_request FOR UPDATE $$;
      CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(p_lesson uuid)
      RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN p_lesson='${lastLesson}'::uuid THEN 'completed'::text END $$;
      CREATE FUNCTION tnm_private.class_absence_appeal_verdict(uuid,text,uuid)
      RETURNS TABLE(finalized_at timestamptz,outcome text) LANGUAGE sql AS $$
        SELECT NULL::timestamptz,NULL::text WHERE false
      $$;
      CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      INSERT INTO public.users (id,role) VALUES ('${admin}','admin'),('${learner}','learner'),('${tutor}','tutor');
      INSERT INTO public.tutor_profiles VALUES ('${profile}','${tutor}');
      INSERT INTO public.tutoring_requests VALUES
        ('${ongoing}','${learner}','${profile}','accepted'),('${finished}','${learner}','${profile}','accepted');
      INSERT INTO public.lessons (id,request_id,starts_at,ends_at,status,tutor_id,learner_id) VALUES
        ('${firstLesson}','${ongoing}',clock_timestamp()-interval '1 minute',clock_timestamp()+interval '5 minutes','in_progress','${profile}','${learner}'),
        ('${lastLesson}','${finished}',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour','completed','${profile}','${learner}');
      INSERT INTO tnm_private.lesson_evidence VALUES
        ('${proof}','${firstLesson}','ready',repeat('a',64),'${admin}'),
        ('${finishedProof}','${lastLesson}','ready',repeat('b',64),'${admin}');
    `);
    await db.exec(functionBody('cancel_future_class_termination_lessons'));
    await db.exec(functionBody('verify_class_legal_termination'));
    await db.exec(functionBody('require_tutor_prior_checkout', migration('20261128003215_prior_checkout_obligation.sql')));
    await db.exec(functionBody('set_online_lesson_meeting_url', migration('20261127162145_online_lesson_meeting_url.sql')));
    await db.exec(migration('20261128107100_stop_legal_class_teaching_actions.sql'));
    const checkIn = () => db.query('SELECT tnm_private.require_tutor_prior_checkout($1,clock_timestamp(),$2::uuid[])',
      [tutor, [firstLesson]]);
    const setLink = (url: string) => db.transaction(async tx => {
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor]);
      return tx.query('SELECT tnm_private.set_online_lesson_meeting_url($1,$2,$3)', [tutor, firstLesson, url]);
    });
    await expect(checkIn()).resolves.toBeDefined();
    await expect(setLink('https://example.test/previous')).resolves.toBeDefined();
    const verify = (request: string, evidence: string) => db.transaction(async tx => {
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [admin]);
      return (await tx.query<{ result: unknown }>(
        'SELECT tnm_private.verify_class_legal_termination($1,$2,$3,$4,$5,$6,$7::uuid[]) AS result',
        [admin, session, request, 'TEST-ONLY', 'Fixture authority', 'Rollback-only synthetic statement', [evidence]],
      )).rows[0].result;
    });
    expect(await verify(ongoing, proof)).toMatchObject({
      requestId: ongoing, effect: 'applied', terminationEffectiveAt: expect.any(String),
    });
    expect((await db.query(`SELECT effective_at>=voluntary_cutoff AS after_cutoff,requested_role
      FROM tnm_private.class_terminations WHERE request_id=$1`, [ongoing])).rows)
      .toEqual([{ after_cutoff:true, requested_role:'admin' }]);
    expect((await db.query('SELECT status FROM public.lessons WHERE id=$1', [firstLesson])).rows)
      .toEqual([{ status:'in_progress' }]);
    expect((await db.query('SELECT lesson_id FROM public.lesson_cancellations')).rows).toEqual([]);
    await expect(checkIn()).rejects.toMatchObject({ code:'AT015' });
    await expect(setLink('https://example.test/changed')).rejects.toMatchObject({ code:'ML009' });
    expect((await db.query('SELECT meeting_url FROM public.lessons WHERE id=$1', [firstLesson])).rows)
      .toEqual([{ meeting_url:'https://example.test/previous' }]);
    expect(await verify(finished, finishedProof)).toMatchObject({
      requestId: finished, effect: 'recorded_only', terminationEffectiveAt: null,
    });
    expect((await db.query('SELECT request_id FROM tnm_private.class_terminations WHERE request_id=$1', [finished])).rows)
      .toEqual([]);
  } finally {
    await db.close();
  }
}, 30_000);
