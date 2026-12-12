import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tutor = randomUUID(), admin = randomUUID(), profile = randomUUID(), learner = randomUUID();

// Rank projection and its calendar are the deployed functions. The assessment
// helper supplies explicit four-lesson approved facts for an isolated SQL test.
const schema = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
  CREATE SCHEMA tnm_private;
  CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
  CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
  CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,class_post_id uuid,offering_id uuid,
    commercial_offer_id uuid,source_type text,created_at timestamptz,renewal_proposal_id uuid);
  CREATE TABLE public.commercial_offers(id uuid,created_at timestamptz);
  CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,tutor_id uuid,learner_id uuid,status text,starts_at timestamptz,ends_at timestamptz);
  CREATE TABLE public.request_schedule_slots(request_id uuid,starts_at timestamptz,ends_at timestamptz);
  CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
  CREATE TABLE tnm_private.offering_schedule_proposals(offering_id uuid,timezone text,weekday integer,starts_local time,created_at timestamptz,retired_at timestamptz);
  CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id uuid,timezone text,weekday integer,starts_local time,created_at timestamptz,retired_at timestamptz);
  CREATE TABLE tnm_private.class_terminations(request_id uuid PRIMARY KEY,effective_at timestamptz,voluntary_cutoff timestamptz,agreed boolean);
  CREATE TABLE tnm_private.tutor_class_evaluations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid,tutor_user_id uuid,
    revision integer DEFAULT 1,total_lessons integer CHECK(total_lessons>0),early_lessons integer,late_lessons integer,verified_no_show_lessons integer,
    average_rating numeric,materials_points integer,materials_max_points integer CHECK(materials_max_points>0),friendly_badge boolean,orderly_badge boolean,
    dedicated_badge boolean,evaluated_at timestamptz DEFAULT clock_timestamp(),unresolved_policy_codes text[] DEFAULT '{}');
  CREATE TABLE tnm_private.tutor_rank_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tutor_user_id uuid,rank_code text,
    event_type text CHECK (event_type='promoted'),qualifying_weeks integer,source_evaluation_id uuid,event_key text UNIQUE,
    occurred_at timestamptz DEFAULT clock_timestamp());
  CREATE FUNCTION tnm_private.tutor_class_evaluate(uuid,uuid,boolean) RETURNS jsonb LANGUAGE sql AS $$
    SELECT '{"totalLessons":4,"earlyLessons":4,"lateLessons":0,"verifiedNoShowLessons":0,"averageRating":4.8,
      "materialsPoints":40,"materialsMaxPoints":40,"friendlyBadge":true,"orderlyBadge":true,"dedicatedBadge":true}'::jsonb $$;
`;

describe('rank exclusion of terminated classes', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite(); await db.exec(schema);
    await db.exec(migration('20261022032146_tutor_rank_four_week_projection'));
    await db.exec(migration('20261128033300_exclude_terminated_classes_from_rank'));
  },60000);
  beforeEach(async () => {
    await db.exec('BEGIN');
    await db.query("INSERT INTO public.users VALUES ($1,'tutor','active'),($2,'admin','active'),($3,'learner','active')",[tutor,admin,learner]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)',[profile,tutor]);
  });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  async function course(firstStart: string, status: string, requestStatus = 'accepted') {
    const requestId = randomUUID(), offering = randomUUID();
    await db.query(`INSERT INTO public.tutoring_requests(id,status,offering_id,source_type,created_at)
      VALUES ($1,$2,$3,'offering',$4::timestamptz-interval '1 day')`,[requestId,requestStatus,offering,firstStart]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals VALUES
      ($1,'Asia/Ho_Chi_Minh',extract(isodow FROM $2::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh'),
        ($2::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::time,$2::timestamptz-interval '7 days',NULL)`,[offering,firstStart]);
    await db.query(`INSERT INTO public.lessons SELECT gen_random_uuid(),$1,$2,$3,$4,s,s+interval '1 hour'
      FROM generate_series($5::timestamptz,$5::timestamptz+interval '21 days',interval '7 days') s`,[requestId,profile,learner,status,firstStart]);
    await db.query('INSERT INTO public.request_schedule_slots SELECT request_id,starts_at,ends_at FROM public.lessons WHERE request_id=$1',[requestId]);
    return requestId;
  }
  async function project(requestId: string, persist = false) {
    const actor = persist ? admin : tutor;
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[actor]);
    return (await db.query<{data:Record<string,unknown>}>(
      'SELECT tnm_private.tutor_rank_projection($1,$2,$3) data',[actor,requestId,persist])).rows[0].data;
  }

  async function installFinancialGate(officialPeriods = false) {
    await db.exec(`
      CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,account_type text,currency text,owner_user_id uuid);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,transaction_type text,reference_type text,
        reference_id uuid,idempotency_key text,currency text,posted_at timestamptz,metadata jsonb);
      CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_exact numeric,
        amount_minor bigint GENERATED ALWAYS AS (amount_exact::bigint) STORED,id uuid PRIMARY KEY DEFAULT gen_random_uuid());
      CREATE TABLE public.lesson_materials(lesson_id uuid,uploaded_by uuid,storage_key text,size_bytes integer);
      CREATE TABLE public.lesson_learning_records(lesson_id uuid,homework_instructions text);
      CREATE TABLE tnm_private.lesson_material_uploads(lesson_id uuid,uploaded_by uuid,kind text,ready_at timestamptz,deadline_at timestamptz);
      CREATE TABLE public.lesson_reviews(lesson_id uuid,reviewer_id uuid,reviewee_id uuid,rating integer,direction text,moderation_status text);
      CREATE TABLE tnm_private.lesson_attendance_effective_events(id uuid,lesson_id uuid,recorded_at timestamptz,event_type text,verification_result text,tutor_user_id uuid);
      CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid,decision text,revision integer);
      CREATE TABLE public.lesson_cancellations(lesson_id uuid,class_termination_id uuid);
      CREATE TABLE tnm_private.lesson_completion_windows(lesson_id uuid PRIMARY KEY,group_lesson_ids uuid[]);
      CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY,learner_account_id uuid,outcome text,tutor_on_time boolean);
      CREATE TABLE tnm_private.class_renewal_proposals(id uuid PRIMARY KEY,proposed_terms jsonb,accepted_at timestamptz);
      CREATE TABLE tnm_private.tutor_earning_lots(lesson_id uuid,tutor_user_id uuid,transaction_id uuid);
      CREATE TABLE tnm_private.class_financial_closeouts(request_id uuid,closed_at timestamptz);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY,ledger_transaction_id uuid,settled_at timestamptz,
        tutor_user_id uuid,platform_fee_hundredths numeric);
      CREATE TABLE tnm_private.class_settlement_worker_retries(request_id uuid,reconciliation_required boolean);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid,status text,session_count integer,amount_minor bigint);
      CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid,lesson_id uuid,escrow_id uuid,amount_minor bigint);
      CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid,status text,final_transaction_id uuid,
        beneficiary_user_id uuid,owner_user_id uuid,kind text);
      CREATE TABLE tnm_private.test_hold(request_id uuid);
      CREATE FUNCTION tnm_private.lesson_settlement_has_appeal_hold(uuid,uuid) RETURNS boolean LANGUAGE sql AS
        $$ SELECT EXISTS(SELECT 1 FROM tnm_private.test_hold WHERE request_id=$1) $$;
      CREATE FUNCTION tnm_private.class_teaching_ended_at(uuid) RETURNS timestamptz LANGUAGE sql AS
        $$ SELECT max(ends_at) FROM public.lessons WHERE request_id=$1 HAVING bool_and(ends_at<=clock_timestamp()) $$;
      CREATE FUNCTION tnm_private.tutor_new_class_allowed(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.refresh_tutor_class_warnings(uuid) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
      CREATE FUNCTION tnm_private.canonical_lesson_material_points(uuid) RETURNS TABLE(points integer,max_points integer)
        LANGUAGE sql AS $$ SELECT 0,0 WHERE false $$;
      CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(uuid) RETURNS text LANGUAGE sql AS $$
        SELECT outcome FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1 $$;
      CREATE FUNCTION tnm_private.class_absence_liability_rows(uuid) RETURNS TABLE(lesson_id uuid,actor_role text,state text)
        LANGUAGE sql AS $$ SELECT NULL::uuid,'tutor','clear' WHERE false $$;
      DROP FUNCTION tnm_private.tutor_class_evaluate(uuid,uuid,boolean);
    `);
    const evaluation = migration('20261021163415_lesson_adjudication_and_class_evaluation');
    await db.exec(evaluation.slice(evaluation.indexOf('CREATE FUNCTION tnm_private.tutor_class_evaluate'),evaluation.lastIndexOf('COMMIT;')));
    const gate = migration('20261128033900_require_final_class_settlement_for_evaluation');
    await db.exec(gate.slice(gate.indexOf('CREATE FUNCTION'),gate.lastIndexOf('COMMIT;')));
    const preparations = migration('20261128035200_class_preparation_and_neutral_rank');
    await db.exec(preparations.slice(preparations.indexOf('DO $migration$'),preparations.lastIndexOf('COMMIT;')));
    if (officialPeriods) await installOfficialPeriods();
  }
  async function installOfficialPeriods() {
    const renewal = migration('20261128025420_renewal_request_funding_and_bind');
    await db.exec(renewal.slice(renewal.indexOf('CREATE FUNCTION tnm_private.renewal_request_slots_match'),
      renewal.indexOf('CREATE FUNCTION tnm_private.renewal_request_match_deadline')));
    await db.exec(`CREATE FUNCTION tnm_private.renewal_request_snapshot_matches(r public.tutoring_requests) RETURNS boolean
      LANGUAGE sql STABLE AS $$ SELECT tnm_private.renewal_request_slots_match(r.id,r.renewal_proposal_id) $$`);
    const materialAppeals = migration('20261128104000_canonical_material_and_ledger_appeals');
    const patch = 'SELECT pg_temp.patch_independent_appeals(';
    await db.exec(materialAppeals.slice(materialAppeals.indexOf('CREATE FUNCTION pg_temp.patch_independent_appeals'), materialAppeals.indexOf(patch)));
    await db.exec(materialAppeals.slice(materialAppeals.indexOf(`${patch}'tnm_private.tutor_class_evaluate`),materialAppeals.lastIndexOf('COMMIT;')));
    const official = migration('20261130100000_official_tutor_rank_periods');
    await db.exec(official.slice(official.indexOf('CREATE FUNCTION'),official.lastIndexOf('COMMIT;')));
  }
  async function evaluate(requestId: string, persist = false) {
    const actor = persist ? admin : tutor;
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[actor]);
    return (await db.query<{data:Record<string,unknown>}>(
      'SELECT tnm_private.tutor_class_evaluate($1,$2,$3) data',[actor,requestId,persist])).rows[0].data;
  }
  async function prepareEvaluation(requestId: string) {
    for (const [target, columns] of [
      ['public.lesson_materials',`id,'${tutor}'::uuid,'existing-private-file',1`],
      ['public.lesson_learning_records',`id,'Homework for this lesson'`],
      ['public.lesson_reviews',`id,learner_id,'${tutor}'::uuid,9,'learner_to_tutor','approved'`],
      ['tnm_private.lesson_attendance_effective_events',`gen_random_uuid(),id,starts_at-interval '1 minute','check_in','verified','${tutor}'::uuid`],
      ['tnm_private.lesson_teaching_outcomes',`id,learner_id,'completed',NULL`],
    ]) await db.query(`INSERT INTO ${target} SELECT ${columns} FROM public.lessons WHERE request_id=$1`,[requestId]);
    await db.query(`INSERT INTO tnm_private.lesson_material_uploads
      SELECT l.id,$2,k.kind,l.starts_at-interval '1 day',l.starts_at
      FROM public.lessons l CROSS JOIN (VALUES ('lesson_material'),('homework')) k(kind) WHERE request_id=$1`,[requestId,tutor]);
  }
  async function recordPayoutFixture(requestId: string, feeHundredths = 0) {
    const tx = randomUUID(), escrow = randomUUID(), recipientAvailable = randomUUID();
    const recipient = feeHundredths > 0 ? tutor : learner;
    const {rows:[{lessons}]} = await db.query<{lessons:number}>(
      'SELECT count(*)::integer lessons FROM public.lessons WHERE request_id=$1',[requestId]);
    await db.query(`INSERT INTO public.financial_accounts VALUES ($1,'escrow_liability','VND',NULL),($2,'user_available','VND',$3)`,[escrow,recipientAvailable,recipient]);
    await db.query(`INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '26 hours')`,[requestId]);
    await db.query(`INSERT INTO public.ledger_transactions VALUES
      ($1,'posted','class_settlement','class_financial_closeout',$2::uuid,'class-closeout-v1:'||$2::uuid::text,'VND',now()-interval '1 hour','{"sandbox":true}')`,[tx,requestId]);
    await db.query('INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_exact) VALUES ($1,$2,-$4::numeric),($1,$3,$4::numeric-$5::numeric/100)',[tx,escrow,recipientAvailable,lessons,feeHundredths]);
    if (feeHundredths > 0) {
      const platformAccount = randomUUID();
      await db.query("INSERT INTO public.financial_accounts VALUES ($1,'platform_revenue','VND',NULL)",[platformAccount]);
      await db.query('INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_exact) VALUES ($1,$2,$3::numeric/100)',[tx,platformAccount,feeHundredths]);
    }
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',$2::integer,$2::integer)",[requestId,lessons]);
    await db.query(`INSERT INTO tnm_private.request_tuition_allocations SELECT request_id,id,gen_random_uuid(),1
      FROM public.lessons WHERE request_id=$1`,[requestId]);
    await db.query(`INSERT INTO tnm_private.wallet_sandbox_operations(id,status,final_transaction_id)
      SELECT escrow_id,$3,$2 FROM tnm_private.request_tuition_allocations WHERE request_id=$1`,[requestId,tx,feeHundredths > 0 ? 'settled' : 'refunded']);
    await db.query("INSERT INTO tnm_private.class_financial_settlements VALUES ($1,$2,now()-interval '1 hour',$3,$4)",[requestId,tx,tutor,feeHundredths]);
    return tx;
  }
  async function expectCannotFinalize(requestId: string) {
    await db.exec('SAVEPOINT incomplete_evaluation');
    await expect(evaluate(requestId,true)).rejects.toMatchObject({code:'TF004'});
    await db.exec('ROLLBACK TO SAVEPOINT incomplete_evaluation');
  }

  it('keeps an expired pending termination in rank and excludes effective or fully canceled classes from T0 and periods', async () => {
    const oldTerminated = await course('2024-01-01T02:00:00Z','completed');
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE request_id=$1 AND starts_at>='2024-01-15T02:00:00Z'",[oldTerminated]);
    await db.query("INSERT INTO tnm_private.class_terminations VALUES ($1,'2024-01-12T00:00:00Z','2024-01-22T02:00:00Z',false)",[oldTerminated]);
    await course('2024-01-02T02:00:00Z','cancelled');
    await course('2024-01-03T02:00:00Z','scheduled','pending');
    const expired = await course('2024-01-15T02:00:00Z','scheduled');
    await db.query("INSERT INTO tnm_private.class_terminations VALUES ($1,NULL,'2024-02-05T02:00:00Z',false)",[expired]);
    const later = await course('2024-01-22T02:00:00Z','completed');
    const result = await project(oldTerminated);
    expect(result).toMatchObject({policyTimezone:'Asia/Ho_Chi_Minh',qualifyingWeeks:0,totalQualifiedWeeks:0,reconciliationRequired:false,
      periods:[{index:0,requestIds:[expired],status:'pending'}, {index:1,requestIds:[later],status:'pending'}]});
    const periodStarts = (result.periods as { startsAt:string }[]).map(period => new Date(period.startsAt).toISOString());
    expect(periodStarts).toEqual(['2024-01-15T02:00:00.000Z','2024-02-12T02:00:00.000Z']);
  });

  it('flags prior rank history for reconciliation without replacing it or generating a failed period', async () => {
    const request = await course('2024-01-01T02:00:00Z','completed');
    await db.query(`INSERT INTO tnm_private.tutor_class_evaluations(request_id,tutor_user_id,total_lessons,early_lessons,late_lessons,
      verified_no_show_lessons,average_rating,materials_points,materials_max_points,friendly_badge,orderly_badge,dedicated_badge)
      VALUES ($1,$2,4,4,0,0,4.8,40,40,true,true,true)`,[request,tutor]);
    expect(await project(request,true)).toMatchObject({qualifyingWeeks:4,reconciliationRequired:false});
    const before = (await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows;
    expect(before).toHaveLength(1);
    await db.query("INSERT INTO tnm_private.class_terminations VALUES ($1,'2024-01-12T00:00:00Z','2024-01-22T02:00:00Z',true)",[request]);
    expect(await project(request,true)).toMatchObject({persisted:false,qualifyingWeeks:4,projectedRankCode:null,reconciliationRequired:true,periods:[]});
    expect((await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows).toEqual(before);
  });

  it('keeps pending finance as preview and requires a post-finality assessment even when Tutor income is zero', async () => {
    const request = await course('2024-01-01T02:00:00Z','scheduled');
    await installFinancialGate();
    await prepareEvaluation(request);
    await db.query(`INSERT INTO tnm_private.tutor_class_evaluations(request_id,tutor_user_id,revision,total_lessons,early_lessons,late_lessons,
      verified_no_show_lessons,average_rating,materials_points,materials_max_points,friendly_badge,orderly_badge,dedicated_badge,evaluated_at)
      VALUES ($1,$2,1,4,4,0,0,5,40,40,true,true,true,now()-interval '1 day')`,[request,tutor]);
    expect(await evaluate(request)).toMatchObject({persisted:false,evaluationComplete:false,assessmentStatus:'pending_financial_closeout'});
    await expectCannotFinalize(request);
    expect(await project(request,true)).toMatchObject({qualifyingWeeks:0,history:[],
      periods:[{status:'pending',reason:'class_financial_closeout_required'}]});

    await recordPayoutFixture(request);
    await db.query('INSERT INTO tnm_private.test_hold VALUES ($1)',[request]);
    await expectCannotFinalize(request);
    await db.query('DELETE FROM tnm_private.test_hold WHERE request_id=$1',[request]);
    await db.exec("UPDATE tnm_private.wallet_sandbox_operations SET status='held' WHERE id=(SELECT id FROM tnm_private.wallet_sandbox_operations LIMIT 1)");
    await expectCannotFinalize(request);
    await db.exec("UPDATE tnm_private.wallet_sandbox_operations SET status='refunded'");
    await db.exec('UPDATE public.ledger_entries SET amount_exact=3 WHERE amount_exact>0');
    await expectCannotFinalize(request);
    await db.exec('UPDATE public.ledger_entries SET amount_exact=4 WHERE amount_exact>0');
    expect(await evaluate(request)).toMatchObject({assessmentStatus:'ready_for_admin',evaluationComplete:false});
    expect(await project(request,true)).toMatchObject({qualifyingWeeks:0,history:[],periods:[{status:'pending'}]});

    expect(await evaluate(request,true)).toMatchObject({assessmentStatus:'finalized',evaluationComplete:true,revision:2});
    expect(await project(request,true)).toMatchObject({qualifyingWeeks:4,periods:[{status:'qualified'}]});
    expect((await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows).toHaveLength(1);
    expect((await db.query('SELECT count(*)::integer n FROM tnm_private.tutor_class_evaluations')).rows).toEqual([{n:2}]);
  },20000);

  it('keeps a financially settled ranked class in preview until its own 28 local days have elapsed', async () => {
    const request = await course(new Date(Date.now()-24*86_400_000).toISOString(),'completed');
    await installFinancialGate();
    await recordPayoutFixture(request);
    expect(await evaluate(request)).toMatchObject({assessmentStatus:'pending_class_maturity',evaluationComplete:false});
    await expectCannotFinalize(request);
    expect(await project(request,true)).toMatchObject({history:[],periods:[{status:'pending'}]});
  });

  it('scores ready main materials and homework by their own deadlines and respects a neutral rating', async () => {
    const request = await course(new Date(Date.now()-35*86_400_000).toISOString(),'completed');
    await installFinancialGate();
    await prepareEvaluation(request);
    await recordPayoutFixture(request);
    await db.query('DELETE FROM public.lesson_reviews WHERE lesson_id IN (SELECT id FROM public.lessons WHERE request_id=$1)',[request]);
    await db.query(`UPDATE tnm_private.lesson_material_uploads SET ready_at=deadline_at
      WHERE kind='homework' AND lesson_id=(SELECT id FROM public.lessons WHERE request_id=$1 ORDER BY starts_at LIMIT 1)`,[request]);
    await db.query(`INSERT INTO tnm_private.lesson_material_uploads
      SELECT lesson_id,uploaded_by,'reference',deadline_at-interval '1 hour',deadline_at
      FROM tnm_private.lesson_material_uploads WHERE kind='homework' AND ready_at=deadline_at`);
    expect(await evaluate(request)).toMatchObject({materialsPoints:35,materialsMaxPoints:40,dedicatedBadge:false});
    await db.exec("UPDATE tnm_private.lesson_material_uploads SET ready_at=deadline_at-interval '1 second' WHERE kind='homework'");
    expect(await evaluate(request,true)).toMatchObject({materialsPoints:40,dedicatedBadge:true,friendlyBadge:false,averageRating:null});
    expect(await project(request,true)).toMatchObject({qualifyingWeeks:4,periods:[{status:'qualified'}]});
  });

  it('uses official history to accrue weeks and freezes exact reconciled Ledger evidence once', async () => {
    const request = await course('2024-01-01T02:00:00Z','completed');
    await installFinancialGate(true);
    await prepareEvaluation(request);
    const tx = await recordPayoutFixture(request,75);
    await db.query('DELETE FROM public.lesson_reviews WHERE lesson_id IN (SELECT id FROM public.lessons WHERE request_id=$1)',[request]);

    const assessment = await evaluate(request,true);
    expect(assessment).toMatchObject({rankEligible:true,badgeAssessment:{orderly:'passed',friendly:'no_data',dedicated:'passed'}});
    expect(assessment).not.toHaveProperty('annualRewardPolicy');
    expect(await project(request,false)).toMatchObject({totalQualifiedWeeks:0,projectedTotalQualifiedWeeks:4,teachingWeeks:0,
      history:[],periods:[{status:'qualified',official:false}]});

    const persisted = await project(request,true);
    expect(persisted).toMatchObject({totalQualifiedWeeks:4,teachingWeeks:4,periods:[{status:'qualified',official:true}],history:[{
      eventType:'qualified_period',periodSnapshot:{snapshotVersion:2,periodIndex:0,anchorAt:'2024-01-01T02:00:00.000000Z',
        startsAt:'2024-01-01T02:00:00.000000Z',endsAt:'2024-01-29T02:00:00.000000Z',weeksIncrement:4,
        officialQualifiedPeriod:true,rankBefore:'standard',rankAfter:'standard',requestIds:[request],evaluationIds:[assessment.evaluationId],
        ledgerRefs:[{requestId:request,ledgerTransactionId:tx,platformFeeHundredths:'75',
          platformFeeEntryIds:[expect.any(String)],sandbox:true}]},
    }]});
    expect(persisted).not.toHaveProperty('annualReward');
    expect(await evaluate(request,true)).toMatchObject({evaluationId:assessment.evaluationId,revision:assessment.revision});
    expect(await project(request,true)).toEqual(persisted);

    const historyId = (persisted.history as {id:string}[])[0].id;
    await db.exec("SELECT set_config('tnm.actor_user_id','',true)");
    const revalidate = () => db.query(`SELECT tnm_private.tutor_rank_history_reconciliation_required($1) AS reconciliation,
      tnm_private.tutor_rank_period_evidence_current($2) AS current`,[tutor,historyId]);
    expect((await revalidate()).rows).toEqual([{reconciliation:false,current:true}]);
    expect((await db.query(`SELECT has_function_privilege('tnm_backend',
      'tnm_private.tutor_rank_projection_impl(uuid,uuid,boolean,boolean)','EXECUTE') AS can_execute`)).rows).toEqual([{can_execute:false}]);

    await db.exec('SAVEPOINT drifted_assessment');
    await db.query(`UPDATE tnm_private.lesson_material_uploads SET ready_at=deadline_at
      WHERE lesson_id IN (SELECT id FROM public.lessons WHERE request_id=$1)`,[request]);
    expect((await revalidate()).rows).toEqual([{reconciliation:true,current:false}]);
    await db.exec('ROLLBACK TO SAVEPOINT drifted_assessment');

    await db.query('INSERT INTO tnm_private.class_settlement_worker_retries VALUES ($1,true)',[request]);
    expect((await revalidate()).rows).toEqual([{reconciliation:true,current:false}]);
    expect(await project(request,true)).toMatchObject({persisted:false,reconciliationRequired:true,totalQualifiedWeeks:4,
      projectedTotalQualifiedWeeks:null,history:persisted.history});
  },20000);

  it('keeps fee mismatches pending even if the underlying class closeout is balanced', async () => {
    const request = await course('2024-01-01T02:00:00Z','completed');
    await installFinancialGate(true);
    await prepareEvaluation(request);
    await recordPayoutFixture(request,75);
    await db.query('UPDATE tnm_private.class_financial_settlements SET platform_fee_hundredths=76 WHERE request_id=$1',[request]);
    expect(await evaluate(request)).toMatchObject({assessmentStatus:'pending_financial_closeout',evaluationComplete:false});
    await expectCannotFinalize(request);
    expect(await project(request,true)).toMatchObject({history:[],totalQualifiedWeeks:0,
      periods:[{status:'pending',reason:'class_platform_fee_reconciliation_required',official:false}]});
  });

  it('recovers canonical evidence from a verified v1 history row without rewriting it', async () => {
    const request = await course('2024-01-01T02:00:00Z','completed');
    await installFinancialGate();
    await prepareEvaluation(request);
    const tx = await recordPayoutFixture(request,133);
    const assessment = await evaluate(request,true);
    await project(request,true);
    const legacy = await db.query<{event_key:string,period_snapshot:object}>('SELECT * FROM tnm_private.tutor_rank_history');
    const eventKey = legacy.rows[0].event_key;
    expect(legacy.rows[0].period_snapshot).not.toHaveProperty('snapshotVersion');
    await installOfficialPeriods();
    const loadEvidence = () => db.query('SELECT tnm_private.tutor_rank_current_period_evidence($1) AS data',[tutor]);
    expect((await loadEvidence()).rows).toMatchObject([{data:{[eventKey]:{
      snapshotVersion:2,officialQualifiedPeriod:true,weeksIncrement:4,requestIds:[request],evaluationIds:[assessment.evaluationId],
      ledgerRefs:[{requestId:request,ledgerTransactionId:tx,platformFeeHundredths:'133'}],
    }}}]);
    expect((await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows).toEqual(legacy.rows);

    await db.query('UPDATE tnm_private.tutor_class_evaluations SET evaluated_at=clock_timestamp() WHERE id=$1',[assessment.evaluationId]);
    expect((await loadEvidence()).rows).toEqual([{data:{}}]);
    expect((await db.query('SELECT * FROM tnm_private.tutor_rank_history')).rows).toEqual(legacy.rows);
  },20000);

  it('uses the frozen Vietnam renewal calendar without requiring an Offering or guessing missing consent', async () => {
    const request = await course('2024-01-01T02:00:00Z','completed');
    const proposal = randomUUID();
    await installFinancialGate(true);
    await db.query(`UPDATE public.tutoring_requests SET source_type='renewal',offering_id=NULL,renewal_proposal_id=$2 WHERE id=$1`,[request,proposal]);
    await prepareEvaluation(request);
    await recordPayoutFixture(request);
    expect(await evaluate(request)).toMatchObject({assessmentStatus:'pending_class_maturity'});
    expect(await project(request,true)).toMatchObject({policyTimezone:null,history:[],
      periods:[{status:'pending',reason:'committed_course_timezone_required'}]});

    await db.query(`INSERT INTO tnm_private.class_renewal_proposals
      SELECT $2,jsonb_build_object('sessions',jsonb_agg(jsonb_build_object('startsAt',starts_at,'endsAt',ends_at))),now()-interval '3 years'
      FROM public.request_schedule_slots WHERE request_id=$1`,[request,proposal]);
    await evaluate(request,true);
    expect(await project(request,true)).toMatchObject({policyTimezone:'Asia/Ho_Chi_Minh',totalQualifiedWeeks:4,
      history:[{periodSnapshot:{timezone:'Asia/Ho_Chi_Minh',requestIds:[request],officialQualifiedPeriod:true}}]});
  },20000);

  it('writes a promotion as one four-week event after all assessments in its group are official', async () => {
    const first = await course('2024-01-01T02:00:00Z','completed');
    const second = await course('2024-01-03T02:00:00Z','completed');
    const third = await course('2024-01-04T02:00:00Z','completed');
    await installFinancialGate(true);
    for (const request of [first,second,third]) {
      await prepareEvaluation(request);
      await recordPayoutFixture(request);
    }
    await evaluate(first,true);
    await evaluate(second,true);
    expect(await project(second,true)).toMatchObject({rankCode:'standard',totalQualifiedWeeks:4,
      periods:[{index:0,status:'qualified',official:true},{index:1,status:'pending',official:false}]});
    await evaluate(third,true);
    const promoted = await project(third,true);
    expect(promoted).toMatchObject({rankCode:'elite',qualifyingWeeks:0,totalQualifiedWeeks:8,teachingWeeks:8,history:[
      {eventType:'qualified_period'},
      {eventType:'promoted',periodSnapshot:{periodIndex:1,rankBefore:'standard',rankAfter:'elite',weeksIncrement:4,
        requestIds:[second,third].sort(),ledgerRefs:[{platformFeeEntryIds:[]},{platformFeeEntryIds:[]}]}},
    ]});
    expect(await project(first,true)).toEqual(promoted);
  },20000);

  it('inherits the actual check-in at the group boundary and counts negative Learner answers without inventing events', async () => {
    const request = await course('2024-01-01T02:00:00Z','completed');
    await installFinancialGate(true);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals
      SELECT s.offering_id,s.timezone,s.weekday,s.starts_local+interval '1 hour',s.created_at,s.retired_at
      FROM tnm_private.offering_schedule_proposals s JOIN public.tutoring_requests r ON r.offering_id=s.offering_id WHERE r.id=$1`,[request]);
    await db.query(`INSERT INTO public.lessons SELECT gen_random_uuid(),request_id,tutor_id,learner_id,status,ends_at,ends_at+interval '1 hour'
      FROM public.lessons WHERE request_id=$1`,[request]);
    await db.query(`INSERT INTO public.request_schedule_slots SELECT l.request_id,l.starts_at,l.ends_at FROM public.lessons l
      WHERE l.request_id=$1 AND NOT EXISTS (SELECT 1 FROM public.request_schedule_slots s WHERE s.request_id=$1 AND s.starts_at=l.starts_at)`,[request]);
    await prepareEvaluation(request);
    await recordPayoutFixture(request);
    const {rows} = await db.query<{id:string}>('SELECT id FROM public.lessons WHERE request_id=$1 ORDER BY starts_at',[request]);
    const [first,second,third,fourth] = rows.map(row => row.id);
    await db.query('INSERT INTO tnm_private.lesson_completion_windows VALUES ($1::uuid,ARRAY[$1::uuid,$2::uuid]),($2::uuid,ARRAY[$1::uuid,$2::uuid])',[first,second]);
    await db.query('DELETE FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id<>$1',[first]);
    await db.query('UPDATE tnm_private.lesson_teaching_outcomes SET tutor_on_time=(lesson_id=$1) WHERE lesson_id IN ($1,$2)',[third,fourth]);
    await db.exec("UPDATE tnm_private.lesson_attendance_effective_events SET verification_result='review_required'");
    expect(await evaluate(request)).toMatchObject({assessmentStatus:'pending_evidence_review',badgeAssessment:{orderly:'pending'}});
    await expectCannotFinalize(request);
    await db.exec("UPDATE tnm_private.lesson_attendance_effective_events SET verification_result='verified'");
    expect(await evaluate(request,true)).toMatchObject({earlyLessons:2,lateLessons:1,rankEligible:false,
      badgeAssessment:{orderly:'failed',friendly:'passed',dedicated:'passed'}});
    expect((await db.query('SELECT lesson_id FROM tnm_private.lesson_attendance_effective_events')).rows).toEqual([{lesson_id:first}]);
  });

  it('reserves exactly 48 weeks and actual fee sources from twelve official Class Assessments and Rank periods', async () => {
    await installFinancialGate(true);
    await db.exec(`CREATE TABLE tnm_private.tutor_annual_reward_entitlements(tutor_user_id uuid);
      CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Immutable evidence' USING ERRCODE='23514'; END $$`);
    await db.exec(migration('20261130101000_tutor_rewards_qualified_weeks_pool'));
    const courses: string[] = [];
    const ledger: string[] = [];
    for (let index = 0; index < 12; index++) {
      const requestId = await course(new Date(Date.UTC(2024,0,1+index*28,2)).toISOString(),'completed');
      courses.push(requestId);
      await prepareEvaluation(requestId);
      ledger.push(await recordPayoutFixture(requestId,index+1));
      expect(await evaluate(requestId,true)).toMatchObject({assessmentStatus:'finalized',rankEligible:true});
    }
    const rank = await project(courses[0],true);
    expect(rank).toMatchObject({rankCode:'tutor_of_the_year',qualifyingWeeks:0,totalQualifiedWeeks:48,teachingWeeks:48});
    const events = rank.history as {id:string,eventKey:string}[];
    await db.exec("SELECT set_config('tnm.actor_user_id','',true)");
    const cycle = randomUUID();
    const reserve = () => db.query(`SELECT tnm_private.tutor_rewards_reserve($1,'tutor_of_the_year_reward',$2) AS evidence`,[tutor,cycle]);
    const before = (await db.query('SELECT * FROM public.ledger_entries ORDER BY id')).rows;
    const first = await reserve();
    expect(first.rows).toMatchObject([{evidence:{
      rankCode:'tutor_of_the_year',eventIds:events.map(event => event.id),periodIds:events.map(event => event.eventKey),courseIds:courses,
      ledgerRefs:ledger.map((ledgerTransactionId,index) => ({requestId:courses[index],ledgerTransactionId,platformFeeHundredths:String(index+1)})),
      feeHundredths:'78',sandbox:true,
    }}]);
    expect((await reserve()).rows).toEqual(first.rows);
    expect((await db.query('SELECT count(*)::integer AS n FROM tnm_private.tutor_rewards_period_claims')).rows).toEqual([{n:12}]);
    expect((await db.query('SELECT count(*)::integer AS n FROM tnm_private.tutor_rewards_course_claims')).rows).toEqual([{n:12}]);
    expect((await db.query('SELECT * FROM public.ledger_entries ORDER BY id')).rows).toEqual(before);
  },60000);
});
