import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// These tests execute the migrated RPCs against local PostgreSQL. Seeded Storage
// metadata represents completed objects; the actual provider clock is tested separately.
const baseSchema = `
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE ROLE supabase_auth_admin;
CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA tnm_private TO tnm_backend,anon,authenticated;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz DEFAULT clock_timestamp(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),version text DEFAULT 'fixture-original',UNIQUE(bucket_id,name));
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
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE tnm_private.class_terminations(request_id uuid PRIMARY KEY,effective_at timestamptz);
CREATE TABLE tnm_private.lesson_completion_windows(lesson_id uuid PRIMARY KEY,request_id uuid,original_ordinal integer,
  UNIQUE(request_id,original_ordinal));
CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,session_count integer);
CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY,account_id uuid,role text,expires_at timestamptz,scope text);
CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz)
LANGUAGE sql AS $$ SELECT account_id,role,expires_at FROM tnm_private.test_sessions WHERE id=$1 $$;
CREATE FUNCTION tnm_private.auth_v5_session_access_scope(uuid) RETURNS text
LANGUAGE sql AS $$ SELECT scope FROM tnm_private.test_sessions WHERE id=$1 $$;
CREATE FUNCTION tnm_private.request_tuition_lock(uuid,boolean) RETURNS public.tutoring_requests
LANGUAGE sql AS $$ SELECT * FROM public.tutoring_requests WHERE id=$1 FOR UPDATE $$;
`;

const source = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const migration = '20261201100000_homework_submission_lifecycle';
const unknownStorageMigration = '20261201101500_homework_unknown_storage_receipt';
const cleanupSignalMigration = '20261201102000_homework_cleanup_overdue_signal';
const objectSize = 22;
const sha256 = 'a'.repeat(64);
const operation = (originalName = 'Answer.pdf') => ({ operationId:randomUUID(), originalName, sizeBytes:objectSize, sha256 });
const page = { limit:21, offset:0 };
type Actor = { id:string; session:string };
type Result = {
  id:string; objectKey:string; allowUpload?:boolean; storageObjectId:string; storageVersion:string;
  submittedAt:string; readyAt:string; attemptKind:'initial'|'resubmission'; attemptNumber:number; contentRevision:number;
  tutorDownloadRequestedAt:string|null; canEdit:boolean; canDelete:boolean; canGrade:boolean;
  items:Result[]; grade:null|{score:number;revision:number;feedback:string};
  submissionState:{canSubmit:boolean;kind:null|'initial'|'resubmission';awaitingGrade:boolean};
};

describe('HW-01–HW-07 sequential homework migration', () => {
  let db:PGlite;
  let historical:Awaited<ReturnType<typeof fixture>>;
  let legacyIds:string[];

  async function actor(role:'learner'|'tutor', scope='business'):Promise<Actor> {
    const id=randomUUID(), session=randomUUID();
    await db.query("INSERT INTO public.users VALUES($1,$2,'active')",[id,role]);
    await db.query("INSERT INTO tnm_private.test_sessions VALUES($1,$2,$3,clock_timestamp()+interval '1 hour',$4)",[session,id,role,scope]);
    return {id,session};
  }

  async function fixture(deadline:string|null=null) {
    const request=randomUUID(), lesson=randomUUID(), assignment=randomUUID(), profile=randomUUID();
    const learner=await actor('learner'), tutor=await actor('tutor');
    await db.query("INSERT INTO public.tutoring_requests VALUES($1,'accepted')",[request]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)',[profile,tutor.id]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,'bound',1)",[request]);
    await db.query(`INSERT INTO public.lessons VALUES($1,$2,clock_timestamp()-interval '1 day',
      clock_timestamp()-interval '23 hours','completed',$3,$4)`,[lesson,request,profile,learner.id]);
    await db.query('INSERT INTO tnm_private.lesson_completion_windows VALUES($1,$2,1)',[lesson,request]);
    await db.query(`INSERT INTO tnm_private.lesson_material_uploads(id,operation_id,lesson_id,uploaded_by,kind,original_name,
      size_bytes,sha256,ready_at,submission_deadline_at) VALUES($1,$2,$3,$4,'homework','Exercise.pdf',3,repeat('a',64),clock_timestamp(),$5)`,
    [assignment,randomUUID(),lesson,tutor.id,deadline]);
    await db.query(`INSERT INTO public.lesson_materials(id,lesson_id,uploaded_by,kind,storage_key,original_name,mime_type,size_bytes,sha256,created_at)
      SELECT id,lesson_id,uploaded_by,kind,lesson_id::text||'/'||id::text,original_name,'application/octet-stream',size_bytes,sha256,ready_at
      FROM tnm_private.lesson_material_uploads WHERE id=$1`,[assignment]);
    const invoke=async (action:string,body:object,caller=learner,assignmentId=assignment) => {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[caller.id]);
      const result = await db.query<{data:Result}>('SELECT tnm_private.homework_submission_command($1,$2,$3,$4,$5,$6) AS data',
        [caller.id,caller.session,lesson,assignmentId,action,JSON.stringify({...body,storageProtocol:2})]);
      return result.rows[0].data;
    };
    const list=(caller=learner)=>invoke('list',page,caller);
    const download=(id:string,caller=tutor)=>invoke('download',{materialId:id},caller);
    const grade=(submissionId:string,score=0,expectedRevision=0, operationId=randomUUID())=>invoke('grade',
      {submissionId,score,expectedRevision,operationId,feedback:'Feedback after checking the exact version.'},tutor);
    return {request,lesson,assignment,learner,tutor,invoke,list,download,grade};
  }

  async function savedObject(key:string,at?:string,takeSize=objectSize) {
    const proof=await db.query<{storageObjectId:string;storageVersion:string}>(`INSERT INTO storage.objects(bucket_id,name,metadata,created_at)
      VALUES ('lesson-materials-private',$1,jsonb_build_object('size',$2::integer),coalesce($3::timestamptz,clock_timestamp()))
      RETURNING id AS "storageObjectId",version AS "storageVersion"`,[key,takeSize,at??null]);
    return proof.rows[0];
  }

  async function stage(f:Awaited<ReturnType<typeof fixture>>,at?:string) {
    const input=operation();
    const intent=await f.invoke('intent',input);
    const proof=await savedObject(intent.objectKey,at);
    return {input,intent,proof,complete:()=>f.invoke('complete',{operationId:input.operationId,...proof})};
  }

  async function pastLease(intentId:string) {
    await db.query("UPDATE tnm_private.homework_upload_intents SET upload_lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[intentId]);
  }

  beforeAll(async()=>{
    db=new PGlite();
    await db.exec(baseSchema);
    for (const name of ['20261127191056_class_material_obligation_status','20261127194358_lesson_materials_ready_storage',
      '20261130090000_learner_homework_submissions','20261130091000_homework_assignment_deadline',
      '20261130092000_homework_submission_grades','20261130093000_homework_storage_deadline_cleanup']) await db.exec(source(name));
    historical=await fixture();
    legacyIds=[randomUUID(),randomUUID(),randomUUID()].sort();
    for (const [index,id] of legacyIds.entries()) {
      // Pre-migration data could share an immutable file key. Keep both rows.
      const key=`${historical.lesson}/homework-submissions/${index<2?legacyIds[0]:id}`;
      if(index!==1) await savedObject(key);
      await db.query(`INSERT INTO public.homework_submissions(id,lesson_id,learner_id,assignment_id,storage_key,original_name,
        size_bytes,sha256,mime_type,submitted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'application/octet-stream',$9)`,
      [id,historical.lesson,historical.learner.id,historical.assignment,key,`Legacy ${index}.pdf`,objectSize,sha256,
        index<2?'2026-01-01T12:00:00Z':'2026-01-02T12:00:00Z']);
    }
    await db.query(`INSERT INTO tnm_private.homework_submission_grades(submission_id,revision,tutor_id,operation_id,score,feedback)
      VALUES($1,1,$2,$3,7,'Original historical grade.')`,[legacyIds[2],historical.tutor.id,randomUUID()]);
    await db.exec(source(migration));
    await db.exec(source(unknownStorageMigration));
    await db.exec(source(cleanupSignalMigration));
    await db.exec(source('20261202090000_learning_file_security_boundaries'));
    await db.exec(source('20261202090100_learning_file_infection_fence'));
    await db.exec(source('20261202090200_learning_file_fixture_rpc_fence'));
    await db.exec(source('20261202090300_learning_material_cleanup_claim'));
    await db.exec(source('20261202090400_learning_material_cleanup_sweep_guard'));
    await db.exec(source('20261202090500_learning_file_workflow_approval'));
    await db.exec(source('20261202090600_learning_file_block_cleanup'));
    await db.exec(source('20261202090700_homework_historical_storage_readback'));
  },60000);

  afterAll(async()=>{await db?.close();});

  it('returns a read-only exact candidate for historical revision one after authorization and rejects replacement metadata',async()=>{
    const f=await fixture(), staged=await stage(f), item=await staged.complete();
    await db.exec('BEGIN');
    try {
      await db.query('UPDATE tnm_private.homework_submission_versions SET storage_object_id=NULL,storage_version=NULL WHERE submission_id=$1',[item.id]);
      await db.query(`INSERT INTO tnm_private.learning_file_workflow_approval(policy_revision,release_environment,storage_origin)
        VALUES('lesson-attachment-v1','staging','https://gxplhjprdiomwdrmjwge.supabase.co')`);
      await db.query("SELECT set_config('tnm.learning_file_protocol_lesson',$1,true),set_config('tnm.learning_file_protocol_revision','lesson-attachment-v1',true)",[f.lesson]);
      await f.download(item.id);
      const read=()=>f.invoke('download-check',{submissionId:item.id,contentRevision:1},f.tutor);
      expect(await read()).toMatchObject({id:item.id,contentRevision:1,...staged.proof});
      expect((await db.query('SELECT storage_object_id, storage_version FROM tnm_private.homework_submission_versions WHERE submission_id=$1',[item.id])).rows)
        .toEqual([{storage_object_id:null,storage_version:null}]);
      await db.query('UPDATE tnm_private.homework_submission_versions SET storage_version=$2 WHERE submission_id=$1',[item.id,'different-version']);
      await db.exec('SAVEPOINT known_field');
      await expect(read()).rejects.toMatchObject({code:'TF006'});
      await db.exec('ROLLBACK TO SAVEPOINT known_field');
      await db.query('UPDATE tnm_private.homework_submission_versions SET storage_version=NULL WHERE submission_id=$1',[item.id]);
      await db.query("UPDATE storage.objects SET created_at=clock_timestamp()+interval '2 seconds' WHERE id=$1",[staged.proof.storageObjectId]);
      await expect(read()).rejects.toMatchObject({code:'TF006'});
    } finally { await db.exec('ROLLBACK'); }
  });

  it('queues only the exact pending material in the block transaction even without a subsequent discard',async()=>{
    const f=await fixture(), pending=randomUUID(), key=f.lesson+'/'+pending;
    await db.query(`INSERT INTO tnm_private.lesson_material_uploads(id,operation_id,lesson_id,uploaded_by,kind,original_name,size_bytes,sha256)
      VALUES($1,$2,$3,$4,'reference','fixture.txt',$5,$6)`,[pending,randomUUID(),f.lesson,f.tutor.id,objectSize,sha256]);
    const proof=await savedObject(key), readyKey=f.lesson+'/'+f.assignment;
    const ready=await savedObject(readyKey,undefined,3);
    const block=(id:string,path:string,objectId:string,version:string,size:number)=>db.query(
      'SELECT tnm_private.learning_file_block($1,$2,$3,$4,$5)',[id,path,JSON.stringify([objectId,version]),sha256,size]);
    const queue=(path:string)=>db.query('SELECT storage_object_id,storage_version FROM tnm_private.homework_storage_cleanup WHERE storage_key=$1',[path]);
    await block(pending,key,proof.storageObjectId,'stale',objectSize);
    expect((await queue(key)).rows).toEqual([]);
    await block(f.assignment,readyKey,ready.storageObjectId,ready.storageVersion,3);
    expect((await queue(readyKey)).rows).toEqual([]);
    for(let i=0;i<2;i++) await block(pending,key,proof.storageObjectId,proof.storageVersion,objectSize);
    expect((await queue(key)).rows).toEqual([{storage_object_id:proof.storageObjectId,storage_version:proof.storageVersion}]);
    expect((await db.query('SELECT object_key FROM tnm_private.learning_material_cleanup_claim($1)',[pending])).rows).toEqual([{object_key:key}]);
  });

  it('enforces the upload lease after a block and preserves an already downloaded homework revision',async()=>{
    const f=await fixture(), pending=await stage(f);
    const block=(id:string,entry:typeof pending)=>db.query('SELECT tnm_private.learning_file_block($1,$2,$3,$4,$5)',
      [id,entry.intent.objectKey,JSON.stringify([entry.proof.storageObjectId,entry.proof.storageVersion]),sha256,objectSize]);
    const claim=()=>db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[pending.intent.id]);
    await block(pending.intent.id,pending);
    expect((await claim()).rows).toEqual([]);
    await pastLease(pending.intent.id);
    expect((await claim()).rows).toEqual([{object_key:pending.intent.objectKey}]);
    expect(await pending.complete()).toMatchObject({rejected:true,reason:'verification'});
    const fresh=await fixture(), committed=await stage(fresh), result=await committed.complete();
    await fresh.download(result.id);
    await block(result.id,committed);
    expect((await db.query('SELECT id FROM tnm_private.homework_storage_cleanup WHERE storage_key=$1',[committed.intent.objectKey])).rows).toEqual([]);
    expect((await fresh.list()).items[0]).toMatchObject({id:result.id,contentRevision:1,tutorDownloadRequestedAt:expect.any(String)});
  });

  it('persists an attested non-infection rejection without adding an infection block or changing a READY file',async()=>{
    const f=await fixture(), pending=await stage(f);
    const reject=(entry:typeof pending,version=entry.proof.storageVersion)=>db.query<{rejected:boolean}>(
      'SELECT tnm_private.learning_file_reject_pending($1,$2,$3,$4,$5) AS rejected',
      [entry.intent.id,entry.intent.objectKey,JSON.stringify([entry.proof.storageObjectId,version]),sha256,objectSize]);
    expect((await reject(pending,'other-version')).rows).toEqual([{rejected:false}]);
    expect((await reject(pending)).rows).toEqual([{rejected:true}]);
    expect((await reject(pending)).rows).toEqual([{rejected:true}]);
    expect((await db.query('SELECT file_id FROM tnm_private.learning_file_security_blocks WHERE file_id=$1',[pending.intent.id])).rows).toEqual([]);
    expect((await db.query('SELECT storage_object_id,storage_version FROM tnm_private.homework_storage_cleanup WHERE intent_id=$1',[pending.intent.id])).rows)
      .toEqual([{storage_object_id:pending.proof.storageObjectId,storage_version:pending.proof.storageVersion}]);
    expect((await db.query('SELECT * FROM tnm_private.homework_storage_cleanup_claim($1)',[pending.intent.id])).rows).toEqual([]);
    await pastLease(pending.intent.id);
    expect((await db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[pending.intent.id])).rows)
      .toEqual([{object_key:pending.intent.objectKey}]);
    const other=await fixture(), ready=await stage(other);
    await ready.complete();
    expect((await reject(ready)).rows).toEqual([{rejected:false}]);
    expect((await db.query('SELECT id FROM tnm_private.homework_storage_cleanup WHERE storage_key=$1',[ready.intent.objectKey])).rows).toEqual([]);
  });

  it('blocks a pending replacement key without treating the current homework file as its cleanup target',async()=>{
    const f=await fixture(), original=await stage(f), item=await original.complete();
    const candidate=await f.invoke('replace-intent',{...operation('Updated.txt'),submissionId:item.id,expectedRevision:1});
    const proof=await savedObject(candidate.objectKey);
    await f.download(item.id);
    await db.query('SELECT tnm_private.learning_file_block($1,$2,$3,$4,$5)',[
      item.id,candidate.objectKey,JSON.stringify([proof.storageObjectId,proof.storageVersion]),sha256,objectSize,
    ]);
    const pairs=await db.query('SELECT intent_id,storage_key FROM tnm_private.homework_storage_cleanup WHERE storage_key IN ($1,$2)',
      [original.intent.objectKey,candidate.objectKey]);
    expect(pairs.rows).toEqual([{intent_id:candidate.id,storage_key:candidate.objectKey}]);
    expect((await f.list()).items[0]).toMatchObject({id:item.id,contentRevision:1,tutorDownloadRequestedAt:expect.any(String)});
  });

  it('keeps approval off by default and fences homework and material RPCs for an approved workflow',async()=>{
    const f=await fixture();
    const staged=await stage(f);
    const item=await staged.complete();
    const outsider=await actor('tutor');
    const stageOrigin='https://gxplhjprdiomwdrmjwge.supabase.co';
    const scope=async()=> (await db.query<{scope:number}>(
      'SELECT scope FROM tnm_private.learning_file_workflow_scope($1,$2)',[f.lesson,f.tutor.id])).rows[0].scope;
    expect(await scope()).toBe(0);
    await db.query(`INSERT INTO tnm_private.learning_file_workflow_approval(policy_revision,release_environment,storage_origin)
      VALUES('lesson-attachment-v1','staging',$1)`,[stageOrigin]);
    try {
      expect(await scope()).toBe(3);
      await expect(f.download(item.id)).rejects.toMatchObject({code:'TF006'});
      await db.query("SELECT set_config('tnm.learning_file_protocol_lesson',$1,false)",[f.lesson]);
      await expect(f.download(item.id)).rejects.toMatchObject({code:'TF006'});
      await expect(db.query('SELECT tnm_private.lesson_material_command($1,$2,$3,$4,$5)',
        [f.tutor.id,f.tutor.session,f.lesson,'download',JSON.stringify({materialId:f.assignment})]))
        .rejects.toMatchObject({code:'TF006'});
      await db.query("SELECT set_config('tnm.learning_file_protocol_revision','lesson-attachment-v1',false)");
      await expect(f.download(item.id)).resolves.toMatchObject({id:item.id});
      await expect(f.download(item.id,outsider)).rejects.toMatchObject({code:'LM004'});
    } finally {
      await db.exec(`RESET tnm.learning_file_protocol_lesson;
        RESET tnm.learning_file_protocol_revision;
        DELETE FROM tnm_private.learning_file_workflow_approval`);
    }
  });

  it('commits the first valid Tutor lock even if Storage later cannot prove the current version',async()=>{
    const f=await fixture();
    const staged=await stage(f);
    const item=await staged.complete();
    await db.query('DELETE FROM storage.objects WHERE id=$1',[staged.proof.storageObjectId]);
    await f.download(item.id);
    await expect(f.invoke('download-check',{submissionId:item.id,contentRevision:1},f.tutor))
      .rejects.toMatchObject({code:'TF006'});
    await f.download(item.id);
    expect((await f.list()).items[0]).toMatchObject({canEdit:false,canDelete:false,tutorDownloadRequestedAt:expect.any(String)});
    const audit=await db.query<{n:number}>('SELECT count(*)::integer AS n FROM public.audit_logs WHERE entity_id=$1 AND action=$2',
      [item.id,'homework.tutor_download_requested']);
    expect(audit.rows[0].n).toBe(1);
  });

  it('binds the actual Storage id and version at material READY and rechecks it on authorized download',async()=>{
    const f=await fixture(), op=randomUUID();
    const body={operationId:op,kind:'reference',originalName:'fixture.txt',sizeBytes:objectSize,sha256};
    const command=async (action:string,input:object,caller=f.tutor)=>{
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[caller.id]);
      const result=await db.query<{data:Result}>(
        'SELECT tnm_private.security_lesson_material_command($1,$2,$3,$4,$5) AS data',
        [caller.id,caller.session,f.lesson,action,JSON.stringify(input)]);
      return result.rows[0].data;
    };
    const intent=await command('intent',body);
    const proof=await savedObject(intent.objectKey);
    expect(await command('intent',body)).toMatchObject(proof);
    await expect(command('complete',{operationId:op,...proof,storageVersion:'stale'})).rejects.toMatchObject({code:'TF006'});
    const ready=await db.query('SELECT id FROM public.lesson_materials WHERE id=$1',[intent.id]);
    expect(ready.rows).toEqual([]);
    await command('complete',{operationId:op,...proof});
    expect(await command('download',{materialId:intent.id},f.learner)).toMatchObject(proof);
    await expect(command('download',{materialId:intent.id},await actor('learner'))).rejects.toMatchObject({code:'LM004'});
    const rejectedBody={...body,operationId:randomUUID()};
    const rejected=await command('intent',rejectedBody);
    const rejectedProof=await savedObject(rejected.objectKey);
    await command('discard',{...rejectedBody,...rejectedProof});
    const secondBody={...body,operationId:randomUUID()};
    const second=await command('intent',secondBody);
    const secondProof=await savedObject(second.objectKey);
    await command('discard',{...secondBody,...secondProof});
    const claim=(materialId:string)=>db.query<{id:string;object_key:string}>(
      'SELECT * FROM tnm_private.learning_material_cleanup_claim($1)',[materialId]);
    const before=await db.query('SELECT retry_at FROM tnm_private.homework_storage_cleanup WHERE storage_key=$1',[second.objectKey]);
    expect((await claim(intent.id)).rows).toEqual([]);
    const { rows:[job] }=await claim(rejected.id);
    expect(job).toMatchObject({object_key:rejected.objectKey});
    expect((await claim(rejected.id)).rows).toEqual([]);
    expect((await db.query('SELECT retry_at FROM tnm_private.homework_storage_cleanup WHERE storage_key=$1',[second.objectKey])).rows).toEqual(before.rows);
    await db.query('DELETE FROM storage.objects WHERE id=$1',[rejectedProof.storageObjectId]);
    const ack=(id:string,key:string)=>db.query('SELECT tnm_private.homework_storage_cleanup_ack($1,$2) AS done',[id,key]);
    expect((await ack(job.id,job.object_key)).rows).toEqual([{done:true}]);
    expect((await claim(rejected.id)).rows).toEqual([]);
    expect((await db.query('SELECT 1 FROM storage.objects WHERE name=$1',[second.objectKey])).rows).toHaveLength(1);
    await db.query('INSERT INTO tnm_private.homework_storage_cleanup(storage_key,storage_object_id,storage_version) VALUES($1,$2,$3)',
      [intent.objectKey,proof.storageObjectId,proof.storageVersion]);
    await db.query('UPDATE storage.objects SET version=$2 WHERE id=$1',[secondProof.storageObjectId,randomUUID()]);
    expect((await claim(intent.id)).rows).toEqual([]);
    expect((await claim(second.id)).rows).toEqual([]);
    const sweep=await db.query<{object_key:string}>('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim(NULL)');
    expect(sweep.rows.map(row=>row.object_key)).not.toContain(intent.objectKey);
    expect(sweep.rows.map(row=>row.object_key)).not.toContain(second.objectKey);
    await expect(command('intent',rejectedBody)).rejects.toMatchObject({code:'LM009'});
  });

  it('requires the marked backend transaction for byte operations on an enrolled lesson only',async()=>{
    const f=await fixture();
    const staged=await stage(f);
    const item=await staged.complete();
    await db.query('INSERT INTO tnm_private.learning_file_security_fixtures VALUES ($1,$2)',[f.lesson,f.tutor.id]);
    await expect(f.download(item.id)).rejects.toMatchObject({code:'TF006'});
    expect((await f.list(f.tutor)).items[0].tutorDownloadRequestedAt).toBeNull();
    await expect(f.invoke('intent',operation())).rejects.toMatchObject({code:'LM002'});
    await db.exec('BEGIN');
    try {
      await db.query("SELECT set_config('tnm.learning_file_protocol_lesson',$1,true)",[f.lesson]);
      await expect(f.download(item.id)).resolves.toMatchObject({id:item.id});
      await db.exec('COMMIT');
    } catch (error) { await db.exec('ROLLBACK'); throw error; }
    await expect(f.download(item.id)).rejects.toMatchObject({code:'TF006'});
    expect((await f.list(f.tutor)).items[0].tutorDownloadRequestedAt).toEqual(expect.any(String));
  });

  it('retains historic grades with no invented download time and gates all legacy ungraded submissions',async()=>{
    const result=await historical.list();
    expect(result.items.map(s=>[s.id,s.attemptKind,s.attemptNumber,s.tutorDownloadRequestedAt])).toEqual([
      [legacyIds[2],'resubmission',3,null],[legacyIds[1],'resubmission',2,null],[legacyIds[0],'initial',1,null],
    ]);
    expect(result.items[0].grade).toMatchObject({score:7,revision:1,feedback:'Original historical grade.'});
    expect(result.submissionState).toMatchObject({canSubmit:false,awaitingGrade:true});
    await expect(historical.invoke('intent',operation())).rejects.toMatchObject({code:'LM012'});
    for (const id of legacyIds.slice(0,2)) {
      await historical.download(id);
      await historical.grade(id);
    }
    expect((await historical.list()).submissionState).toMatchObject({canSubmit:true,kind:'resubmission',awaitingGrade:false});
    await expect(historical.invoke('delete',{submissionId:legacyIds[2],expectedRevision:1,operationId:randomUUID()}))
      .rejects.toMatchObject({code:'LM012'});
  });

  it('permits only one in-flight winner per chain, requires each grade including zero, and allows three resubmissions',async()=>{
    const f=await fixture();
    const closeoutEligibility=async()=> (await db.query<{ready:boolean}>(`SELECT tnm_private.class_material_obligations_ready(
      $1,clock_timestamp()+interval '2 hours') AS ready`,[f.request])).rows[0].ready;
    expect(await closeoutEligibility()).toBe(true);
    const winner=await stage(f), contender=await stage(f);
    let item=await winner.complete();
    expect(item).toMatchObject({id:winner.intent.id,attemptKind:'initial',attemptNumber:1,contentRevision:1,grade:null});
    expect(item).not.toHaveProperty('objectKey');
    expect(await winner.complete()).toEqual(item);
    expect((await f.list()).submissionState).toMatchObject({canSubmit:false,awaitingGrade:true});
    expect(await closeoutEligibility()).toBe(true);
    await expect(f.grade(item.id)).rejects.toMatchObject({code:'LM013'});
    await f.download(item.id);
    expect((await f.list()).submissionState.canSubmit).toBe(false);
    const firstGrade=await f.grade(item.id,0);
    expect(firstGrade).toMatchObject({score:0,revision:1});
    expect(await contender.complete()).toMatchObject({rejected:true,reason:'conflict',intentId:contender.intent.id});
    await pastLease(contender.intent.id);
    const claims=await db.query<{id:string;object_key:string}>('SELECT * FROM tnm_private.homework_storage_cleanup_claim($1)',[contender.intent.id]);
    expect(claims.rows).toMatchObject([{object_key:contender.intent.objectKey}]);
    expect((await db.query<{ack:boolean}>('SELECT tnm_private.homework_storage_cleanup_ack($1,$2) AS ack',
      [claims.rows[0].id,contender.intent.objectKey])).rows).toEqual([{ack:false}]);
    await db.query('DELETE FROM storage.objects WHERE name=$1',[contender.intent.objectKey]);
    expect((await db.query<{ack:boolean}>('SELECT tnm_private.homework_storage_cleanup_ack($1,$2) AS ack',
      [claims.rows[0].id,contender.intent.objectKey])).rows).toEqual([{ack:true}]);

    for (let number=2;number<=4;number++) {
      expect((await f.list()).submissionState).toMatchObject({canSubmit:true,kind:'resubmission'});
      item=await (await stage(f)).complete();
      expect(item).toMatchObject({attemptKind:'resubmission',attemptNumber:number,grade:null});
      await expect(f.invoke('intent',operation())).rejects.toMatchObject({code:'LM012'});
      await f.download(item.id);
      await f.grade(item.id,number);
    }
    expect((await f.list()).items.map(i=>i.grade?.score)).toEqual([4,3,2,0]);
  });

  it('DV-16 rejects Storage objects without completion time and preserves the accepted revision',async()=>{
    const f=await fixture();
    const missing=await stage(f);
    await db.query('UPDATE storage.objects SET created_at=NULL WHERE id=$1',[missing.proof.storageObjectId]);
    await expect(missing.complete()).rejects.toMatchObject({code:'TF006'});
    expect((await f.list()).items).toEqual([]);
    expect((await db.query('SELECT id FROM public.homework_submissions WHERE assignment_id=$1',[f.assignment])).rows).toEqual([]);
    expect((await db.query('SELECT submission_id FROM tnm_private.homework_submission_versions WHERE submission_id=$1',[missing.intent.id])).rows).toEqual([]);
    const initial=await stage(f), item=await initial.complete();
    const before=(await db.query('SELECT content_revision,storage_key,sha256,submitted_at FROM public.homework_submissions WHERE id=$1',[item.id])).rows;
    const edit=operation('Replacement.pdf');
    const pending=await f.invoke('replace-intent',{...edit,submissionId:item.id,expectedRevision:1});
    const proof=await savedObject(pending.objectKey);
    await db.query('UPDATE storage.objects SET created_at=NULL WHERE id=$1',[proof.storageObjectId]);
    await expect(f.invoke('complete',{operationId:edit.operationId,...proof})).rejects.toMatchObject({code:'TF006'});
    expect((await db.query('SELECT content_revision,storage_key,sha256,submitted_at FROM public.homework_submissions WHERE id=$1',[item.id])).rows).toEqual(before);
    expect((await db.query('SELECT revision,storage_object_id,retired_at FROM tnm_private.homework_submission_versions WHERE submission_id=$1',[item.id])).rows)
      .toEqual([{revision:1,storage_object_id:initial.proof.storageObjectId,retired_at:null}]);
    expect((await f.list()).items[0]).toMatchObject({id:item.id,contentRevision:1});
    expect(await f.download(item.id,f.learner)).toMatchObject({id:item.id,contentRevision:1,objectKey:initial.intent.objectKey});
  });

  it('preserves an active version after a losing replacement and denies reactivation after delete',async()=>{
    const f=await fixture();
    const initial=await stage(f);
    const item=await initial.complete();
    const file=operation('Revised.pdf');
    const edit={...file,submissionId:item.id,expectedRevision:1};
    const replace=await f.invoke('replace-intent',edit);
    const proof=await savedObject(replace.objectKey);
    const completed=await f.invoke('complete',{operationId:file.operationId,...proof});
    expect(completed).toMatchObject({id:item.id,attemptKind:'initial',attemptNumber:1,contentRevision:2,originalName:'Revised.pdf'});
    const previous=(await f.download(item.id,f.learner));
    expect(previous).toMatchObject({contentRevision:2,objectKey:replace.objectKey});
    expect((await f.list()).items[0]).toMatchObject({canEdit:true,tutorDownloadRequestedAt:null});
    const nextEdit=operation('Competing.pdf');
    const loser=await f.invoke('replace-intent',{...nextEdit,submissionId:item.id,expectedRevision:2});
    const loserProof=await savedObject(loser.objectKey);
    const download=await f.download(item.id);
    expect(download).toMatchObject({contentRevision:2,objectKey:replace.objectKey});
    expect(await f.invoke('complete',{operationId:nextEdit.operationId,...loserProof}))
      .toMatchObject({rejected:true,reason:'conflict',intentId:loser.id});
    expect((await f.list()).items[0]).toMatchObject({id:item.id,contentRevision:2,canEdit:false,canDelete:false,
      tutorDownloadRequestedAt:expect.any(String)});
    await expect(f.invoke('download-check',{submissionId:item.id,contentRevision:1},f.tutor)).rejects.toMatchObject({code:'LM012'});
    await expect(f.invoke('delete',{submissionId:item.id,expectedRevision:2,operationId:randomUUID()})).rejects.toMatchObject({code:'LM012'});
    expect(await f.grade(item.id,0)).toMatchObject({score:0,revision:1});
    const retry=await stage(f);
    const resubmission=await retry.complete();
    const del={submissionId:resubmission.id,expectedRevision:1,operationId:randomUUID()};
    const deleted=await f.invoke('delete',del);
    expect(deleted).toMatchObject({id:resubmission.id,deletedAt:expect.any(String)});
    expect(await f.invoke('delete',del)).toEqual(deleted);
    expect(await retry.complete()).toEqual(resubmission);
    await expect(f.download(resubmission.id)).rejects.toMatchObject({code:'LM004'});
    expect((await f.list()).submissionState).toMatchObject({canSubmit:true,kind:'resubmission'});
    expect((await (await stage(f)).complete()).attemptNumber).toBe(3);
  });

  it('uses Storage boundaries and keeps resubmissions independent of the expired first deadline',async()=>{
    const until=new Date(Date.now()+3500).toISOString();
    const f=await fixture(until);
    const before=await stage(f,new Date(Date.parse(until)-1).toISOString());
    const exact=await stage(f,until);
    const after=await stage(f,new Date(Date.parse(until)+1).toISOString());
    await delay(Math.max(0,Date.parse(until)-Date.now())+25);
    for (const late of [exact,after]) {
      expect(await late.complete()).toMatchObject({rejected:true,reason:'deadline',intentId:late.intent.id});
      await pastLease(late.intent.id);
      expect((await db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[late.intent.id])).rows)
        .toEqual([{object_key:late.intent.objectKey}]);
    }
    const initial=await before.complete();
    expect(Date.parse(initial.submittedAt)).toBe(Date.parse(until)-1);
    expect(Date.parse(initial.readyAt)).toBeGreaterThanOrEqual(Date.parse(until));
    expect(initial.canEdit).toBe(false);
    await f.download(initial.id);
    await db.query('INSERT INTO tnm_private.class_financial_settlements VALUES($1)',[f.request]);
    const initialGradeOperation=randomUUID();
    const grade=await f.grade(initial.id,0,0,initialGradeOperation);
    expect(await f.grade(initial.id,10,1)).toMatchObject({score:10,revision:2});
    expect(await f.grade(initial.id,0,0,initialGradeOperation)).toEqual(grade);
    const resubmit=await stage(f);
    const second=await resubmit.complete();
    expect(second).toMatchObject({attemptKind:'resubmission',contentRevision:1,canEdit:true});
    await pastLease(resubmit.intent.id);
    expect((await db.query('SELECT * FROM tnm_private.homework_storage_cleanup_claim($1)',[resubmit.intent.id])).rows).toEqual([]);
    const newFile=operation('Updated resubmission.pdf');
    const replace=await f.invoke('replace-intent',{...newFile,submissionId:second.id,expectedRevision:1});
    const secondVersion=await f.invoke('complete',{operationId:newFile.operationId,...await savedObject(replace.objectKey)});
    expect(secondVersion).toMatchObject({id:second.id,attemptKind:'resubmission',attemptNumber:2,contentRevision:2});
    const version=await db.query('SELECT content_revision FROM tnm_private.homework_submission_grades WHERE submission_id=$1 ORDER BY revision',[initial.id]);
    expect(version.rows).toEqual([{content_revision:1},{content_revision:1}]);
  });

  it('keeps an ambiguous prior write pending across cutoff until Storage proves timely or late',async()=>{
    const cutoff = new Date(Date.now() + 3500).toISOString();
    const f = await fixture(cutoff);
    const timelyInput = operation('Timely receipt.pdf');
    const lateInput = operation('Late receipt.pdf');
    const timely = await f.invoke('intent',timelyInput);
    const late = await f.invoke('intent',lateInput);
    expect(timely.allowUpload).toBe(true);
    expect(late.allowUpload).toBe(true);

    const pendingTimely = {id:timely.id,objectKey:timely.objectKey,readyAt:null,storageObjectId:null,storageVersion:null,allowUpload:false};
    const pendingLate = {id:late.id,objectKey:late.objectKey,readyAt:null,storageObjectId:null,storageVersion:null,allowUpload:false};
    expect(await f.invoke('intent',{...timelyInput,uploadOutcomeUnknown:true})).toMatchObject(pendingTimely);
    expect(await f.invoke('intent',lateInput)).toMatchObject(pendingLate);

    await delay(Math.max(0,Date.parse(cutoff)-Date.now())+25);
    expect(await f.invoke('intent',timelyInput)).toMatchObject(pendingTimely);
    await pastLease(late.id);
    expect(await f.invoke('intent',lateInput)).toMatchObject(pendingLate);
    await expect(f.invoke('intent',operation())).rejects.toMatchObject({code:'LM010'});
    expect((await db.query('SELECT * FROM tnm_private.homework_storage_cleanup_claim($1)',[late.id])).rows).toEqual([]);

    const lateProof = await savedObject(late.objectKey,cutoff);
    const rejection = {rejected:true,reason:'deadline',intentId:late.id};
    expect(await f.invoke('intent',lateInput)).toEqual(rejection);
    expect(await f.invoke('complete',{operationId:lateInput.operationId,...lateProof})).toEqual(rejection);

    const timelyAt = new Date(Date.parse(cutoff)-1).toISOString();
    const timelyProof = await savedObject(timely.objectKey,timelyAt);
    expect(await f.invoke('intent',timelyInput)).toMatchObject({id:timely.id,...timelyProof,allowUpload:false});
    const accepted = await f.invoke('complete',{operationId:timelyInput.operationId,...timelyProof});
    expect(Date.parse(accepted.submittedAt)).toBe(Date.parse(timelyAt));
    expect(Date.parse(accepted.readyAt)).toBeGreaterThanOrEqual(Date.parse(cutoff));
    expect(await f.invoke('complete',{operationId:timelyInput.operationId,...timelyProof})).toEqual(accepted);
    expect((await f.list()).items.map(s=>s.id)).toEqual([accepted.id]);
  });

  it('reopens initial submission after deleting before its original deadline, without reviving old contenders',async()=>{
    const f=await fixture(new Date(Date.now()+60_000).toISOString());
    const first=await stage(f), contender=await stage(f);
    const original=await first.complete();
    const deletion={submissionId:original.id,expectedRevision:1,operationId:randomUUID()};
    expect(await f.invoke('delete',deletion)).toMatchObject({id:original.id});
    expect(await first.complete()).toEqual(original);
    expect(await contender.complete()).toMatchObject({rejected:true,reason:'conflict',intentId:contender.intent.id});
    expect((await f.list()).submissionState).toMatchObject({canSubmit:true,kind:'initial'});
    const active=await (await stage(f)).complete();
    expect(active).toMatchObject({attemptKind:'initial',attemptNumber:2,grade:null});
    expect((await f.list()).items.map(s=>s.id)).toEqual([active.id]);
  });

  it('retains the active first file when the replacement is late and lets cleanup claim only its new key',async()=>{
    const until=new Date(Date.now()+60_000).toISOString();
    const f=await fixture(until);
    const first=await stage(f);
    const original=await first.complete();
    const replacement=operation('Timed out.pdf');
    const intent=await f.invoke('replace-intent',{...replacement,submissionId:original.id,expectedRevision:1});
    const proof=await savedObject(intent.objectKey,until);
    expect(await f.invoke('complete',{operationId:replacement.operationId,...proof}))
      .toMatchObject({rejected:true,reason:'deadline',intentId:intent.id});
    expect(await f.download(original.id,f.learner)).toMatchObject({objectKey:first.intent.objectKey,contentRevision:1});
    await pastLease(intent.id);
    expect((await db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[intent.id])).rows)
      .toEqual([{object_key:intent.objectKey}]);
    expect((await db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[first.intent.id])).rows).toEqual([]);
  });

  it('cleans an independently rejected resubmission without revoking the existing graded submission',async()=>{
    const f=await fixture();
    const first=await stage(f);
    const original=await first.complete();
    await f.download(original.id);
    await f.grade(original.id,0);
    const second=await stage(f);
    const response=await f.invoke('discard',{operationId:second.input.operationId,...second.proof});
    expect(response).toMatchObject({rejected:true,reason:'verification',intentId:second.intent.id});
    expect(await second.complete()).toEqual(response);
    await pastLease(second.intent.id);
    expect((await db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[second.intent.id])).rows)
      .toEqual([{object_key:second.intent.objectKey}]);
    expect((await db.query('SELECT object_key FROM tnm_private.homework_storage_cleanup_claim($1)',[first.intent.id])).rows).toEqual([]);
    expect((await f.list()).items).toMatchObject([{id:original.id,grade:{score:0}}]);
  });

  it('signals overdue cleanup work until Storage absence is acknowledged', async () => {
    const id = randomUUID();
    const key = `cleanup-signal/${id}`;
    const health = async () => (await db.query<{ overdue: boolean }>(
      'SELECT tnm_private.homework_storage_cleanup_overdue() AS overdue')).rows[0].overdue;
    await db.query(`INSERT INTO tnm_private.homework_storage_cleanup(id,storage_key,storage_object_id)
      VALUES ($1,$2,$3)`, [id, key, randomUUID()]);
    expect(await health()).toBe(false);
    await db.query("UPDATE tnm_private.homework_storage_cleanup SET queued_at=clock_timestamp()-interval '7 minutes' WHERE id=$1", [id]);
    expect(await health()).toBe(true);
    expect((await db.query('SELECT tnm_private.homework_storage_cleanup_ack($1,$2) AS acknowledged',[id,key])).rows)
      .toEqual([{ acknowledged: true }]);
    expect(await health()).toBe(false);
  });

  it('fences ready assignments and only returns active business-participant homework metadata',async()=>{
    const f=await fixture();
    await expect(db.query('UPDATE tnm_private.lesson_material_uploads SET submission_deadline_at=now() WHERE id=$1',[f.assignment]))
      .rejects.toMatchObject({code:'LM009'});
    await expect(db.query('DELETE FROM public.lesson_materials WHERE id=$1',[f.assignment])).rejects.toMatchObject({code:'LM009'});
    const unrelated=await actor('tutor');
    await expect(f.list(unrelated)).rejects.toMatchObject({code:'LM004'});
    const item=await (await stage(f)).complete();
    await db.query("UPDATE tnm_private.test_sessions SET scope='limited' WHERE id=$1",[f.tutor.session]);
    await expect(f.download(item.id)).rejects.toMatchObject({code:'LM002'});
    expect((await f.list()).items[0].tutorDownloadRequestedAt).toBeNull();
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1",[f.lesson]);
    expect((await f.list()).items[0]).toMatchObject({id:item.id,canEdit:false,canDelete:false});
    expect((await f.list()).submissionState.canSubmit).toBe(false);
    const grants=await db.query(`SELECT
      has_function_privilege('authenticated','tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)','EXECUTE') AS client_rpc,
      has_table_privilege('tnm_backend','tnm_private.homework_storage_cleanup','SELECT') AS open_queue`);
    expect(grants.rows).toEqual([{client_rpc:false,open_queue:false}]);
  });
});
