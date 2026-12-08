import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const schema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,learner_id uuid,tutor_id uuid);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,status text,starts_at timestamptz,ends_at timestamptz);
CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY,absence_notice_id uuid,class_termination_id uuid,cancelled_at timestamptz,
  cancelled_by_role text,cancellation_code text,reason text);
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
CREATE TABLE public.account_warnings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,reason text,
  issued_at timestamptz,revoked_at timestamptz,revoke_reason text);
CREATE TABLE public.account_restrictions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,
  restriction_type text,reason text,starts_at timestamptz,lifted_at timestamptz);
CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY,outcome text);
CREATE TABLE tnm_private.lesson_absence_notices(id uuid PRIMARY KEY,lesson_id uuid,actor_role text,actor_account_id uuid,
  is_timely boolean,agreed boolean,withdrawn_at timestamptz,cancellation_requested boolean,reported_at timestamptz,responded_at timestamptz);
CREATE TABLE tnm_private.lesson_no_show_decisions(id uuid PRIMARY KEY,lesson_id uuid);
CREATE TABLE tnm_private.lesson_completion_windows(lesson_id uuid PRIMARY KEY);
CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid,escrow_id uuid,lesson_id uuid);
CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,status text,final_transaction_id uuid);
CREATE TABLE tnm_private.class_financial_closeouts(request_id uuid PRIMARY KEY,closed_at timestamptz);
CREATE TABLE tnm_private.lesson_disputes(lesson_id uuid,status text);
CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY,lesson_id uuid,owner_user_id uuid,status text,sha256 text,
  purpose text DEFAULT 'completion',object_path text DEFAULT 'fixture.png',watermark_object_path text);
CREATE TABLE tnm_private.lesson_attendance_events(id uuid PRIMARY KEY,lesson_id uuid,tutor_user_id uuid,event_type text,evidence_id uuid,
  recorded_at timestamptz,latitude numeric,longitude numeric,accuracy_m numeric,distance_m numeric,verification_result text,
  anomaly_flags jsonb DEFAULT '[]',created_at timestamptz DEFAULT now());
CREATE TABLE tnm_private.lesson_attendance_decisions(event_id uuid,revision integer,decision text);
CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY,account_id uuid,role text,expires_at timestamptz);
CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz)
LANGUAGE sql AS $$ SELECT account_id,role,expires_at FROM tnm_private.test_sessions WHERE id=$1 $$;
CREATE FUNCTION tnm_private.request_tuition_lock(uuid,boolean) RETURNS public.tutoring_requests
LANGUAGE sql AS $$ SELECT * FROM public.tutoring_requests WHERE id=$1 FOR UPDATE $$;
CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION tnm_private.lesson_workflow_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    WHERE l.id=$2 AND ($1 IN (l.learner_id,t.user_id) OR tnm_private.admin_actor_ready())) $$;
`;

describe('class absence evidence and liability', () => {
  let db: PGlite;
  const admin=randomUUID(), adminSession=randomUUID();
  const learner=randomUUID(), learnerSession=randomUUID(), tutor=randomUUID(), tutorSession=randomUUID(), profile=randomUUID();
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE SCHEMA tnm_private; CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql AS
      $$ SELECT current_setting('tnm.actor_user_id',true)='${admin}' $$;
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;`);
    await db.exec(schema);
    for (const file of ['20261127152003_canonical_lesson_appeal_holds', '20261127191207_canonical_appeal_admin_lifecycle',
      '20261127191603_class_absence_liability_source', '20261128003116_canonical_absence_appeals',
      '20261128004421_absence_discipline_counts_and_warnings',
      '20261128025459_class_absence_admission_restriction']) await db.exec(migration(file));
    await db.query(`INSERT INTO public.users VALUES ($1,'admin','active'),($2,'learner','active'),($3,'tutor','active')`,[admin,learner,tutor]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)',[profile,tutor]);
    await db.query(`INSERT INTO tnm_private.test_sessions VALUES
      ($1,$2,'admin',clock_timestamp()+interval '10 minutes'),($3,$4,'learner',clock_timestamp()+interval '10 minutes'),
      ($5,$6,'tutor',clock_timestamp()+interval '10 minutes')`, [adminSession,admin,learnerSession,learner,tutorSession,tutor]);
  }, 60000);
  afterAll(async()=>{await db?.close();});
  async function fixture(status='completed', existingRequest?: string) {
    const request=existingRequest??randomUUID(), lesson=randomUUID(), evidence=randomUUID();
    if(!existingRequest) await db.query(`INSERT INTO public.tutoring_requests VALUES ($1,'accepted',$2,$3)`,[request,learner,profile]);
    await db.query(`INSERT INTO public.lessons VALUES
      ($1,$2,$3,$4,$5,clock_timestamp()-interval '3 days',clock_timestamp()-interval '2 days')`,
      [lesson,request,learner,profile,status]);
    await db.query('INSERT INTO tnm_private.lesson_completion_windows VALUES ($1)',[lesson]);
    if(status==='completed') await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'completed')",[lesson]);
    await db.query("INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,status,sha256) VALUES ($1,$2,$3,'ready',repeat('a',64))",[evidence,lesson,learner]);
    return {request,lesson,evidence};
  }
  async function notice(lesson:string, role:'learner'|'tutor', timely:boolean, agreed:boolean|null) {
    await db.query('INSERT INTO tnm_private.lesson_absence_notices VALUES ($1,$2,$3,$4,$5,$6,NULL)',
      [randomUUID(),lesson,role,role==='tutor'?tutor:learner,timely,agreed]);
  }
  async function decision(lesson:string,evidence:string,subjectRole:string,choice='verified_absence',revision=0,actor=admin) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[actor]);
    return db.query('SELECT tnm_private.adjudicate_class_absence($1,$2,$3,$4) AS data',[
      actor,actor===admin?adminSession:learnerSession,lesson,
      JSON.stringify({subjectRole,decision:choice,expectedRevision:revision,evidenceIds:[evidence],reason:'Evidence reviewed by the administrator'}),
    ]);
  }
  const facts = async (request:string) => (await db.query(
    'SELECT actor_role,state,weight_half_units FROM tnm_private.class_absence_liability_rows($1) ORDER BY actor_role',[request],
  )).rows;

  it('deduplicates an obligation appeal and routes an independent final Ledger finding without any new entry', async () => {
    await db.exec('BEGIN');
    try {
      const voluntary = migration('20261127162826_voluntary_class_termination');
      const audited = migration('20261128025415_audited_unilateral_class_termination');
      const material = migration('20261127194358_lesson_materials_ready_storage');
      const evaluation = migration('20261021163415_lesson_adjudication_and_class_evaluation');
      const independent = migration('20261128104000_canonical_material_and_ledger_appeals');
      await db.exec(`
        ALTER TABLE public.lessons ADD COLUMN confirmed_schedule_slot_id uuid;
        ALTER TABLE tnm_private.lesson_completion_windows ADD COLUMN request_id uuid, ADD COLUMN original_ordinal integer;
        CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,status text,cancelled_at timestamptz,cancellation_reason text);
        CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,transaction_type text,reference_type text,reference_id uuid,
          idempotency_key text,currency text,metadata jsonb);
        CREATE TABLE public.ledger_entries(transaction_id uuid,amount_exact numeric);
        CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,learner_id uuid,tutor_user_id uuid,initial_transaction_id uuid);
        CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
        CREATE TABLE tnm_private.class_settlement_worker_retries(request_id uuid PRIMARY KEY,failure_count integer,retry_at timestamptz,
          reconciliation_required boolean,last_sqlstate text,updated_at timestamptz);
        CREATE TABLE tnm_private.tutor_class_evaluations(materials_max_points integer CHECK(materials_max_points>0));
        CREATE TABLE tnm_private.lesson_material_uploads(id uuid PRIMARY KEY,lesson_id uuid,uploaded_by uuid,kind text,size_bytes integer,
          sha256 text,ready_at timestamptz,deadline_at timestamptz);
        CREATE TABLE public.lesson_materials(id uuid PRIMARY KEY,lesson_id uuid,uploaded_by uuid,kind text,size_bytes integer,sha256 text,created_at timestamptz);
        CREATE FUNCTION tnm_private.canonical_bound_funding_valid(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
        CREATE FUNCTION tnm_private.guard_class_financial_closeout_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable'; END $$;
        ${voluntary.slice(voluntary.indexOf('CREATE TABLE tnm_private.class_terminations'), voluntary.indexOf('ALTER TABLE public.lesson_cancellations ADD COLUMN'))}
        ${audited.slice(audited.indexOf('CREATE TABLE tnm_private.class_termination_financial_audits'), audited.indexOf('CREATE FUNCTION tnm_private.class_unilateral_termination_liable_role'))}
        CREATE FUNCTION tnm_private.class_settlement_post_clean(uuid) RETURNS boolean LANGUAGE sql AS $$
          SELECT NOT EXISTS(SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=$1 AND NOT coalesce(
            (c.issue_kind='teaching_outcome' AND c.finalized_at IS NOT NULL)
            OR tnm_private.class_termination_appeal_verdict(c) IS NOT NULL,false)) $$;
        ${material.slice(material.indexOf('CREATE OR REPLACE FUNCTION tnm_private.class_material_obligation_state'),material.indexOf('CREATE OR REPLACE FUNCTION tnm_private.class_material_obligations_ready'))}
        ${evaluation.slice(evaluation.indexOf('CREATE FUNCTION tnm_private.tutor_class_evaluate'),evaluation.lastIndexOf('COMMIT;'))}
      `);
      // This fixture substitutes the unrelated classes/ledger posting writer;
      // canonical intake, source facts, decisions, finalizer and scoring are SQL source.
      await db.exec(independent.slice(independent.indexOf('CREATE FUNCTION'),independent.lastIndexOf('COMMIT;')));
      const {request,lesson,evidence}=await fixture();
      const {lesson:second,evidence:otherEvidence}=await fixture('completed',request);
      const holdTransaction = randomUUID(), uploadId = randomUUID();
      await db.query(`UPDATE tnm_private.lesson_completion_windows SET request_id=$1,original_ordinal=CASE WHEN lesson_id=$2 THEN 1 ELSE 2 END
        WHERE lesson_id IN ($2,$3)`,[request,lesson,second]);
      await db.query("UPDATE public.lessons SET starts_at=starts_at+interval '12 hours',ends_at=ends_at+interval '12 hours' WHERE id=$1",[second]);
      await db.query(`INSERT INTO public.ledger_transactions VALUES ($1,'posted','escrow_hold','wallet_staging_sandbox',$2,
        'request-tuition-v1:hold:'||$2::uuid::text,'VND','{"namespace":"wallet-staging-v1","sandbox":true}')`,[holdTransaction,request]);
      await db.query('INSERT INTO public.ledger_entries VALUES ($1,-120000),($1,120000)',[holdTransaction]);
      await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',$2,$3,$4)",[request,learner,tutor,holdTransaction]);
      await db.query('INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now())',[request]);
      await db.query(`INSERT INTO tnm_private.lesson_material_uploads
        SELECT $1,id,$2,'lesson_material',4,repeat('f',64),starts_at-interval '1 minute',starts_at FROM public.lessons WHERE id=$3`,
      [uploadId,tutor,lesson]);
      await db.query('INSERT INTO public.lesson_materials SELECT id,lesson_id,uploaded_by,kind,size_bytes,sha256,ready_at FROM tnm_private.lesson_material_uploads');
      const grade=async()=>(await db.query('SELECT * FROM tnm_private.canonical_lesson_material_points($1)',[lesson])).rows;
      const actor=async(id:string)=>db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[id]);
      const list=async(l:string|null,r:string|null)=>(await db.query<{data:{id:string;obligationKind:string;expectedRevision:number}}>(
        'SELECT tnm_private.class_independent_appeal_issues($1,$2,$3) data',[learner,l,r])).rows.map(x=>x.data);
      const submit=async(who:string,session:string,source:string,subject:string,kind:string,evidenceIds:string[],expectedRevision=1)=>{
        await actor(who);
        const json={operationId:randomUUID(),expectedRevision,reason:'Please review this authoritative finding for the class.',evidenceIds};
        return (await db.query<{data:{canonicalCaseId:string;queuedAt:string;revision:number}}>(
          'SELECT tnm_private.submit_class_independent_appeal($1,$2,$3,$4,$5,$6) data',[who,session,source,subject,kind,json])).rows[0].data;
      };
      await actor(learner);
      expect(await grade()).toEqual([{points:5,max_points:10}]);
      const homework=(await list(lesson,null)).find(x=>x.obligationKind==='homework')!;
      const [financial]=await list(null,request);
      expect(financial.id).toBe(holdTransaction);
      await db.exec('SAVEPOINT invalid_appeal');
      await expect(submit(learner,learnerSession,second,homework.id,'learning_material',[evidence])).rejects.toMatchObject({code:'TF003'});
      await db.exec('ROLLBACK TO SAVEPOINT invalid_appeal');
      const materials=await submit(learner,learnerSession,lesson,homework.id,'learning_material',[evidence]);
      const repeatedByTutor=await submit(tutor,tutorSession,lesson,homework.id,'learning_material',[]);
      expect(repeatedByTutor).toMatchObject({canonicalCaseId:materials.canonicalCaseId,queuedAt:materials.queuedAt,revision:2});
      const ledger=await submit(learner,learnerSession,request,financial.id,'financial_calculation',[otherEvidence]);
      const onHold=async()=>(await db.query('SELECT tnm_private.lesson_settlement_has_appeal_hold($1,NULL) held',[request])).rows;
      expect(await onHold()).toEqual([{held:true}]);
      await actor(admin);
      expect((await db.query<{data:object}>('SELECT tnm_private.canonical_teaching_appeal_read($1,$2,NULL) data',
        [admin,materials.canonicalCaseId])).rows[0].data).toMatchObject({independentSubject:{kind:'homework',qualifiedOnTime:false}});
      const decide=async(id:string, revision:number,outcome:string,evidenceIds:string[])=>db.query(
        "SELECT tnm_private.canonical_teaching_appeal_mutate($1,$2,$3,'initial',$4)",
        [admin,adminSession,id,{operationId:randomUUID(),expectedRevision:revision,outcome,reason:'Reviewed the supporting evidence for this finding',evidenceIds}]);
      await decide(materials.canonicalCaseId,2,'material_qualified',[evidence]);
      await decide(ledger.canonicalCaseId,1,'ledger_reconcile',[otherEvidence]);
      expect(await grade()).toEqual([{points:5,max_points:10}]);
      expect((await db.query('SELECT * FROM tnm_private.class_settlement_worker_retries')).rows).toEqual([]);
      await db.query(`UPDATE tnm_private.class_appeal_cases SET resolved_at=now()-interval '25 hours',
        original_reconsideration_deadline_at=now()-interval '1 hour' WHERE request_id=$1`,[request]);
      expect((await db.query('SELECT tnm_private.finalize_due_teaching_appeals() count')).rows).toEqual([{count:1}]);
      expect((await db.query('SELECT tnm_private.finalize_due_teaching_appeals() count')).rows).toEqual([{count:1}]);
      expect((await db.query('SELECT tnm_private.finalize_due_teaching_appeals() count')).rows).toEqual([{count:0}]);
      expect(await grade()).toEqual([{points:10,max_points:10}]);
      expect(await onHold()).toEqual([{held:false}]);
      expect((await db.query('SELECT request_id,last_sqlstate,reconciliation_required FROM tnm_private.class_settlement_worker_retries')).rows)
        .toEqual([{request_id:request,last_sqlstate:'TF019',reconciliation_required:true}]);
      expect((await db.query('SELECT tnm_private.class_settlement_post_clean($1) paid',[request])).rows).toEqual([{paid:false}]);
      expect((await db.query('SELECT status,transaction_type FROM public.ledger_transactions')).rows).toEqual([{status:'posted',transaction_type:'escrow_hold'}]);
      expect((await db.query('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact')).rows)
        .toEqual([{amount:'-120000'},{amount:'120000'}]);
      expect((await db.query('SELECT count(*)::integer count FROM public.lesson_materials')).rows).toEqual([{count:1}]);
    } finally { await db.exec('ROLLBACK'); }
  });

  it('queues a class termination appeal with evidence from a different lesson in that class and holds the complete escrow', async () => {
    await db.exec('BEGIN');
    try {
      const { request, lesson: completed, evidence } = await fixture();
      const { lesson: cancelled } = await fixture('cancelled', request);
      const { evidence: unrelated } = await fixture();
      const term = randomUUID(), slot = randomUUID();
      const voluntary = migration('20261127162826_voluntary_class_termination');
      const audited = migration('20261128025415_audited_unilateral_class_termination');
      await db.exec(`
        ALTER TABLE public.lessons ADD COLUMN confirmed_schedule_slot_id uuid;
        CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,status text,cancelled_at timestamptz,cancellation_reason text);
        CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
        CREATE FUNCTION tnm_private.canonical_bound_funding_valid(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
        CREATE FUNCTION tnm_private.guard_class_financial_closeout_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable'; END $$;
        ${voluntary.slice(voluntary.indexOf('CREATE TABLE tnm_private.class_terminations'), voluntary.indexOf('ALTER TABLE public.lesson_cancellations ADD COLUMN'))}
        ${audited.slice(audited.indexOf('CREATE TABLE tnm_private.class_termination_financial_audits'), audited.indexOf('CREATE FUNCTION tnm_private.class_unilateral_termination_liable_role'))}
      `);
      await db.query("UPDATE public.lessons SET starts_at=now()-interval '1 day', confirmed_schedule_slot_id=$2 WHERE id=$1", [cancelled,slot]);
      await db.query(`INSERT INTO tnm_private.class_terminations (id,request_id,requested_by,requested_role,reason,
        requested_at,response_deadline,voluntary_cutoff,responded_at,agreed,effective_at)
        VALUES($1,$2,$3,'learner','Contract evidence',now()-interval '4 days',now()-interval '3 days',now()-interval '1 day',
          now()-interval '84 hours',false,now()-interval '3 days')`,[term,request,learner]);
      await db.query("INSERT INTO public.confirmed_schedule_slots VALUES($1,$2,'cancelled',now()-interval '3 days','class_terminated')",[slot,request]);
      await db.query(`INSERT INTO public.lesson_cancellations(lesson_id,class_termination_id,cancelled_at,cancelled_by_role,cancellation_code,reason)
        VALUES($1,$2,now()-interval '3 days','system','system_cancelled','class_terminated')`,[cancelled,term]);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES($1,$2,$3)',[request,randomUUID(),completed]);
      const actor = (id:string) => db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[id]);
      const held = async () => (await db.query<{ held:boolean }>(
        'SELECT tnm_private.lesson_settlement_has_appeal_hold($1,$2) held',[request,completed])).rows[0].held;
      await actor(admin);
      await db.query(`SELECT tnm_private.class_unilateral_termination_audit($1,$2,$3,false,'Reviewed the source of the termination',ARRAY[]::uuid[])`,
        [admin,adminSession,request]);
      await actor(learner);
      const issue = await db.query<{ data:object }>('SELECT tnm_private.class_termination_appeal_issue($1,$2) data',[learner,request]);
      expect(issue.rows[0].data).toMatchObject({ id:term, lessonId:cancelled, requestId:request, issueKind:'termination', revision:1 });
      expect(await held()).toBe(false);
      const payload = (e:string) => JSON.stringify({ operationId:randomUUID(), expectedRevision:1, reason:'Evidence regarding this class termination', evidenceIds:[e] });
      await db.exec('SAVEPOINT unrelated_evidence');
      await expect(db.query('SELECT tnm_private.submit_class_termination_appeal($1,$2,$3,$4)',[learner,learnerSession,term,payload(unrelated)]))
        .rejects.toMatchObject({ code:'TF001' });
      await db.exec('ROLLBACK TO SAVEPOINT unrelated_evidence');
      const [queued] = (await db.query<{ data:{ canonicalCaseId:string; queuedAt:string; reviewDeadlineAt:string } }>(
        'SELECT tnm_private.submit_class_termination_appeal($1,$2,$3,$4) data',[learner,learnerSession,term,payload(evidence)])).rows;
      const id = queued.data.canonicalCaseId;
      expect(Date.parse(queued.data.reviewDeadlineAt)-Date.parse(queued.data.queuedAt)).toBe(86_400_000);
      expect(await held()).toBe(true);
      await actor(tutor);
      expect((await db.query<{data:object}>('SELECT tnm_private.canonical_teaching_appeal_read($1,$2,NULL) data',[tutor,id])).rows[0].data)
        .toMatchObject({ id, requestId:request, issueKind:'termination', subjectId:term });
      expect((await db.query<{data:object}>('SELECT tnm_private.canonical_class_appeal_evidence($1,$2,$3) data',[tutor,id,evidence])).rows[0].data)
        .toMatchObject({ object_path:'fixture.png' });
      await actor(admin);
      expect((await db.query('SELECT id FROM tnm_private.canonical_teaching_appeal_queue($1) WHERE id=$2',[admin,id])).rows).toEqual([{ id }]);
      const initial = { operationId:randomUUID(), expectedRevision:1, reason:'Reviewed the source evidence for exemption',
        evidenceIds:[evidence], outcome:'termination_exempt' };
      await db.query("SELECT tnm_private.canonical_teaching_appeal_mutate($1,$2,$3,'initial',$4)",[admin,adminSession,id,initial]);
      expect(await held()).toBe(true);
      expect((await db.query('SELECT tnm_private.finalize_due_teaching_appeals() count')).rows).toEqual([{ count:0 }]);
    } finally {
      await db.exec('ROLLBACK');
    }
  });

  it('persists only the initiating participant’s ready evidence from that accepted class', async () => {
    await db.exec('BEGIN');
    try {
      const { request, lesson, evidence } = await fixture('scheduled');
      const { request: legacyRequest, lesson: legacyLesson, evidence: foreignEvidence } = await fixture('scheduled');
      const counterpartEvidence = randomUUID(), pendingEvidence = randomUUID();
      await db.query("UPDATE public.lessons SET starts_at=now()+interval '2 days' WHERE id=ANY($1::uuid[])",[[lesson,legacyLesson]]);
      await db.query(`INSERT INTO tnm_private.lesson_evidence (id,lesson_id,owner_user_id,status,sha256)
        VALUES ($1,$3,$4,'ready',repeat('c',64)),($2,$3,$5,'pending',repeat('d',64))`,
      [counterpartEvidence,pendingEvidence,lesson,tutor,learner]);
      const voluntary = migration('20261127162826_voluntary_class_termination');
      const evidenceMigration = migration('20261128031900_class_termination_request_evidence');
      await db.exec(voluntary.slice(voluntary.indexOf('CREATE TABLE tnm_private.class_terminations'), voluntary.indexOf('ALTER TABLE public.lesson_cancellations ADD COLUMN')));
      await db.exec(voluntary.slice(voluntary.indexOf('CREATE FUNCTION tnm_private.class_termination_command'),voluntary.lastIndexOf('COMMIT;')));
      await db.exec(evidenceMigration.slice(evidenceMigration.indexOf('ALTER TABLE'),evidenceMigration.lastIndexOf('COMMIT;')));
      const command = (classId:string, action:string, payload:object) => db.query<{ data: { termination:object } }>(
        'SELECT tnm_private.class_termination_command($1,$2,$3,$4,$5) data',[learner,classId,learnerSession,action,payload]);
      await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[learner]);
      for (const evidenceRefs of [[foreignEvidence],[counterpartEvidence],[pendingEvidence],[evidence,evidence],null]) {
        await db.exec('SAVEPOINT invalid_termination_evidence');
        await expect(command(request,'request',{reason:'Request supported by evidence',evidenceRefs})).rejects.toMatchObject({code:'CT001'});
        await db.exec('ROLLBACK TO SAVEPOINT invalid_termination_evidence');
      }
      expect((await command(request,'request',{reason:'Request supported by evidence',evidenceRefs:[evidence]})).rows[0].data.termination)
        .toMatchObject({evidenceRefs:[evidence], status:'awaiting_response', revision:1});
      expect((await command(request,'read',{})).rows[0].data.termination).toMatchObject({evidenceRefs:[evidence]});
      expect((await command(legacyRequest,'request',{reason:'Request without evidence'})).rows[0].data.termination)
        .toMatchObject({evidenceRefs:[], status:'awaiting_response', revision:1});
    } finally {
      await db.exec('ROLLBACK');
    }
  });

  it('records independent verified facts and derives weights from notice timing and consent',async()=>{
    const {request,lesson,evidence}=await fixture('scheduled');
    await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'not_completed')",[lesson]);
    await notice(lesson,'learner',false,false);
    await notice(lesson,'tutor',true,null);
    expect(await facts(request)).toEqual([
      {actor_role:'learner',state:'pending',weight_half_units:null},{actor_role:'tutor',state:'pending',weight_half_units:null},
    ]);
    await decision(lesson,evidence,'tutor');
    await decision(lesson,evidence,'learner');
    expect(await facts(request)).toEqual([
      {actor_role:'learner',state:'verified',weight_half_units:2},{actor_role:'tutor',state:'verified',weight_half_units:1},
    ]);
    await decision(lesson,evidence,'tutor','force_majeure',1);
    expect(await facts(request)).toContainEqual({actor_role:'tutor',state:'clear',weight_half_units:0});
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.class_appeal_cases')).rows).toEqual([{n:0}]);
  });

  it('preserves explicit consent exemption and protects revision and ready evidence',async()=>{
    const {request,lesson,evidence}=await fixture();
    await notice(lesson,'learner',false,true);
    await expect(decision(lesson,randomUUID(),'learner')).rejects.toMatchObject({code:'TF001'});
    await decision(lesson,evidence,'learner');
    expect(await facts(request)).toContainEqual({actor_role:'learner',state:'clear',weight_half_units:0});
    await expect(decision(lesson,evidence,'learner')).rejects.toMatchObject({code:'TF004'});
  });

  it('rejects non-admin, final allocations and attempts to revise an appealed absence',async()=>{
    const {request,lesson,evidence}=await fixture();
    await expect(decision(lesson,evidence,'learner','not_verified',0,learner)).rejects.toMatchObject({code:'TF002'});
    await db.query(`INSERT INTO tnm_private.class_appeal_cases (request_id,lesson_id,issue_kind,subject_id,responsible_account_id,
      responsible_role,affects_class_totals,queued_at,review_deadline_at)
      VALUES ($1,$2,'absence',$2,$3,'learner',true,now(),now()+interval '24 hours')`,[request,lesson,learner]);
    await expect(decision(lesson,evidence,'learner')).rejects.toMatchObject({code:'TF004'});
    await db.query(`INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,clock_timestamp()-interval '25 hours')`,[request]);
    await expect(decision(lesson,evidence,'tutor')).rejects.toMatchObject({code:'TF004'});
    const second=await fixture();
    const escrow=randomUUID();
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3)',[second.request,escrow,second.lesson]);
    await db.query("INSERT INTO tnm_private.wallet_sandbox_operations VALUES ($1,'refunded',$2)",[escrow,randomUUID()]);
    await expect(decision(second.lesson,second.evidence,'tutor')).rejects.toMatchObject({code:'TF004'});
  });

  it('treats termination as a separate issue and keeps unverified noncompletion pending',async()=>{
    const {request,lesson}=await fixture('cancelled');
    expect(await facts(request)).toEqual([
      {actor_role:'learner',state:'pending',weight_half_units:null},{actor_role:'tutor',state:'pending',weight_half_units:null},
    ]);
    await db.query('INSERT INTO public.lesson_cancellations VALUES ($1,NULL,$2,clock_timestamp())',[lesson,randomUUID()]);
    expect(await facts(request)).toEqual([
      {actor_role:'learner',state:'clear',weight_half_units:0},{actor_role:'tutor',state:'clear',weight_half_units:0},
    ]);
  });

  it('preserves the absence finding for an interrupted lesson while clearing the uninvolved party',async()=>{
    const {request,lesson,evidence}=await fixture('cancelled');
    const absenceNotice=randomUUID();
    await db.query(`INSERT INTO tnm_private.lesson_absence_notices(id,lesson_id,actor_role,actor_account_id,is_timely,cancellation_requested,reported_at)
      SELECT $1,l.id,'learner',$2,false,true,l.starts_at+interval '10 minutes' FROM public.lessons l WHERE l.id=$3`,[absenceNotice,learner,lesson]);
    await db.query(`INSERT INTO public.lesson_cancellations(lesson_id,absence_notice_id,cancelled_at,cancelled_by_role,cancellation_code,reason)
      SELECT l.id,$1,l.starts_at+interval '10 minutes','system','system_cancelled','absence_reported_late' FROM public.lessons l WHERE l.id=$2`,[absenceNotice,lesson]);
    expect(await facts(request)).toEqual([
      {actor_role:'learner',state:'pending',weight_half_units:null},{actor_role:'tutor',state:'clear',weight_half_units:0},
    ]);
    await decision(lesson,evidence,'learner');
    expect(await facts(request)).toContainEqual({actor_role:'learner',state:'verified',weight_half_units:2});
    expect((await db.query('SELECT 1 FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1',[lesson])).rows).toHaveLength(0);
  });

  it('never requires no-show verification for ordinary noncompletion without a filed report',async()=>{
    const {request,lesson,evidence}=await fixture('scheduled');
    await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'not_completed')",[lesson]);
    expect(await facts(request)).toEqual([
      {actor_role:'learner',state:'clear',weight_half_units:0},{actor_role:'tutor',state:'clear',weight_half_units:0},
    ]);
    await db.query("UPDATE tnm_private.lesson_evidence SET purpose='no_show' WHERE id=$1",[evidence]);
    expect(await facts(request)).toContainEqual({actor_role:'tutor',state:'pending',weight_half_units:null});
  });

  it('flags contradictory completed teaching without charging it and clears the conflict when corrected',async()=>{
    await db.exec('BEGIN');
    try {
      const conflict=migration('20261128102100_route_class_absence_conflicts_to_reconciliation');
      const start=conflict.indexOf('CREATE FUNCTION pg_temp.patch_class_reconciliation');
      await db.exec(conflict.slice(start,conflict.indexOf('CREATE FUNCTION tnm_private.record_class_absence_reconciliation')));
      const {request,lesson,evidence}=await fixture();
      await notice(lesson,'learner',false,false);
      await decision(lesson,evidence,'learner');
      expect(await facts(request)).toContainEqual({actor_role:'learner',state:'conflict',weight_half_units:null});
      expect((await db.query('SELECT tnm_private.class_verified_absence_conflicts($1) AS ids',[request])).rows).toEqual([{ids:[lesson]}]);
      await decision(lesson,evidence,'learner','force_majeure',1);
      expect(await facts(request)).toContainEqual({actor_role:'learner',state:'clear',weight_half_units:0});
      expect((await db.query('SELECT tnm_private.class_verified_absence_conflicts($1) AS ids',[request])).rows).toEqual([{ids:[]}]);
    } finally { await db.exec('ROLLBACK'); }
  });

  it('keeps the original absence facts until a conflicting teaching correction is final',async()=>{
    const {request,lesson,evidence}=await fixture('scheduled');
    const caseId=randomUUID();
    await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'not_completed')",[lesson]);
    await notice(lesson,'learner',false,false);
    await decision(lesson,evidence,'learner');
    await db.query(`INSERT INTO tnm_private.class_appeal_cases(id,request_id,lesson_id,issue_kind,subject_id,affects_class_totals,
      queued_at,review_deadline_at) VALUES ($1,$2,$3,'teaching_outcome',$3,true,now(),now()+interval '24 hours')`,[caseId,request,lesson]);
    await db.query('SELECT tnm_private.canonical_teaching_appeal_mutate($1,$2,$3,\'initial\',$4)',
      [admin,adminSession,caseId,{operationId:randomUUID(),expectedRevision:1,outcome:'completed',
        reason:'The original teaching outcome was reviewed',evidenceIds:[evidence]}]);
    expect(await facts(request)).toContainEqual({actor_role:'learner',state:'verified',weight_half_units:2});
    await db.query(`UPDATE tnm_private.class_appeal_cases SET resolved_at=now()-interval '25 hours',
      original_reconsideration_deadline_at=now()-interval '1 hour' WHERE id=$1`,[caseId]);
    expect((await db.query('SELECT tnm_private.finalize_due_teaching_appeals() AS n')).rows).toEqual([{n:1}]);
    expect(await facts(request)).toContainEqual({actor_role:'learner',state:'pending',weight_half_units:null});
  });

  it('queues both parties on one absence case and applies the exemption only after finality',async()=>{
    const {request,lesson,evidence}=await fixture('scheduled');
    const tutorEvidence=randomUUID(), escrow=randomUUID();
    await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'not_completed')",[lesson]);
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3)',[request,escrow,lesson]);
    await db.query("INSERT INTO tnm_private.wallet_sandbox_operations VALUES ($1,'held',NULL)",[escrow]);
    await db.query("INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,status,sha256) VALUES ($1,$2,$3,'ready',repeat('b',64))",[tutorEvidence,lesson,tutor]);
    await notice(lesson,'tutor',false,false);
    await decision(lesson,evidence,'tutor');
    const submit=async (actor:string,session:string,evidenceId:string,expectedRevision=1) => {
      await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[actor]);
      return (await db.query<{data:{canonicalCaseId:string;queuedAt:string;revision:number}}>(
        'SELECT tnm_private.submit_class_absence_appeal($1,$2,$3,$4) AS data',
        [actor,session,lesson,{operationId:randomUUID(),expectedRevision,subjectRole:'tutor',reason:'Review the original absence evidence',evidenceIds:[evidenceId]}],
      )).rows[0].data;
    };
    await expect(submit(tutor,tutorSession,evidence)).rejects.toMatchObject({code:'TF001'});
    const first=await submit(learner,learnerSession,evidence);
    const second=await submit(tutor,tutorSession,tutorEvidence);
    expect(second).toMatchObject({canonicalCaseId:first.canonicalCaseId,queuedAt:first.queuedAt,revision:2});
    expect((await db.query('SELECT id FROM tnm_private.class_appeal_participant_refs($1)',[tutor])).rows)
      .toContainEqual({id:first.canonicalCaseId});
    expect((await db.query('SELECT tnm_private.canonical_teaching_appeal_read($1,$2,NULL) AS data',[tutor,first.canonicalCaseId])).rows[0])
      .toMatchObject({data:{id:first.canonicalCaseId,issueKind:'absence',subjectRole:'tutor'}});
    const another=await fixture();
    const denied=(await db.query('SELECT tnm_private.canonical_class_appeal_evidence($1,$2,$3) AS data',
      [tutor,first.canonicalCaseId,another.evidence])).rows[0];
    expect(denied).toEqual({data:null});
    const permission=await db.query(`SELECT
      has_function_privilege('tnm_backend','tnm_private.submit_class_absence_appeal(uuid,uuid,uuid,jsonb)','EXECUTE') AS backend,
      has_function_privilege('authenticated','tnm_private.submit_class_absence_appeal(uuid,uuid,uuid,jsonb)','EXECUTE') AS client`);
    expect(permission.rows).toEqual([{backend:true,client:false}]);
    const holds=async()=>(await db.query<{held:boolean}>(
      'SELECT tnm_private.lesson_settlement_has_appeal_hold($1,$2) AS held',[request,lesson],
    )).rows[0].held;
    expect(await holds()).toBe(true);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[admin]);
    const resolve=async (outcome:string)=>(await db.query('SELECT tnm_private.canonical_teaching_appeal_mutate($1,$2,$3,\'initial\',$4)',
      [admin,adminSession,first.canonicalCaseId,{operationId:randomUUID(),expectedRevision:2,outcome,
        reason:'All evidence reviewed by authorized administrator',evidenceIds:[evidence]}]));
    await expect(resolve('completed')).rejects.toMatchObject({code:'TF001'});
    await resolve('force_majeure');
    expect(await holds()).toBe(true);
    expect(await facts(request)).toContainEqual({actor_role:'tutor',state:'verified',weight_half_units:2});
    await db.query(`UPDATE tnm_private.class_appeal_cases SET resolved_at=now()-interval '25 hours',
      original_reconsideration_deadline_at=now()-interval '1 hour' WHERE id=$1`,[first.canonicalCaseId]);
    expect((await db.query('SELECT tnm_private.finalize_due_teaching_appeals() AS n')).rows).toEqual([{n:1}]);
    expect(await holds()).toBe(false);
    expect(await facts(request)).toContainEqual({actor_role:'tutor',state:'clear',weight_half_units:0});
    await expect(submit(learner,learnerSession,evidence,4)).rejects.toMatchObject({code:'TF004'});
  });

  it('warns once at three counted violations, excludes timely notices from lock criteria and audits a revocation',async()=>{
    const first=await fixture('scheduled');
    const lessons=[first];
    for(let i=0;i<5;i++) lessons.push(await fixture('scheduled',first.request));
    const warnings=async()=>(await db.query<{id:string;revoked_at:Date|null}>(
      `SELECT w.id,w.revoked_at FROM public.account_warnings w
       JOIN tnm_private.class_absence_warning_refs r ON r.warning_id=w.id WHERE r.request_id=$1`,[first.request],
    )).rows;
    const generatedRestrictions=async()=>(await db.query(
      `SELECT ar.restriction_type,ar.lifted_at IS NULL AS active FROM public.account_restrictions ar
       JOIN tnm_private.class_absence_restriction_refs r
         ON ar.id IN(r.accepting_restriction_id,r.posting_restriction_id)
       WHERE r.request_id=$1 ORDER BY ar.restriction_type`,[first.request],
    )).rows;
    const manual=(await db.query<{id:string}>(`INSERT INTO public.account_restrictions
      (user_id,restriction_type,reason,starts_at) VALUES($1,'cannot_accept_classes','separate reviewed reason',clock_timestamp())
      RETURNING id`,[learner])).rows[0].id;
    for (const [index,item] of lessons.entries()) {
      await db.query("INSERT INTO tnm_private.lesson_teaching_outcomes VALUES ($1,'not_completed')",[item.lesson]);
      await notice(item.lesson,'learner',index===0,false);
      await decision(item.lesson,item.evidence,'learner');
      expect(await warnings()).toHaveLength(index<2?0:1);
      expect(await generatedRestrictions()).toHaveLength(index===5?2:0);
    }
    const summary=(await db.query('SELECT * FROM tnm_private.class_absence_discipline_counts($1)',[first.request])).rows;
    expect(summary).toContainEqual({account_id:learner,account_role:'learner',violation_count:6,lock_eligible_count:5,
      weight_half_units:11,verified_lesson_ids:lessons.map(item=>item.lesson).sort()});
    expect(summary).toContainEqual({account_id:tutor,account_role:'tutor',violation_count:0,lock_eligible_count:0,
      weight_half_units:0,verified_lesson_ids:[]});
    const [active]=await warnings();
    expect(await generatedRestrictions()).toEqual([
      {restriction_type:'cannot_accept_classes',active:true},{restriction_type:'cannot_post_classes',active:true}]);
    for(const item of lessons.slice(0,4)) await decision(item.lesson,item.evidence,'learner','force_majeure',1);
    const [revoked]=await warnings();
    expect(revoked).toMatchObject({id:active.id,revoked_at:expect.any(Date)});
    const audits=await db.query('SELECT action FROM public.audit_logs WHERE entity_id=$1 ORDER BY action',[active.id]);
    expect(audits.rows).toEqual([{action:'class.absence.warning.issued'},{action:'class.absence.warning.revoked'}]);
    expect(await generatedRestrictions()).toEqual([
      {restriction_type:'cannot_accept_classes',active:false},{restriction_type:'cannot_post_classes',active:false}]);
    expect((await db.query('SELECT lifted_at FROM public.account_restrictions WHERE id=$1',[manual])).rows)
      .toEqual([{lifted_at:null}]);
    expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[first.request])).rows)
      .toEqual([{status:'accepted'}]);
  });
});
