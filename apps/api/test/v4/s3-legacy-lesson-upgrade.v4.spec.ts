import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from 'vitest';

const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const sql = (name: string) => readFileSync(new URL(name, migrations), 'utf8');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('LES-27 pre-window lessons and pre-revision zero grade survive actual migration DDL', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private; CREATE SCHEMA storage;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,learner_id uuid,tutor_id uuid,fee_per_session_minor bigint,currency text);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,confirmed_schedule_slot_id uuid,starts_at timestamptz,ends_at timestamptz,status text,fee_per_session_minor bigint,currency text);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,session_count integer,amount_minor bigint);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,request_id uuid,status text,amount_minor bigint);
      CREATE FUNCTION tnm_private.lesson_workflow_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE TABLE public.homework_submissions(id uuid PRIMARY KEY,assignment_id uuid,lesson_id uuid,learner_id uuid,storage_key text,original_name text,size_bytes bigint,sha256 text,submitted_at timestamptz,ready_at timestamptz);
      CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text,name text,version text);
    `);
    await db.query("INSERT INTO public.users VALUES($1,'learner'),($2,'tutor')", [id(1),id(2)]);
    await db.query(`INSERT INTO public.tutoring_requests VALUES
      ($1,'accepted',$3,$4,180000,'VND'),($2,'accepted',$3,$4,180000,'VND')`, [id(10),id(11),id(1),id(2)]);
    await db.query(`INSERT INTO public.confirmed_schedule_slots VALUES
      ($1,$3,$5,$6,'2030-01-07 10:00Z','2030-01-07 11:00Z','confirmed'),
      ($2,$4,$5,$6,'2025-01-07 10:00Z','2025-01-07 11:00Z','confirmed')`, [id(20),id(21),id(10),id(11),id(1),id(2)]);
    await db.query(`INSERT INTO public.lessons SELECT id,request_id,learner_id,tutor_id,id,starts_at,ends_at,
      CASE WHEN id=$1 THEN 'completed' ELSE 'scheduled' END,180000,'VND' FROM public.confirmed_schedule_slots`, [id(21)]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,'bound',1,180000),($2,'bound',1,180000)", [id(10),id(11)]);
    await db.query("INSERT INTO public.ledger_transactions VALUES($1,$3,'posted',180000),($2,$4,'posted',180000)", [id(30),id(31),id(10),id(11)]);
    const snapshot = async () => ({
      lessons:(await db.query('SELECT * FROM public.lessons ORDER BY id')).rows,
      requests:(await db.query('SELECT * FROM public.tutoring_requests ORDER BY id')).rows,
      slots:(await db.query('SELECT * FROM public.confirmed_schedule_slots ORDER BY id')).rows,
      holds:(await db.query('SELECT * FROM tnm_private.request_tuition_reservations ORDER BY request_id')).rows,
      ledger:(await db.query('SELECT * FROM public.ledger_transactions ORDER BY id')).rows,
    });
    const old = await snapshot();
    await db.exec(sql('20261127152001_lesson_completion_windows.sql'));
    expect(await snapshot()).toEqual(old);
    expect((await db.query('SELECT * FROM tnm_private.lesson_completion_windows')).rows).toEqual([]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [id(1)]);
    for (const lesson of [id(20),id(21)]) expect((await db.query('SELECT tnm_private.lesson_completion_window($1,$2) AS data', [id(1),lesson])).rows).toEqual([{data:null}]);

    // At the later pre-revision schema, retain an already graded historical submission.
    const grades = sql('20261130092000_homework_submission_grades.sql');
    await db.exec(grades.slice(grades.indexOf('CREATE TABLE tnm_private.homework_submission_grades'), grades.indexOf('ALTER TABLE tnm_private.homework_submission_grades ENABLE')));
    await db.query(`INSERT INTO public.homework_submissions VALUES($1,$2,$3,$4,'old/work.txt','work.txt',4,repeat('a',64),'2025-01-07 11:01Z','2025-01-07 11:02Z')`, [id(40),id(41),id(21),id(1)]);
    await db.query("INSERT INTO storage.objects VALUES($1,'lesson-materials-private','old/work.txt','old-version')", [id(42)]);
    await db.query("INSERT INTO tnm_private.homework_submission_grades VALUES($1,1,$2,$3,0,'Điểm gốc','2025-01-07 12:00Z')", [id(40),id(2),id(43)]);
    const oldGrade = (await db.query('SELECT * FROM tnm_private.homework_submission_grades')).rows;
    const oldSubmission = (await db.query('SELECT * FROM public.homework_submissions')).rows;
    const lifecycle = sql('20261201100000_homework_submission_lifecycle.sql');
    const cutoff = lifecycle.indexOf('ALTER TABLE tnm_private.homework_upload_intents');
    expect(cutoff).toBeGreaterThan(0);
    await db.exec(lifecycle.slice(0,cutoff) + '\nCOMMIT;');
    expect(await snapshot()).toEqual(old);
    expect((await db.query('SELECT id,assignment_id,lesson_id,learner_id,storage_key,original_name,size_bytes,sha256,submitted_at,ready_at FROM public.homework_submissions')).rows).toEqual(oldSubmission);
    const newGrade = (await db.query('SELECT submission_id,revision,tutor_id,operation_id,score,feedback,graded_at FROM tnm_private.homework_submission_grades')).rows;
    expect(newGrade).toEqual(oldGrade);
    expect((await db.query('SELECT content_revision,attempt_kind,attempt_number,tutor_download_requested_at,tutor_download_revision FROM public.homework_submissions WHERE id=$1', [id(40)])).rows)
      .toEqual([{content_revision:1,attempt_kind:'initial',attempt_number:1,tutor_download_requested_at:null,tutor_download_revision:null}]);
    expect((await db.query('SELECT submission_id,revision,storage_object_id,storage_version FROM tnm_private.homework_submission_versions')).rows)
      .toEqual([{submission_id:id(40),revision:1,storage_object_id:id(42),storage_version:'old-version'}]);
    expect((await db.query('SELECT score::text AS score,content_revision FROM tnm_private.homework_submission_grades')).rows).toEqual([{score:'0.00',content_revision:1}]);
    expect((await db.query('SELECT * FROM tnm_private.lesson_completion_windows')).rows).toEqual([]);
  } finally { await db.close(); }
}, 60000);
