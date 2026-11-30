import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const schema = `
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE ROLE supabase_auth_admin;
CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz DEFAULT clock_timestamp(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),version text DEFAULT 'fixture-original');
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,starts_at timestamptz,ends_at timestamptz,status text,tutor_id uuid,learner_id uuid);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY,cancelled_at timestamptz,absence_notice_id uuid);
CREATE TABLE public.lesson_materials(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lesson_id uuid,uploaded_by uuid,
  kind text,storage_key text,original_name text,mime_type text,size_bytes bigint,sha256 text,created_at timestamptz);
CREATE TABLE public.homework_submissions(id uuid PRIMARY KEY,lesson_id uuid,learner_id uuid,
  storage_key text,original_name text,mime_type text,size_bytes bigint,sha256 text,submitted_at timestamptz);
CREATE TABLE tnm_private.class_terminations(request_id uuid PRIMARY KEY,effective_at timestamptz);
CREATE TABLE tnm_private.lesson_completion_windows(lesson_id uuid PRIMARY KEY,request_id uuid,original_ordinal integer,
  UNIQUE(request_id,original_ordinal));
CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,session_count integer);
CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY,account_id uuid,role text,expires_at timestamptz);
CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz)
LANGUAGE sql AS $$ SELECT account_id,role,expires_at FROM tnm_private.test_sessions WHERE id=$1 $$;
CREATE FUNCTION tnm_private.auth_v5_session_access_scope(uuid) RETURNS text
LANGUAGE sql AS $$ SELECT 'business'::text FROM tnm_private.test_sessions WHERE id=$1 $$;
CREATE FUNCTION tnm_private.request_tuition_lock(uuid,boolean) RETURNS public.tutoring_requests
LANGUAGE sql AS $$ SELECT * FROM public.tutoring_requests WHERE id=$1 FOR UPDATE $$;
`;
const migration = readFileSync(new URL(
  '../../../../supabase/migrations/20261127191056_class_material_obligation_status.sql', import.meta.url,
), 'utf8');

describe('material eligibility before class closeout', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(schema);
    await db.exec(migration);
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261127194358_lesson_materials_ready_storage.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261130090000_learner_homework_submissions.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261130091000_homework_assignment_deadline.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261130092000_homework_submission_grades.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261130093000_homework_storage_deadline_cleanup.sql',import.meta.url),'utf8'));
  }, 60000);
  afterAll(async () => { await db?.close(); });

  async function fixture() {
    const request = randomUUID();
    const first = randomUUID();
    const next = randomUUID();
    const tutor = randomUUID();
    const tutorAccount = randomUUID();
    const tutorSession=randomUUID(),learner=randomUUID(),learnerSession=randomUUID();
    await db.query(`INSERT INTO public.users VALUES ($1,'tutor','active'),($2,'learner','active')`,[tutorAccount,learner]);
    await db.query(`INSERT INTO public.tutoring_requests VALUES ($1,'accepted')`,[request]);
    await db.query(`INSERT INTO tnm_private.test_sessions VALUES
      ($1,$2,'tutor',clock_timestamp()+interval '1 hour'),($3,$4,'learner',clock_timestamp()+interval '1 hour')`,
      [tutorSession,tutorAccount,learnerSession,learner]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)', [tutor,tutorAccount]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',2)", [request]);
    await db.query(`INSERT INTO public.lessons VALUES
      ($1,$3,'2026-11-15 08:00+07','2026-11-15 09:00+07','completed',$4,$5),
      ($2,$3,'2026-11-22 08:00+07','2026-11-22 09:00+07','cancelled',$4,$5)`,
      [first,next,request,tutor,learner]);
    await db.query('INSERT INTO tnm_private.lesson_completion_windows VALUES ($1,$3,1),($2,$3,2)', [first,next,request]);
    await db.query("INSERT INTO public.lesson_cancellations VALUES ($1,'2026-11-19 07:00+07',$2)", [next,randomUUID()]);
    return { request,first,next,tutorAccount,tutorSession,learner,learnerSession };
  }

  async function ready(request: string, asOf: string | null) {
    return (await db.query<{ ready: boolean }>(
      'SELECT tnm_private.class_material_obligations_ready($1,$2) AS ready',[request,asOf])).rows[0].ready;
  }

  it('uses the original cancelled successor as cutoff and closes exactly at that cutoff', async () => {
    const { request,first,next } = await fixture();
    expect(await ready(request,'2026-11-22 07:59:59.999999+07')).toBe(false);
    expect(await ready(request,'2026-11-22 08:00+07')).toBe(true);
    const observed = (await db.query(`SELECT lesson_id,original_ordinal,obligation_state,
      to_char(supplements_deadline_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD HH24:MI') AS due
      FROM tnm_private.class_material_obligation_state($1,'2026-11-22 08:00+07')`,[request])).rows;
    expect(observed).toEqual([
      {lesson_id:first,original_ordinal:1,obligation_state:'deadline_elapsed_with_resolved_materials',due:'2026-11-22 08:00'},
      {lesson_id:next,original_ordinal:2,obligation_state:'cancelled_before_teaching',due:'2026-11-23 09:00'},
    ]);
  });

  it('keeps the original final 24-hour deadline if the lesson was cancelled while underway', async () => {
    const { request,next } = await fixture();
    await db.query("UPDATE public.lesson_cancellations SET cancelled_at='2026-11-22 08:30+07' WHERE lesson_id=$1",[next]);
    expect(await ready(request,'2026-11-23 08:59:59.999999+07')).toBe(false);
    expect(await ready(request,'2026-11-23 09:00+07')).toBe(true);
  });

  it('holds unknown readiness, incomplete original coverage and unaudited termination', async () => {
    const {request,first,next,tutorAccount}=await fixture();
    const after='2026-11-24 08:00+07';
    expect(await ready(request,null)).toBe(false);
    await db.query('INSERT INTO public.lesson_materials(lesson_id,uploaded_by) VALUES ($1,$2)',[first,tutorAccount]);
    expect(await ready(request,after)).toBe(false);
    await db.query('DELETE FROM public.lesson_materials WHERE lesson_id=$1',[first]);
    await db.query('INSERT INTO tnm_private.class_terminations VALUES ($1,clock_timestamp())',[request]);
    expect(await ready(request,after)).toBe(false);
    await db.query('DELETE FROM tnm_private.class_terminations WHERE request_id=$1',[request]);
    await db.query('DELETE FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1',[next]);
    expect(await ready(request,after)).toBe(false);
  });

  it('denies direct execution to clients and the API runtime role', async () => {
    const {rows}=await db.query(`SELECT
      has_function_privilege('authenticated','tnm_private.class_material_obligations_ready(uuid,timestamptz)','EXECUTE') AS client,
      has_function_privilege('tnm_backend','tnm_private.class_material_obligation_state(uuid,timestamptz)','EXECUTE') AS runtime`);
    expect(rows).toEqual([{client:false,runtime:false}]);
  });

  it('requires confirmed bytes and keeps one late ready record per opaque material operation', async () => {
    const s=await fixture();
    const call = async (action:string,body:object={},actor=s.tutorAccount,session=s.tutorSession,lesson=s.first) => {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[actor]);
      const {rows}=await db.query<{data:{id:string;objectKey:string;onTime?:boolean;items?:object[]}}>(
        'SELECT tnm_private.lesson_material_command($1,$2,$3,$4,$5) AS data',
        [actor,session,lesson,action,JSON.stringify(body)]);
      return rows[0].data;
    };
    await db.query(`UPDATE public.lessons SET starts_at=clock_timestamp()-interval '3 days',
      ends_at=clock_timestamp()-interval '3 days'+interval '1 hour' WHERE id=$1`,[s.first]);
    await db.query(`UPDATE public.lessons SET starts_at=clock_timestamp()-interval '2 days',
      ends_at=clock_timestamp()-interval '2 days'+interval '1 hour' WHERE id=$1`,[s.next]);
    const operationId=randomUUID();
    const data={operationId,kind:'lesson_material',originalName:'Lab.zip',sizeBytes:128,sha256:'a'.repeat(64)};
    await expect(call('intent',data,s.learner,s.learnerSession)).rejects.toMatchObject({code:'LM002'});
    const pending=await call('intent',data);
    expect(await call('intent',data)).toEqual(pending);
    await expect(call('intent',{...data,sha256:'b'.repeat(64)})).rejects.toMatchObject({code:'LM009'});
    expect(await call('list',{},s.learner,s.learnerSession)).toEqual({items:[]});
    await expect(call('complete',{operationId})).rejects.toMatchObject({code:'LM009'});
    await db.query("INSERT INTO storage.objects VALUES ('lesson-materials-private',$1,jsonb_build_object('size',128))",[pending.objectKey]);
    const uploaded=await call('complete',{operationId});
    expect(uploaded).toMatchObject({id:pending.id,onTime:false,kind:'lesson_material',sizeBytes:128});
    expect(await call('complete',{operationId})).toEqual(uploaded);
    expect(await call('list',{},s.learner,s.learnerSession)).toEqual({items:[uploaded]});
    const download=await call('download',{materialId:pending.id},s.learner,s.learnerSession);
    expect(download).toMatchObject({objectKey:pending.objectKey,sha256:data.sha256});
    await expect(call('download',{materialId:pending.id},s.learner,s.learnerSession,s.next)).rejects.toMatchObject({code:'LM004'});
    expect((await db.query('SELECT mime_type FROM public.lesson_materials WHERE id=$1',[pending.id])).rows)
      .toEqual([{mime_type:'application/octet-stream'}]);
  });

  it('binds a ready Learner submission to one assignment and allows the assigned Tutor to read it', async () => {
    const s = await fixture();
    const stranger = await fixture();
    const assignment = randomUUID();
    await db.query(`INSERT INTO public.lesson_materials(id,lesson_id,uploaded_by,kind) VALUES($1,$2,$3,'homework')`,
      [assignment,s.first,s.tutorAccount]);
    await db.query(`INSERT INTO tnm_private.lesson_material_uploads(id,operation_id,lesson_id,uploaded_by,kind,original_name,size_bytes,sha256,ready_at)
      VALUES($1,$2,$3,$4,'homework','Exercise.pdf',3,repeat('a',64),clock_timestamp())`, [assignment,randomUUID(),s.first,s.tutorAccount]);
    const call = async (action: string, body: object, actor = s.learner, session = s.learnerSession, lesson = s.first) => {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[actor]);
      return (await db.query<{data:{id:string;objectKey:string;items:object[]}}>(
        'SELECT tnm_private.homework_submission_command($1,$2,$3,$4,$5,$6) AS data',
        [actor,session,lesson,assignment,action,JSON.stringify(body)])).rows[0].data;
    };
    const op = { operationId:randomUUID(),originalName:'Answers.zip',sizeBytes:15,sha256:'b'.repeat(64) };
    await expect(call('intent',op,s.tutorAccount,s.tutorSession)).rejects.toMatchObject({code:'LM002'});
    const intent = await call('intent',op);
    await expect(call('complete',{ operationId:op.operationId })).rejects.toMatchObject({code:'LM009'});
    expect(await call('list',{ limit:21,offset:0 },s.tutorAccount,s.tutorSession)).toEqual({items:[]});
    await db.query("INSERT INTO storage.objects VALUES ('lesson-materials-private',$1,jsonb_build_object('size',15))",[intent.objectKey]);
    const proof = await call('intent',op) as {storageObjectId?:string;storageVersion?:string};
    const submitted = await call('complete',{ operationId:op.operationId,storageObjectId:proof.storageObjectId,storageVersion:proof.storageVersion });
    expect(submitted).toMatchObject({id:intent.id,originalName:'Answers.zip',sizeBytes:15,submittedAt:expect.any(String)});
    expect(submitted).not.toHaveProperty('objectKey');
    expect(await call('complete',{ operationId:op.operationId })).toEqual(submitted);
    expect(await call('list',{ limit:21,offset:0 },s.tutorAccount,s.tutorSession)).toEqual({items:[{...submitted,grade:null}]});
    const download = { materialId:intent.id };
    expect(await call('download',download,s.tutorAccount,s.tutorSession)).toMatchObject({objectKey:intent.objectKey,sha256:op.sha256});
    await expect(call('download',download,stranger.tutorAccount,stranger.tutorSession)).rejects.toMatchObject({code:'LM004'});
    await expect(call('download',download,s.tutorAccount,s.tutorSession,s.next)).rejects.toMatchObject({code:'LM004'});
    const grade = {submissionId:intent.id,operationId:randomUUID(),expectedRevision:0,score:8.25,feedback:'Well explained.'};
    const save = (input: typeof grade) => call('grade',input,s.tutorAccount,s.tutorSession);
    await expect(call('grade',grade)).rejects.toMatchObject({code:'LM004'});
    await expect(call('grade',grade,stranger.tutorAccount,stranger.tutorSession)).rejects.toMatchObject({code:'LM004'});
    await expect(save({...grade,score:10.01})).rejects.toMatchObject({code:'LM001'});
    await expect(save({...grade,feedback:'   '})).rejects.toMatchObject({code:'LM001'});
    const firstGrade=await save(grade);
    expect(firstGrade).toMatchObject({score:8.25,feedback:grade.feedback,revision:1});
    expect(await call('list',{ limit:21,offset:0 })).toEqual({items:[{...submitted,grade:firstGrade}]});
    const revision={...grade,operationId:randomUUID(),expectedRevision:1,score:10,feedback:'Updated after review.'};
    const secondGrade=await save(revision);
    expect(secondGrade).toMatchObject({score:10,feedback:revision.feedback,revision:2});
    expect(await save(grade)).toEqual(firstGrade);
    await expect(save({...grade,operationId:randomUUID()})).rejects.toMatchObject({code:'LM012'});
    await expect(save({...revision,score:9})).rejects.toMatchObject({code:'LM012'});
    expect(await call('list',{ limit:21,offset:0 })).toEqual({items:[{...submitted,grade:secondGrade}]});
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1",[s.first]);
    await expect(call('intent',{...op,operationId:randomUUID()})).rejects.toMatchObject({code:'LM009'});
    await expect(save({...revision,operationId:randomUUID(),expectedRevision:2})).rejects.toMatchObject({code:'LM009'});
    expect(await call('complete',{operationId:op.operationId})).toEqual(submitted);
  });

  it('uses Storage time at the cutoff, permits late verification and claims only late files for cleanup', async () => {
    const s = await fixture();
    const material = async (action: string, body: object, actor = s.tutorAccount, session = s.tutorSession) => {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[actor]);
      return (await db.query<{data:{id:string;objectKey:string;deadlineAt:string;submissionDeadlineAt:string;items:object[]}}>(
        'SELECT tnm_private.lesson_material_command($1,$2,$3,$4,$5) AS data',
        [actor,session,s.first,action,JSON.stringify(body)])).rows[0].data;
    };
    const operationId = randomUUID();
    const fields = {operationId,kind:'homework',originalName:'Assignment.txt',sizeBytes:3,sha256:'a'.repeat(64)};
    const submissionDeadlineAt = new Date(Date.now()+60_000).toISOString();
    await expect(material('intent',fields)).rejects.toMatchObject({code:'LM011'});
    await expect(material('intent',{...fields,submissionDeadlineAt:'2020-01-01T12:00:00+07:00'})).rejects.toMatchObject({code:'LM011'});
    await expect(material('intent',{...fields,kind:'reference',submissionDeadlineAt})).rejects.toMatchObject({code:'LM001'});
    const assignment = await material('intent',{...fields,submissionDeadlineAt});
    await expect(material('intent',{...fields,submissionDeadlineAt:new Date(Date.now()+90_000).toISOString()})).rejects.toMatchObject({code:'LM009'});
    await db.query("INSERT INTO storage.objects VALUES ('lesson-materials-private',$1,jsonb_build_object('size',3))",[assignment.objectKey]);
    const ready = await material('complete',{operationId});
    expect(Date.parse(ready.submissionDeadlineAt)).toBe(Date.parse(submissionDeadlineAt));
    expect(ready.deadlineAt).not.toEqual(ready.submissionDeadlineAt);
    expect(await material('list',{},s.learner,s.learnerSession)).toEqual({items:[ready]});

    const call = async (action: string, body: object) => (await db.query<{data:{id:string;objectKey:string;submittedAt:string;readyAt:string;
      storageObjectId:string;storageVersion:string}}>(
      'SELECT tnm_private.homework_submission_command($1,$2,$3,$4,$5,$6) AS data',
      [s.learner,s.learnerSession,s.first,assignment.id,action,JSON.stringify({...body,storageProtocol:2})])).rows[0].data;
    const submission = {operationId:randomUUID(),originalName:'Answer.txt',sizeBytes:3,sha256:'b'.repeat(64)};
    const inFlight = {...submission,operationId:randomUUID()};
    const missing = {...submission,operationId:randomUUID()};
    const timely = await call('intent',submission);
    const late = await call('intent',inFlight);
    await call('intent',missing);
    // Synthetic object rows only in embedded PostgreSQL. The Staging check stores bytes through the real provider.
    const cutoff = new Date(Date.now()-2000).toISOString();
    const savedAt = new Date(Date.parse(cutoff)-1).toISOString();
    await db.query('UPDATE tnm_private.lesson_material_uploads SET submission_deadline_at=$2 WHERE id=$1',[assignment.id,cutoff]);
    await db.query(`INSERT INTO storage.objects VALUES
      ('lesson-materials-private',$1,jsonb_build_object('size',3),$2),
      ('lesson-materials-private',$3,jsonb_build_object('size',3),$4)`,[timely.objectKey,savedAt,late.objectKey,cutoff]);
    const claim = (id: string | null) => db.query('SELECT object_key FROM tnm_private.homework_late_upload_cleanup_claim($1)',[id]);
    expect((await claim(timely.id)).rows).toEqual([]);
    expect(await call('complete',{operationId:inFlight.operationId})).toMatchObject({rejected:'deadline',intentId:late.id});
    expect((await db.query(`SELECT rejected_at IS NOT NULL AS rejected,late_object_id IS NOT NULL AS bound
      FROM tnm_private.homework_upload_intents WHERE id=$1`,[late.id])).rows).toEqual([{rejected:true,bound:true}]);
    expect((await claim(null)).rows).toEqual([{object_key:late.objectKey}]);
    expect((await claim(late.id)).rows).toEqual([]);
    await db.query("UPDATE tnm_private.homework_upload_intents SET cleanup_retry_at=clock_timestamp() WHERE id=$1",[late.id]);
    expect((await claim(late.id)).rows).toEqual([{object_key:late.objectKey}]);
    // No accepted file may be deleted, even if a record happened to predate this deadline policy.
    const proof = await call('intent',submission);
    expect(proof).toMatchObject({id:timely.id,storageObjectId:expect.any(String)});
    await expect(call('complete',{operationId:submission.operationId,storageObjectId:proof.storageObjectId,storageVersion:'replaced'}))
      .rejects.toMatchObject({code:'LM009'});
    const receipt = await call('complete',{operationId:submission.operationId,storageObjectId:proof.storageObjectId,storageVersion:proof.storageVersion});
    expect(Date.parse(receipt.submittedAt)).toBe(Date.parse(savedAt));
    expect(Date.parse(receipt.readyAt)).toBeGreaterThanOrEqual(Date.parse(cutoff));
    await expect(call('intent',{...submission,operationId:randomUUID()})).rejects.toMatchObject({code:'LM010'});
    expect(await call('complete',{operationId:inFlight.operationId})).toMatchObject({rejected:'deadline',intentId:late.id});
    await db.query('DELETE FROM storage.objects WHERE name=$1',[late.objectKey]); // Synthetic fixture only.
    await expect(call('intent',inFlight)).rejects.toMatchObject({code:'LM010'});
    await expect(call('complete',{operationId:missing.operationId})).rejects.toMatchObject({code:'LM010'});
    expect(await call('complete',{operationId:submission.operationId})).toEqual(receipt);
    expect((await claim(timely.id)).rows).toEqual([]);
    expect((await db.query('SELECT count(*)::int AS count FROM public.homework_submissions WHERE assignment_id=$1',[assignment.id])).rows)
      .toEqual([{count:1}]);
  });
});
