import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { LessonsService } from './lessons.service.js';
import { LessonsQueryDto } from './lessons-query.dto.js';

const id = (n: number) => `60000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const learner=id(1), tutor=id(2), profile=id(3), request=id(4), anotherLearner=id(5), discipline=id(6), admin=id(7);
const active = '2026-11-04T02:00:00.000Z';
const confirmed = '2026-11-03T03:00:00.000Z';
const actor = (userId: string, role: 'learner'|'tutor') => ({userId,role}) as AuthPrincipal;
const options = (patch: Partial<LessonsQueryDto> = {}) => Object.assign(new LessonsQueryDto(),patch);

describe('participant Lesson status projection', () => {
  let db: PGlite;
  let service: LessonsService;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text,display_name text);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,tutor_id uuid,learner_id uuid,status text,
        starts_at timestamptz,created_at timestamptz,completed_at timestamptz,fee_per_session_minor bigint,
        discipline_id uuid,subject_id uuid,learning_title_snapshot text,format text DEFAULT 'online',meeting_url text DEFAULT 'https://local.invalid/lesson');
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.lesson_reviews(lesson_id uuid,reviewer_id uuid,reviewee_id uuid,direction text,moderation_status text,rating smallint);
      CREATE TABLE public.disciplines(id uuid PRIMARY KEY,name text);
      CREATE TABLE public.subjects(id uuid PRIMARY KEY,name text);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,tutor_id uuid,status text);
      CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY,outcome text,recorded_at timestamptz);
      CREATE TABLE tnm_private.class_appeal_cases(id uuid PRIMARY KEY,request_id uuid,issue_kind text,lesson_id uuid,subject_id uuid,
        responsible_account_id uuid,finalized_at timestamptz,reopened_at timestamptz);
      CREATE TABLE tnm_private.class_appeal_decisions(case_id uuid,phase text,outcome text);
      CREATE TABLE tnm_private.class_terminations(request_id uuid PRIMARY KEY,legal_decision_id uuid);
      CREATE FUNCTION tnm_private.lesson_attendance_group(uuid,uuid)
        RETURNS TABLE(lesson_ids uuid[],revision text,starts_at timestamptz,ends_at timestamptz) LANGUAGE sql AS
        $$ SELECT ARRAY[$2],'fixture-revision',NULL::timestamptz,NULL::timestamptz $$;
      CREATE FUNCTION tnm_private.tutor_class_closeout_facts(uuid,uuid)
        RETURNS TABLE(request_id uuid,expected_count integer,reserved_hundredths text,platform_fee_bps integer,
          chargeable_termination_role text,lessons jsonb) LANGUAGE sql AS
        $$ SELECT NULL::uuid,NULL::integer,NULL::text,NULL::integer,NULL::text,NULL::jsonb WHERE false $$;
    `);
    const source = readFileSync(new URL('../../../../supabase/migrations/20261128107000_project_lesson_terminal_outcomes.sql',import.meta.url),'utf8');
    await db.exec(source);
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261128107200_hide_online_link_after_legal_termination.sql',import.meta.url),'utf8'));
    await db.query(`INSERT INTO public.users VALUES ($1,'learner','active','Learner'),($2,'tutor','active','Tutor'),
      ($3,'learner','active','Unrelated learner'),($4,'admin','active','Admin')`,[learner,tutor,anotherLearner,admin]);
    await db.query("INSERT INTO public.disciplines VALUES ($1,'Mathematics')",[discipline]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)',[profile,tutor]);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,'accepted')",[request,profile]);
    for (const [n,status,day,account,completion] of [
      [11,'scheduled',3,learner,null], [12,'scheduled',2,learner,null], [13,'cancelled',1,learner,null],
      [14,'in_progress',4,learner,null], [15,'completed',5,learner,confirmed], [16,'scheduled',6,anotherLearner,null],
    ] as const) {
      await db.query(`INSERT INTO public.lessons(id,request_id,tutor_id,learner_id,status,starts_at,created_at,completed_at,
        fee_per_session_minor,discipline_id,learning_title_snapshot) VALUES($1,$2,$3,$4,$5,$6,now(),$7,100,$8,'Algebra')`,
      [id(n),request,profile,account,status,active.replace(/-04T/,`-0${day}T`),completion,discipline]);
    }
    await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'completed',$4),($2,'not_completed',$4),($3,'completed',$4)",
      [id(11),id(12),id(13),confirmed]);
    await db.query(`INSERT INTO public.lesson_reviews VALUES
      ($1,$4,$5,'learner_to_tutor','approved',9),($2,$4,$5,'learner_to_tutor','approved',1),
      ($3,$4,$5,'learner_to_tutor','pending',10)`,[id(11),id(13),id(15),learner,tutor]);
    await db.query("INSERT INTO tnm_private.class_appeal_cases VALUES ($1,$2,'teaching_outcome',$3,$3,NULL,NULL,NULL)",[id(30),request,id(12)]);
    await db.query("INSERT INTO tnm_private.class_appeal_decisions VALUES ($1,'initial','completed')",[id(30)]);

    const raw = async (parts: TemplateStringsArray, ...args: unknown[]) => {
      const sql = parts.map((part,index) => index===parts.length-1 ? part : `${part}$${index+1}`).join('');
      return (await db.query(sql,args)).rows;
    };
    // Hydration is mocked with intentionally unsorted public data. The same
    // production SQL still owns status, participant scope, search and paging.
    const tx = { $queryRaw:raw,$executeRaw:raw,lessons:{
      findMany:async ({where}: {where:{id:{in:string[]}}}) => (await db.query(
        'SELECT * FROM public.lessons WHERE id=ANY($1::uuid[]) ORDER BY id DESC',[where.id.in])).rows,
      findFirst:async ({where}: {where:{id:string}}) => (await db.query('SELECT * FROM public.lessons WHERE id=$1',[where.id])).rows[0],
    } };
    service = new LessonsService({$transaction:async (work:(database:typeof tx)=>Promise<unknown>) => {
      await db.exec('BEGIN');
      try { return await work(tx); } finally { await db.exec('ROLLBACK'); }
    }} as never);
  },60000);
  afterAll(async () => { await db?.close(); });

  it('uses projected status for filtering before stable pagination, and retains legacy terminal rows', async () => {
    const viewer=actor(learner,'learner');
    const first=await service.list(viewer,options({status:'completed',statuses:['completed','cancelled'],q:'mathem',limit:1,order:'asc'}));
    expect(first.meta.hasMore).toBe(true);
    expect(first.data).toMatchObject([{id:id(11),status:'completed',completed_at:new Date(confirmed),meeting_url:null,
      teachingOutcome:{outcome:'completed',recordedAt:new Date(confirmed)}}]);
    const second=await service.list(viewer,options({status:'completed',page:2,limit:1,order:'asc'}));
    expect(second.meta.hasMore).toBe(false);
    expect(second.data).toMatchObject([{id:id(15),status:'completed',completed_at:new Date(confirmed),teachingOutcome:null}]);
    const canceled=await service.list(viewer,options({statuses:['cancelled'],relationshipId:request,order:'asc'}));
    expect(canceled.data).toMatchObject([{id:id(13),status:'cancelled'},{id:id(12),status:'cancelled',meeting_url:null,
      teachingOutcome:{outcome:'not_completed',recordedAt:new Date(confirmed)}}]);
    expect(await service.list(viewer,options({status:'scheduled'}))).toMatchObject({data:[]});
  });

  it('guards detail and meetings; only a finalized verdict changes the original outcome',async () => {
    const viewer=actor(learner,'learner');
    expect(await service.detail(viewer,id(14))).toMatchObject({status:'in_progress',meeting_url:'https://local.invalid/lesson'});
    await expect(service.detail(viewer,id(16))).rejects.toMatchObject({status:404});
    expect(await service.detail(viewer,id(12))).toMatchObject({status:'cancelled',teachingOutcome:{outcome:'not_completed'}});
    await db.query('UPDATE tnm_private.class_appeal_cases SET finalized_at=$2 WHERE id=$1',[id(30),confirmed]);
    try {
      expect(await service.detail(viewer,id(12))).toMatchObject({status:'completed',teachingOutcome:{outcome:'completed'}});
      expect((await db.query('SELECT status FROM public.lessons WHERE id=$1',[id(12)])).rows).toEqual([{status:'scheduled'}]);
    } finally { await db.query('UPDATE tnm_private.class_appeal_cases SET finalized_at=NULL WHERE id=$1',[id(30)]); }
  });

  it('counts terminal outcomes consistently and keeps the new reader private to the backend',async () => {
    const tutorList=await service.list(actor(tutor,'tutor'),options({summary:'income'}));
    expect(tutorList.summary?.stats).toMatchObject({activeLessons:2,completedLessons:2,eligibleLessons:5,completionRate:40,ratingAverage:9});
    expect(tutorList.summary?.expectedTeachingIncomeHundredths).toBeNull();
    const grants=await db.query(`SELECT role,has_function_privilege(role,'tnm_private.lesson_participant_status(uuid,uuid)','execute') allowed
      FROM unnest(ARRAY['anon','authenticated','service_role','tnm_backend']) roles(role)`);
    expect(grants.rows).toEqual([{role:'anon',allowed:false},{role:'authenticated',allowed:false},
      {role:'service_role',allowed:false},{role:'tnm_backend',allowed:true}]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[admin]);
    expect((await db.query('SELECT id FROM tnm_private.lesson_participant_status($1,$2)',[admin,id(11)])).rows).toEqual([]);
  });

  it('stops exposing the meeting link immediately while the legally interrupted lesson awaits audit', async () => {
    await db.query('INSERT INTO tnm_private.class_terminations VALUES($1,$2)',[request,id(42)]);
    const viewer=actor(learner,'learner');
    expect(await service.detail(viewer,id(14))).toMatchObject({status:'in_progress',meeting_url:null});
    expect((await service.list(viewer,options({status:'in_progress'}))).data).toMatchObject([{id:id(14),meeting_url:null}]);
    expect((await db.query('SELECT meeting_url FROM public.lessons WHERE id=$1',[id(14)])).rows)
      .toEqual([{meeting_url:'https://local.invalid/lesson'}]);
  });
});
