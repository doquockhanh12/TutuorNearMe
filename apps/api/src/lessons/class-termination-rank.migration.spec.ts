import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8');
const tutor = randomUUID(), admin = randomUUID(), profile = randomUUID(), learner = randomUUID();

// Rank projection and its calendar are the deployed functions. The assessment
// helper supplies explicit four-lesson approved facts for an isolated SQL test.
const schema = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
  CREATE SCHEMA tnm_private;
  CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
  CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
  CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,class_post_id uuid,offering_id uuid,
    commercial_offer_id uuid,source_type text,created_at timestamptz);
  CREATE TABLE public.commercial_offers(id uuid,created_at timestamptz);
  CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,tutor_id uuid,learner_id uuid,status text,starts_at timestamptz,ends_at timestamptz);
  CREATE TABLE public.request_schedule_slots(request_id uuid,starts_at timestamptz,ends_at timestamptz);
  CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
  CREATE TABLE tnm_private.offering_schedule_proposals(offering_id uuid,timezone text,weekday integer,starts_local time,created_at timestamptz,retired_at timestamptz);
  CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id uuid,timezone text,weekday integer,starts_local time,created_at timestamptz,retired_at timestamptz);
  CREATE TABLE tnm_private.class_terminations(request_id uuid PRIMARY KEY,effective_at timestamptz,voluntary_cutoff timestamptz,agreed boolean);
  CREATE TABLE tnm_private.tutor_class_evaluations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid,tutor_user_id uuid,
    revision integer DEFAULT 1,total_lessons integer,early_lessons integer,late_lessons integer,verified_no_show_lessons integer,
    average_rating numeric,materials_points integer,materials_max_points integer,friendly_badge boolean,orderly_badge boolean,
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

  async function installFinancialGate() {
    await db.exec(`
      CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,account_type text,currency text,owner_user_id uuid);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,transaction_type text,reference_type text,
        reference_id uuid,idempotency_key text,currency text,posted_at timestamptz);
      CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_exact numeric,
        amount_minor bigint GENERATED ALWAYS AS (amount_exact::bigint) STORED);
      CREATE TABLE public.lesson_materials(lesson_id uuid,uploaded_by uuid,storage_key text,size_bytes integer);
      CREATE TABLE public.lesson_learning_records(lesson_id uuid,homework_instructions text);
      CREATE TABLE tnm_private.lesson_material_uploads(lesson_id uuid,uploaded_by uuid,kind text,ready_at timestamptz,deadline_at timestamptz);
      CREATE TABLE public.lesson_reviews(lesson_id uuid,reviewer_id uuid,reviewee_id uuid,rating integer,direction text,moderation_status text);
      CREATE TABLE tnm_private.lesson_attendance_effective_events(id uuid,lesson_id uuid,recorded_at timestamptz,event_type text,verification_result text);
      CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid,decision text,revision integer);
      CREATE TABLE tnm_private.tutor_earning_lots(lesson_id uuid,tutor_user_id uuid,transaction_id uuid);
      CREATE TABLE tnm_private.class_financial_closeouts(request_id uuid,closed_at timestamptz);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid,ledger_transaction_id uuid,settled_at timestamptz);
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
      DROP FUNCTION tnm_private.tutor_class_evaluate(uuid,uuid,boolean);
    `);
    const evaluation = migration('20261021163415_lesson_adjudication_and_class_evaluation');
    await db.exec(evaluation.slice(evaluation.indexOf('CREATE FUNCTION tnm_private.tutor_class_evaluate'),evaluation.lastIndexOf('COMMIT;')));
    const gate = migration('20261128033900_require_final_class_settlement_for_evaluation');
    await db.exec(gate.slice(gate.indexOf('CREATE FUNCTION'),gate.lastIndexOf('COMMIT;')));
    const preparations = migration('20261128035200_class_preparation_and_neutral_rank');
    await db.exec(preparations.slice(preparations.indexOf('DO $migration$'),preparations.lastIndexOf('COMMIT;')));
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
      ['tnm_private.lesson_attendance_effective_events',`gen_random_uuid(),id,starts_at-interval '1 minute','check_in','verified'`],
    ]) await db.query(`INSERT INTO ${target} SELECT ${columns} FROM public.lessons WHERE request_id=$1`,[requestId]);
    await db.query(`INSERT INTO tnm_private.lesson_material_uploads
      SELECT l.id,$2,k.kind,l.starts_at-interval '1 day',l.starts_at
      FROM public.lessons l CROSS JOIN (VALUES ('lesson_material'),('homework')) k(kind) WHERE request_id=$1`,[requestId,tutor]);
  }
  async function recordPayoutFixture(requestId: string) {
    const tx = randomUUID(), escrow = randomUUID(), learnerAvailable = randomUUID();
    await db.query(`INSERT INTO public.financial_accounts VALUES ($1,'escrow_liability','VND',NULL),($2,'user_available','VND',$3)`,[escrow,learnerAvailable,learner]);
    await db.query(`INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '26 hours')`,[requestId]);
    await db.query(`INSERT INTO public.ledger_transactions VALUES
      ($1,'posted','class_settlement','class_financial_closeout',$2::uuid,'class-closeout-v1:'||$2::uuid::text,'VND',now()-interval '1 hour')`,[tx,requestId]);
    await db.query('INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_exact) VALUES ($1,$2,-4),($1,$3,4)',[tx,escrow,learnerAvailable]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',4,4)",[requestId]);
    await db.query(`INSERT INTO tnm_private.request_tuition_allocations SELECT request_id,id,gen_random_uuid(),1
      FROM public.lessons WHERE request_id=$1`,[requestId]);
    await db.query(`INSERT INTO tnm_private.wallet_sandbox_operations(id,status,final_transaction_id)
      SELECT escrow_id,'refunded',$2 FROM tnm_private.request_tuition_allocations WHERE request_id=$1`,[requestId,tx]);
    await db.query("INSERT INTO tnm_private.class_financial_settlements VALUES ($1,$2,now()-interval '1 hour')",[requestId,tx]);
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
  });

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
});
