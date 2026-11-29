import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const load = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8');
const id = (n: number) => `529a7a41-1741-4edb-ab00-${String(n).padStart(12,'0')}`;
const dependencies = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
  CREATE SCHEMA tnm_private;
  CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
  CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,accepted_at timestamptz,
    learner_id uuid,tutor_id uuid,source_type text);
  CREATE TABLE public.request_schedule_slots(id uuid PRIMARY KEY,request_id uuid,starts_at timestamptz,
    ends_at timestamptz,status text);
  CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,
    starts_at timestamptz,ends_at timestamptz,status text,source_request_schedule_slot_id uuid,source_type text);
  CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,
    confirmed_schedule_slot_id uuid,request_schedule_slot_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
  CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
  CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,bound_at timestamptz,
    session_count integer NOT NULL,learner_id uuid,tutor_user_id uuid,slots_snapshot jsonb);
  CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY,status text);
  CREATE TABLE tnm_private.class_appeal_cases(request_id uuid,lesson_id uuid,issue_kind text,resolved_at timestamptz);
  CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY,outcome text,recorded_at timestamptz,
    learner_account_id uuid NOT NULL,operation_id uuid NOT NULL, assessment text NOT NULL,
    rating integer,tutor_on_time bool,tutor_taught_full_duration bool,window_revision integer);
  CREATE FUNCTION tnm_private.request_tuition_lock(uuid,bool) RETURNS public.tutoring_requests
    LANGUAGE sql AS $$ SELECT r.* FROM public.tutoring_requests r WHERE r.id=$1 FOR UPDATE $$;
  CREATE FUNCTION tnm_private.request_tuition_slots(uuid) RETURNS jsonb
    LANGUAGE sql STABLE AS $$ SELECT jsonb_agg(jsonb_build_array(id,starts_at,ends_at) ORDER BY id)
      FROM public.request_schedule_slots WHERE request_id=$1 $$;
  CREATE FUNCTION tnm_private.lesson_workflow_access(uuid,uuid) RETURNS boolean
    LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM public.lessons WHERE learner_id=$1 AND id=$2) $$;
  CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS $$ SELECT $$;
`;

describe('legacy completion window reconciliation', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(dependencies);
    await db.exec(load('20261127152001_lesson_completion_windows'));
    await db.exec(load('20261127152007_teaching_completion_timeout'));
    await db.exec(load('20261128105500_legacy_completion_windows'));
  });
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec('BEGIN');
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)',[id(91),id(92)]);
  });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  const seed = async () => (await db.query<{written:number}>(
    'SELECT tnm_private.seed_legacy_class_completion_windows($1) AS written',[id(100)])).rows[0].written;
  const countWindows = async () => (await db.query('SELECT lesson_id FROM tnm_private.lesson_completion_windows')).rows.length;
  async function addLegacy() {
    await db.query(`INSERT INTO public.tutoring_requests VALUES($1,'accepted',now()-interval '2 days',$2,$3,'direct')`,
      [id(100),id(90),id(91)]);
    for (const [slot,status,start,end] of [[1,'completed',-240,-220],[2,'scheduled',-220,-210],[3,'scheduled',-60,-30]] as const) {
      await db.query(`INSERT INTO public.request_schedule_slots VALUES($1,$2,
        now()+make_interval(mins=>$3),now()+make_interval(mins=>$4),'proposed')`,[id(10+slot),id(100),start,end]);
      await db.query(`INSERT INTO public.confirmed_schedule_slots
        SELECT $1,request_id,$2,$3,starts_at,ends_at,'confirmed',id,'direct'
        FROM public.request_schedule_slots WHERE id=$4`,[id(20+slot),id(90),id(91),id(10+slot)]);
      await db.query(`INSERT INTO public.lessons
        SELECT $1,request_id,learner_id,tutor_id,id,source_request_schedule_slot_id,starts_at,ends_at,$2
        FROM public.confirmed_schedule_slots WHERE id=$3`,[id(slot),status,id(20+slot)]);
    }
    await db.query(`INSERT INTO tnm_private.request_tuition_reservations
      VALUES($1::uuid,'bound',now()-interval '2 days',3,$2,$3,tnm_private.request_tuition_slots($1::uuid))`,
      [id(100),id(90),id(92)]);
    await db.query("INSERT INTO tnm_private.lesson_completions VALUES($1,'completion_confirmed')",[id(1)]);
  }

  it('seeds exact original windows, letting the normal worker write only legitimately due outcomes', async () => {
    await addLegacy();
    const old = (await db.query('SELECT * FROM public.lessons ORDER BY id')).rows;
    expect(await seed()).toBe(3);
    expect(await seed()).toBe(0);
    expect((await db.query('SELECT * FROM public.lessons ORDER BY id')).rows).toEqual(old);
    expect((await db.query('SELECT lesson_id FROM tnm_private.lesson_teaching_outcomes')).rows).toEqual([]);
    const { rows } = await db.query(`
      SELECT w.lesson_id,w.group_lesson_ids,w.original_ordinal,w.next_lesson_id,
        w.opens_at=l.ends_at AS opens_from_last_end,w.deadline_at=coalesce(n.starts_at,l.ends_at+interval '12 hours') AS deadline_matches
      FROM tnm_private.lesson_completion_windows w JOIN public.lessons l ON l.id=w.group_lesson_ids[cardinality(w.group_lesson_ids)]
      LEFT JOIN public.lessons n ON n.id=w.next_lesson_id ORDER BY w.original_ordinal
    `);
    expect(rows).toEqual([
      {lesson_id:id(1),group_lesson_ids:[id(1),id(2)],original_ordinal:1,next_lesson_id:id(3),opens_from_last_end:true,deadline_matches:true},
      {lesson_id:id(2),group_lesson_ids:[id(1),id(2)],original_ordinal:2,next_lesson_id:id(3),opens_from_last_end:true,deadline_matches:true},
      {lesson_id:id(3),group_lesson_ids:[id(3)],original_ordinal:3,next_lesson_id:null,opens_from_last_end:true,deadline_matches:true},
    ]);
    expect((await db.query('SELECT tnm_private.finalize_due_teaching_outcomes(20) AS written')).rows).toEqual([{written:1}]);
    expect((await db.query('SELECT lesson_id,outcome,source FROM tnm_private.lesson_teaching_outcomes')).rows)
      .toEqual([{lesson_id:id(2),outcome:'not_completed',source:'deadline'}]);
    expect((await db.query('SELECT tnm_private.finalize_due_teaching_outcomes(20) AS written')).rows).toEqual([{written:0}]);
  });

  it('refuses altered booking provenance atomically', async () => {
    await addLegacy();
    await db.query('UPDATE public.confirmed_schedule_slots SET source_request_schedule_slot_id=$1 WHERE id=$2',[id(11),id(22)]);
    await db.exec('SAVEPOINT invalid');
    await expect(seed()).rejects.toMatchObject({code:'TF004'});
    await db.exec('ROLLBACK TO SAVEPOINT invalid');
    expect(await countWindows()).toBe(0);
  });

  it('refuses a changed frozen set or partial canonical projection without repairing it silently', async () => {
    await addLegacy();
    await db.exec('SAVEPOINT invalid');
    await db.query("UPDATE tnm_private.request_tuition_reservations SET slots_snapshot='[]'::jsonb WHERE request_id=$1",[id(100)]);
    await expect(seed()).rejects.toMatchObject({code:'TF004'});
    await db.exec('ROLLBACK TO SAVEPOINT invalid');
    expect(await countWindows()).toBe(0);
    await db.query(`INSERT INTO tnm_private.lesson_completion_windows
      (lesson_id,request_id,original_ordinal,group_lesson_ids,opens_at,deadline_at)
      SELECT id,request_id,1,ARRAY[id],ends_at,ends_at+interval '12 hours' FROM public.lessons WHERE id=$1`,[id(1)]);
    await db.exec('SAVEPOINT partial');
    await expect(seed()).rejects.toMatchObject({code:'TF004'});
    await db.exec('ROLLBACK TO SAVEPOINT partial');
    expect(await countWindows()).toBe(1);
  });

  it('does not grant data recovery to API callers or database runtime clients', async () => {
    const { rows } = await db.query(`
      SELECT bool_or(has_function_privilege(role,'tnm_private.seed_legacy_class_completion_windows(uuid)','EXECUTE')) allowed
      FROM unnest(ARRAY['tnm_backend','anon','authenticated','service_role','supabase_auth_admin']) role
    `);
    expect(rows).toEqual([{allowed:false}]);
  });
});
