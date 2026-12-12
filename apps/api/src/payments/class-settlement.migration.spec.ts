import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // Normalize CRLF to LF for LF-sensitive SQL function checks
const exact = migration('20261127092623_exact_vnd_ledger.sql');
const exactGuard = exact.slice(exact.indexOf('CREATE OR REPLACE FUNCTION public.guard_ledger_transaction_posting()'), exact.indexOf('CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_post('));
const absence = migration('20261128003116_canonical_absence_appeals.sql');
const absenceCancellationProof = absence.slice(absence.indexOf('CREATE FUNCTION tnm_private.class_absence_cancelled_lesson('),
  absence.indexOf('ALTER TABLE tnm_private.class_appeal_decisions'));
const termination = migration('20261128025415_audited_unilateral_class_termination.sql');
const between = (sql: string, start: string, end: string) => sql.slice(sql.indexOf(start), sql.indexOf(end));
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Isolated SQL fixture. The exact ledger posting guard and all three migrations
// are real source; workflow evidence and request lock are explicit test stubs.
// This does not prove Staging, concurrency, provider, or full-chain behavior.
const schema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,tutor_id uuid,learner_id uuid,status text);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,status text,starts_at timestamptz,
  ends_at timestamptz,tutor_id uuid DEFAULT '${uid(1)}',learner_id uuid DEFAULT '${uid(4)}');
CREATE TABLE public.lesson_cancellations(lesson_id uuid,absence_notice_id uuid,cancelled_at timestamptz,
  class_termination_id uuid,cancelled_by_role text,cancellation_code text,reason text);
CREATE TABLE tnm_private.lesson_absence_notices(id uuid PRIMARY KEY,lesson_id uuid,withdrawn_at timestamptz,
  cancellation_requested boolean,actor_account_id uuid,actor_role text,reported_at timestamptz,is_timely boolean,agreed boolean,responded_at timestamptz);
CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,session_count integer,fee_per_session_minor bigint,amount_minor bigint,tutor_user_id uuid);
CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid,lesson_id uuid,escrow_id uuid,amount_minor bigint);
CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,status text,final_transaction_id uuid,updated_at timestamptz);
CREATE TABLE tnm_private.class_fee_snapshots(request_id uuid PRIMARY KEY,platform_fee_bps integer);
CREATE TABLE tnm_private.class_appeal_cases(request_id uuid,issue_kind text,finalized_at timestamptz,lesson_id uuid,subject_id uuid,responsible_role text,responsible_account_id uuid,id uuid DEFAULT gen_random_uuid()); CREATE TABLE tnm_private.class_terminations(request_id uuid,effective_at timestamptz,voluntary_cutoff timestamptz,agreed boolean);
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,owner_user_id uuid,account_type text,currency text,status text);
CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),transaction_type varchar(40) NOT NULL CONSTRAINT ledger_transactions_transaction_type_check CHECK (transaction_type IN ('escrow_hold','deposit','wallet_remainder_donation')),currency text NOT NULL,reference_type text,reference_id uuid,idempotency_key text UNIQUE NOT NULL,status text NOT NULL DEFAULT 'pending',description text,metadata jsonb DEFAULT '{}'::jsonb,created_at timestamptz DEFAULT now(),posted_at timestamptz);
CREATE TABLE public.ledger_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),transaction_id uuid,financial_account_id uuid,amount_minor bigint NOT NULL,fraction_hundredths smallint NOT NULL DEFAULT 0,amount_exact numeric(21,2) GENERATED ALWAYS AS (amount_minor::numeric + fraction_hundredths::numeric * 0.01) STORED,CHECK(fraction_hundredths BETWEEN -99 AND 99 AND (amount_minor<>0 OR fraction_hundredths<>0) AND (amount_minor=0 OR fraction_hundredths=0 OR sign(amount_minor)=sign(fraction_hundredths))));
CREATE TABLE tnm_private.test_facts(request_id uuid PRIMARY KEY,material_ready boolean DEFAULT true,funding_valid boolean DEFAULT true,held_valid boolean DEFAULT true,appeal_hold boolean DEFAULT false,outcome text DEFAULT 'completed',absence_state text DEFAULT 'clear',weight smallint DEFAULT 0);
CREATE TABLE tnm_private.test_lesson_outcomes(lesson_id uuid PRIMARY KEY,outcome text);
CREATE TABLE tnm_private.test_liabilities(lesson_id uuid,actor_role text,state text,weight smallint,PRIMARY KEY(lesson_id,actor_role));
CREATE TABLE tnm_private.test_agreed_cancellations(lesson_id uuid PRIMARY KEY);
CREATE TABLE tnm_private.test_absence_verdicts(lesson_id uuid,role text,account_id uuid,finalized_at timestamptz,outcome text);
CREATE TABLE tnm_private.test_attendance_verdicts(event_id uuid,case_id uuid,finalized_at timestamptz,outcome text);
CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.request_tuition_lock(p uuid,b boolean) RETURNS public.tutoring_requests LANGUAGE sql AS $$ SELECT r FROM public.tutoring_requests r WHERE id=p $$;
CREATE FUNCTION tnm_private.request_tuition_valid(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT funding_valid FROM tnm_private.test_facts WHERE request_id=p $$;
CREATE FUNCTION tnm_private.canonical_bound_funding_valid(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT funding_valid AND held_valid FROM tnm_private.test_facts WHERE request_id=p $$;
CREATE FUNCTION tnm_private.class_agreed_termination_cancelled_lesson(p uuid,l uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM tnm_private.test_agreed_cancellations WHERE lesson_id=l) $$;
CREATE FUNCTION tnm_private.class_absence_appeal_verdict(l uuid,r text,a uuid) RETURNS TABLE(finalized_at timestamptz,outcome text) LANGUAGE sql AS $$ SELECT v.finalized_at,v.outcome FROM tnm_private.test_absence_verdicts v WHERE v.lesson_id=l AND v.role=r AND v.account_id=a $$;
CREATE FUNCTION tnm_private.class_attendance_appeal_verdict(a uuid,b uuid) RETURNS TABLE(finalized_at timestamptz,outcome text) LANGUAGE sql AS $$ SELECT v.finalized_at,v.outcome FROM tnm_private.test_attendance_verdicts v WHERE v.event_id=a AND v.case_id=b $$;
CREATE FUNCTION tnm_private.class_material_obligations_ready(p uuid,t timestamptz) RETURNS boolean LANGUAGE sql AS $$ SELECT material_ready FROM tnm_private.test_facts WHERE request_id=p $$;
CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT coalesce(o.outcome,f.outcome) FROM public.lessons l JOIN tnm_private.test_facts f ON f.request_id=l.request_id LEFT JOIN tnm_private.test_lesson_outcomes o ON o.lesson_id=l.id WHERE l.id=p $$;
CREATE FUNCTION tnm_private.held_lesson_escrow_valid(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT f.held_valid FROM public.lessons l JOIN tnm_private.test_facts f ON f.request_id=l.request_id WHERE l.id=p $$;
CREATE FUNCTION tnm_private.lesson_settlement_has_appeal_hold(p uuid,l uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT appeal_hold FROM tnm_private.test_facts WHERE request_id=p $$;
CREATE FUNCTION tnm_private.class_absence_liability_rows(p uuid) RETURNS TABLE(lesson_id uuid,actor_role text,state text,weight_half_units smallint) LANGUAGE sql AS $$ SELECT l.id,v.role,coalesce(x.state,f.absence_state),coalesce(x.weight,f.weight) FROM public.lessons l JOIN tnm_private.test_facts f ON f.request_id=l.request_id CROSS JOIN (VALUES('learner'),('tutor')) v(role) LEFT JOIN tnm_private.test_liabilities x ON x.lesson_id=l.id AND x.actor_role=v.role WHERE l.request_id=p $$;
`;

describe('class closeout SQL in an isolated fixture', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite(); await db.exec(schema); await db.exec(exactGuard);
    await db.exec(absenceCancellationProof);
    await db.exec('CREATE TRIGGER ledger_post BEFORE INSERT OR UPDATE OR DELETE ON public.ledger_transactions FOR EACH ROW EXECUTE FUNCTION public.guard_ledger_transaction_posting()');
    await db.exec(migration('20261127191633_class_financial_closeout_marker.sql'));
    await db.exec(migration('20261127192143_class_settlement_atomic_base.sql'));
    await db.exec(migration('20261127192931_class_closeout_marker_worker.sql'));
    await db.exec(migration('20261128003603_class_settlement_earnings_readback.sql'));
  }, 60000);
  beforeEach(async () => {
    await db.exec('BEGIN');
    await db.query("INSERT INTO public.users VALUES ($1,'tutor','active'),($2,'learner','active')",[uid(2),uid(4)]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)', [uid(1),uid(2)]);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'accepted')", [uid(3),uid(1),uid(4)]);
  });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });
  const setup = async () => {
    await db.query('INSERT INTO public.lessons VALUES ($1,$2,\'scheduled\',now()-interval \'2 days\')', [uid(5),uid(3)]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',1,1,1,$2)",[uid(3),uid(2)]);
    await db.query("INSERT INTO tnm_private.wallet_sandbox_operations(id,status) VALUES ($1,'held')",[uid(6)]);
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3,1)',[uid(3),uid(5),uid(6)]);
    await db.query('INSERT INTO tnm_private.test_facts(request_id) VALUES ($1)',[uid(3)]);
    await db.query('INSERT INTO tnm_private.class_fee_snapshots VALUES ($1,5000)',[uid(3)]);
    await db.query("INSERT INTO public.financial_accounts VALUES ($1,NULL,'escrow_liability','VND','active'),($2,$3,'user_available','VND','active'),($4,NULL,'platform_revenue','VND','active')",[uid(7),uid(8),uid(2),uid(9)]);
    await db.query("INSERT INTO public.financial_accounts VALUES ($1,$2,'user_available','VND','active')",[uid(10),uid(4)]);
  };
  async function terminationSetup(requestedRole: 'learner' | 'tutor') {
    await setup();
    await db.exec(`
      ALTER TABLE public.lessons ADD COLUMN confirmed_schedule_slot_id uuid;
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,status text,cancelled_at timestamptz,cancellation_reason text);
      ALTER TABLE tnm_private.class_terminations ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
        ADD COLUMN requested_by uuid, ADD COLUMN requested_role text, ADD COLUMN requested_at timestamptz,
        ADD COLUMN response_deadline timestamptz, ADD COLUMN responded_at timestamptz;
      ALTER TABLE tnm_private.class_appeal_cases ADD COLUMN affects_class_totals boolean, ADD COLUMN reopened_at timestamptz;
      CREATE TABLE tnm_private.class_appeal_decisions(case_id uuid,phase text,outcome text);
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY,lesson_id uuid,owner_user_id uuid,status text,sha256 text);
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql AS
        $$ SELECT current_setting('tnm.actor_user_id',true)='${uid(20)}' $$;
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz)
        LANGUAGE sql AS $$ SELECT '${uid(20)}'::uuid,'admin',now()+interval '1 day' WHERE $1='${uid(21)}' $$;
      INSERT INTO public.users VALUES ('${uid(20)}','admin','active');
      INSERT INTO public.confirmed_schedule_slots VALUES ('${uid(14)}','${uid(3)}','cancelled',now()-interval '3 days','class_terminated');
      INSERT INTO public.lessons(id,request_id,status,starts_at,confirmed_schedule_slot_id)
        VALUES ('${uid(11)}','${uid(3)}','cancelled',now()-interval '1 day','${uid(14)}');
      INSERT INTO public.lesson_cancellations(lesson_id,class_termination_id,cancelled_at,cancelled_by_role,cancellation_code,reason)
        VALUES ('${uid(11)}','${uid(13)}',now()-interval '3 days','system','system_cancelled','class_terminated');
      INSERT INTO tnm_private.lesson_evidence VALUES ('${uid(15)}','${uid(5)}','${uid(4)}','ready',repeat('a',64));
      INSERT INTO tnm_private.test_lesson_outcomes VALUES ('${uid(11)}','not_completed');
      INSERT INTO tnm_private.wallet_sandbox_operations(id,status) VALUES ('${uid(12)}','held');
      INSERT INTO tnm_private.request_tuition_allocations VALUES ('${uid(3)}','${uid(11)}','${uid(12)}',1);
      UPDATE tnm_private.request_tuition_reservations SET session_count=2,amount_minor=2;
    `);
    await db.query(`INSERT INTO tnm_private.class_terminations(request_id,id,effective_at,voluntary_cutoff,agreed,
      requested_by,requested_role,requested_at,response_deadline,responded_at) VALUES ($1,$2,now()-interval '3 days',
      now()-interval '1 day',false,$3,$4,now()-interval '4 days',now()-interval '3 days',now()-interval '84 hours')`,
    [uid(3),uid(13),requestedRole==='learner'?uid(4):uid(2),requestedRole]);
    // Load the exact audit, source proof and financial changes using this
    // fixture's explicit stubs for unrelated material and appeal workflows.
    await db.exec(between(termination, 'CREATE TABLE tnm_private.class_termination_financial_audits',
      'CREATE FUNCTION tnm_private.class_termination_appeal_evidence_scoped'));
    await db.exec(between(termination, 'CREATE FUNCTION pg_temp.extend_termination_contract',
      "SELECT pg_temp.extend_termination_contract('tnm_private.canonical_teaching_appeal_mutate"));
    await db.exec(between(termination, 'CREATE FUNCTION tnm_private.class_unilateral_termination_liable_role',
      "SELECT pg_temp.extend_termination_contract('tnm_private.class_material_obligations_ready"));
    await db.exec(between(termination, 'ALTER TABLE tnm_private.class_financial_settlements',
      "SELECT pg_temp.extend_termination_contract('tnm_private.class_payout_credit_sources"));
  }
  const postTermination = () => db.query<{ id: string | null }>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)]);
  const markCloseout = () => db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
  async function auditTermination(exempt: boolean, evidenceIds: string[] = []) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[uid(20)]);
    return db.query('SELECT tnm_private.class_unilateral_termination_audit($1,$2,$3,$4,$5,$6::uuid[])',
      [uid(20),uid(21),uid(3),exempt,'Administrator verified the termination facts',evidenceIds]);
  }
  it('keeps a real unilateral cancellation held without its admin audit', async () => {
    await terminationSetup('learner');
    await markCloseout();
    expect((await postTermination()).rows[0].id).toBeNull();
    expect((await db.query('SELECT * FROM public.ledger_entries')).rows).toEqual([]);
  });
  it.each([
    { role: 'learner', gross: '100', fee: '50', income: '50', refund: '80', learnerPenalty: '20', tutorPenalty: '0', credits: ['-2.00','0.20','0.50','0.50','0.80'] },
    { role: 'tutor', gross: '100', fee: '40', income: '40', refund: '100', learnerPenalty: '0', tutorPenalty: '20', credits: ['-2.00','0.20','0.40','0.40','1.00'] },
  ] as const)('posts the $role penalty from its own class escrow exactly once', async (item) => {
    await terminationSetup(item.role);
    await auditTermination(false);
    await markCloseout();
    const first = (await postTermination()).rows[0].id;
    expect(first).toBeTruthy();
    expect((await postTermination()).rows[0].id).toBe(first);
    expect((await db.query(`SELECT gross_hundredths::text gross,platform_fee_hundredths::text fee,tutor_income_hundredths::text income,
      learner_refund_hundredths::text refund,learner_termination_hundredths::text "learnerPenalty",tutor_termination_hundredths::text "tutorPenalty"
      FROM tnm_private.class_financial_settlements`)).rows[0]).toMatchObject({
        gross: item.gross, fee: item.fee, income: item.income, refund: item.refund,
        learnerPenalty: item.learnerPenalty, tutorPenalty: item.tutorPenalty,
      });
    const ledger = await db.query<{ amount: string }>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact');
    expect(ledger.rows.map(entry => entry.amount)).toEqual(item.credits);
  });
  it('honors an evidence-backed exemption and holds until an appeal reaches its final decision', async () => {
    await terminationSetup('learner');
    await auditTermination(true, [uid(15)]);
    await markCloseout();
    await db.query(`INSERT INTO tnm_private.class_appeal_cases (request_id,lesson_id,issue_kind,subject_id,
      responsible_account_id,responsible_role,id,affects_class_totals) VALUES ($1,$2,'termination',$3,$4,'learner',$5,true)`,
    [uid(3),uid(11),uid(13),uid(4),uid(16)]);
    await db.query("INSERT INTO tnm_private.class_appeal_decisions VALUES ($1,'initial','termination_chargeable')",[uid(16)]);
    expect((await postTermination()).rows[0].id).toBeNull();
    await db.query('UPDATE tnm_private.class_appeal_cases SET reopened_at=now(),finalized_at=now() WHERE id=$1',[uid(16)]);
    expect((await postTermination()).rows[0].id).toBeNull();
    await db.query("INSERT INTO tnm_private.class_appeal_decisions VALUES ($1,'final','termination_exempt')",[uid(16)]);
    expect((await postTermination()).rows[0].id).toBeTruthy();
    expect((await db.query<{ amount: string }>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact')).rows.map(x=>x.amount))
      .toEqual(['-2.00','0.50','0.50','1.00']);
  });
  it('records only eligible closeout once, with no runtime access to private writer', async () => {
    await setup(); await db.exec("UPDATE tnm_private.test_facts SET absence_state='pending',weight=NULL");
    expect((await db.query<{n:number}>('SELECT tnm_private.finalize_due_class_closeout_marker() n')).rows[0].n).toBe(0);
    await db.exec("UPDATE tnm_private.test_facts SET absence_state='clear',weight=0");
    expect((await db.query<{n:number}>('SELECT tnm_private.finalize_due_class_closeout_marker() n')).rows[0].n).toBe(1);
    expect((await db.query<{n:number}>('SELECT tnm_private.finalize_due_class_closeout_marker() n')).rows[0].n).toBe(0);
    expect((await db.query<{allowed:boolean}>("SELECT has_function_privilege('tnm_backend','tnm_private.class_settlement_post_clean(uuid)','EXECUTE') allowed")).rows[0].allowed).toBe(false);
    expect((await db.query<{allowed:boolean}>("SELECT has_function_privilege('tnm_backend','tnm_private.finalize_due_class_closeout_marker()','EXECUTE') allowed")).rows[0].allowed).toBe(true);
    for (const role of ['anon','authenticated','service_role','supabase_auth_admin']) {
      expect((await db.query<{allowed:boolean}>("SELECT has_function_privilege($1,'tnm_private.finalize_due_class_closeout_marker()','EXECUTE') allowed",[role])).rows[0].allowed).toBe(false);
    }
  });
  it('posts one balanced exact transaction and returns its id on replay', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    const first = (await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id;
    expect(first).toBeTruthy();
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBe(first);
    const amounts = await db.query<{amount:string}>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact');
    expect(amounts.rows.map(x=>x.amount)).toEqual(['-1.00','0.50','0.50']);
    expect((await db.query('SELECT * FROM tnm_private.class_financial_settlements')).rows).toHaveLength(1);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[uid(2)]);
    const summary=(await db.query<{data:Record<string,unknown>}>('SELECT tnm_private.class_settlement_earnings_summary($1) data',[uid(2)])).rows[0].data;
    expect(summary).toMatchObject({settledTeachingIncomeExact:'0.50',settledCompensationExact:'0.00',payoutEligibleExact:'0.00',payoutStatus:'pending_source_attribution'});
  });
  it('splits clean taught and final not-completed allocations between Tutor, fee and Learner', async () => {
    await setup();
    await db.query("INSERT INTO public.lessons VALUES ($1,$2,'scheduled',now()-interval '2 days')",[uid(11),uid(3)]);
    await db.query("INSERT INTO tnm_private.wallet_sandbox_operations(id,status) VALUES ($1,'held')",[uid(12)]);
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3,1)',[uid(3),uid(11),uid(12)]);
    await db.query("INSERT INTO tnm_private.test_lesson_outcomes VALUES ($1,'not_completed')",[uid(11)]);
    await db.query("INSERT INTO tnm_private.class_appeal_cases VALUES ($1,'teaching_outcome',now())",[uid(3)]);
    await db.exec('UPDATE tnm_private.request_tuition_reservations SET session_count=2,amount_minor=2');
    await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeTruthy();
    expect((await db.query<{amount:string}>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact')).rows.map(x=>x.amount)).toEqual(['-2.00','0.50','0.50','1.00']);
    expect((await db.query<{status:string}>('SELECT status FROM tnm_private.wallet_sandbox_operations ORDER BY status')).rows.map(x=>x.status)).toEqual(['refunded','settled']);
  });
  it('accepts valid absence cancellation through the lesson end without manufacturing a teaching outcome', async () => {
    await setup();
    await db.exec("UPDATE public.lessons SET status='cancelled',ends_at=starts_at+interval '1 hour'");
    await db.exec('UPDATE tnm_private.test_facts SET outcome=NULL');
    await db.query(`INSERT INTO tnm_private.lesson_absence_notices(id,lesson_id,cancellation_requested,actor_account_id,actor_role,reported_at,is_timely)
      SELECT $1,l.id,true,$2,'learner',l.ends_at,false FROM public.lessons l WHERE l.id=$3`,[uid(80),uid(4),uid(5)]);
    await db.query(`INSERT INTO public.lesson_cancellations(lesson_id,absence_notice_id,cancelled_at,cancelled_by_role,cancellation_code,reason)
      SELECT l.id,$1,l.ends_at+interval '1 microsecond','system','system_cancelled','absence_reported_late' FROM public.lessons l WHERE l.id=$2`,[uid(80),uid(5)]);
    const marker=async()=>(await db.query('SELECT tnm_private.finalize_due_class_closeout_marker() AS n')).rows;
    const post=async()=>(await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) AS id',[uid(3)])).rows[0].id;
    expect(await marker()).toEqual([{n:0}]);
    await db.exec("UPDATE public.lesson_cancellations SET cancelled_at=cancelled_at-interval '1 microsecond'; UPDATE tnm_private.lesson_absence_notices SET actor_role='tutor'");
    expect(await marker()).toEqual([{n:0}]);
    await db.exec("UPDATE tnm_private.lesson_absence_notices SET actor_role='learner'");
    expect(await marker()).toEqual([{n:1}]);
    expect(await post()).toBeNull();
    expect((await db.query('SELECT * FROM tnm_private.test_lesson_outcomes')).rows).toHaveLength(0);
  });

  it.each([null,'completed'])('refunds the full interrupted lesson with teaching result %s only after HOLD clears', async outcome => {
    await setup();
    await db.exec("UPDATE public.lessons SET status='cancelled',ends_at=starts_at+interval '1 hour'");
    await db.query(`INSERT INTO tnm_private.lesson_absence_notices(id,lesson_id,cancellation_requested,actor_account_id,actor_role,reported_at,is_timely)
      SELECT $1,l.id,true,$2,'learner',l.starts_at+interval '15 minutes',false FROM public.lessons l WHERE l.id=$3`,[uid(81),uid(4),uid(5)]);
    await db.query(`INSERT INTO public.lesson_cancellations(lesson_id,absence_notice_id,cancelled_at,cancelled_by_role,cancellation_code,reason)
      SELECT l.id,$1,l.starts_at+interval '15 minutes','system','system_cancelled','absence_reported_late' FROM public.lessons l WHERE l.id=$2`,[uid(81),uid(5)]);
    await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    const post=async()=>(await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) AS id',[uid(3)])).rows[0].id;
    await db.query("UPDATE tnm_private.test_facts SET outcome=$1,absence_state='pending',weight=NULL",[outcome]);
    expect(await post()).toBeNull();
    await db.exec("UPDATE tnm_private.test_facts SET absence_state='clear',weight=0,appeal_hold=true");
    expect(await post()).toBeNull();
    await db.exec("UPDATE tnm_private.test_facts SET appeal_hold=false");
    expect(await post()).toBeTruthy();
    expect((await db.query('SELECT amount_exact::text AS amount FROM public.ledger_entries ORDER BY amount_exact')).rows)
      .toEqual([{amount:'-1.00'},{amount:'1.00'}]);
    expect((await db.query('SELECT status FROM tnm_private.wallet_sandbox_operations')).rows).toEqual([{status:'refunded'}]);
    expect((await db.query('SELECT * FROM tnm_private.test_lesson_outcomes')).rows).toHaveLength(0);
  });
  it('posts weighted verified absence penalties and separate compensation after the fee base', async () => {
    await setup();
    for (let i=0;i<3;i++) {
      const lesson=uid(20+i), escrow=uid(30+i), weight=i===2?2:1;
      await db.query("INSERT INTO public.lessons VALUES ($1,$2,'scheduled',now()-interval '2 days')",[lesson,uid(3)]);
      await db.query("INSERT INTO tnm_private.wallet_sandbox_operations(id,status) VALUES ($1,'held')",[escrow]);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3,1)',[uid(3),lesson,escrow]);
      await db.query("INSERT INTO tnm_private.test_lesson_outcomes VALUES ($1,'not_completed')",[lesson]);
      await db.query("INSERT INTO tnm_private.test_liabilities VALUES ($1,'learner','verified',$2),($1,'tutor','verified',$2)",[lesson,weight]);
    }
    await db.exec('UPDATE tnm_private.request_tuition_reservations SET session_count=4,amount_minor=4');
    await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeTruthy();
    expect((await db.query<{amount:string}>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact')).rows.map(x=>x.amount)).toEqual(['-4.00','0.07','0.20','0.46','0.47','2.80']);
    expect((await db.query('SELECT gross_hundredths::text,tutor_absence_hundredths::text,learner_absence_hundredths::text,platform_fee_hundredths::text,tutor_income_hundredths::text,learner_refund_hundredths::text FROM tnm_private.class_financial_settlements')).rows).toEqual([{gross_hundredths:'100',tutor_absence_hundredths:'7',learner_absence_hundredths:'20',platform_fee_hundredths:'47',tutor_income_hundredths:'46',learner_refund_hundredths:'280'}]);
  });
  it('includes every verified absence beyond five in the same weighted penalty', async () => {
    await setup();
    for (let i=0;i<6;i++) {
      const lesson=uid(40+i), escrow=uid(50+i), weight=i===5?2:1;
      await db.query("INSERT INTO public.lessons VALUES ($1,$2,'scheduled',now()-interval '2 days')",[lesson,uid(3)]);
      await db.query("INSERT INTO tnm_private.wallet_sandbox_operations(id,status) VALUES ($1,'held')",[escrow]);
      await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3,1)',[uid(3),lesson,escrow]);
      await db.query("INSERT INTO tnm_private.test_lesson_outcomes VALUES ($1,'not_completed')",[lesson]);
      await db.query("INSERT INTO tnm_private.test_liabilities VALUES ($1,'learner','verified',$2)",[lesson,weight]);
    }
    await db.exec('UPDATE tnm_private.request_tuition_reservations SET session_count=7,amount_minor=7');
    await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeTruthy();
    expect((await db.query<{amount:string}>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact')).rows.map(x=>x.amount)).toEqual(['-7.00','0.50','0.50','1.75','4.25']);
  });
  it('holds on appeal and missing fee without writing a transaction', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.exec('UPDATE tnm_private.test_facts SET appeal_hold=true');
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    await db.exec('UPDATE tnm_private.test_facts SET appeal_hold=false; DELETE FROM tnm_private.class_fee_snapshots');
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    expect((await db.query('SELECT * FROM public.ledger_transactions')).rows).toHaveLength(0);
  });
  it('holds even finalized non-teaching cases until their decisions are integrated', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.query("INSERT INTO tnm_private.class_appeal_cases VALUES ($1,'absence',now())",[uid(3)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
  });
  it('accepts only the matching finalized absence verdict for the responsible party', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.query("INSERT INTO tnm_private.class_appeal_cases VALUES ($1,'absence',now(),$2,$2,'learner',$3)",[uid(3),uid(5),uid(4)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    await db.query("INSERT INTO tnm_private.test_absence_verdicts VALUES ($1,'learner',$2,now(),'not_verified')",[uid(5),uid(2)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    await db.query("INSERT INTO tnm_private.test_absence_verdicts VALUES ($1,'learner',$2,now(),'not_verified')",[uid(5),uid(4)]);
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeTruthy();
  });
  it('keeps an attendance HOLD until its matching case has a valid final verdict', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.query("INSERT INTO tnm_private.class_appeal_cases VALUES ($1,'attendance',now(),$2,$3,'tutor',$4,$5)",
      [uid(3),uid(5),uid(80),uid(2),uid(81)]);
    const post=async()=>(await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id;
    await db.query("INSERT INTO tnm_private.test_attendance_verdicts VALUES ($1,$2,now(),'rejected')",[uid(80),uid(82)]);
    expect(await post()).toBeNull();
    await db.query("INSERT INTO tnm_private.test_attendance_verdicts VALUES ($1,$2,now(),'rejected')",[uid(80),uid(81)]);
    expect(await post()).toBeTruthy();
  });
  it('blocks pending or effective termination, but not an expired never-effective request', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.query("INSERT INTO tnm_private.class_terminations VALUES ($1,NULL,now()+interval '1 hour',NULL)",[uid(3)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    await db.exec("UPDATE tnm_private.class_terminations SET voluntary_cutoff=now()-interval '1 hour',effective_at=now()-interval '2 hours'");
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    await db.exec('UPDATE tnm_private.class_terminations SET effective_at=NULL');
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeTruthy();
  });
  it('refunds a proven agreed future termination without inventing a teaching outcome', async () => {
    await setup();
    await db.query("INSERT INTO public.lessons VALUES ($1,$2,'cancelled',now()+interval '1 day')",[uid(13),uid(3)]);
    await db.query("INSERT INTO tnm_private.wallet_sandbox_operations(id,status) VALUES ($1,'held')",[uid(14)]);
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3,1)',[uid(3),uid(13),uid(14)]);
    await db.query("INSERT INTO tnm_private.test_lesson_outcomes VALUES ($1,'completed')",[uid(5)]);
    await db.exec('UPDATE tnm_private.test_facts SET outcome=NULL; UPDATE tnm_private.request_tuition_reservations SET session_count=2,amount_minor=2');
    await db.query("INSERT INTO tnm_private.class_terminations VALUES ($1,now()-interval '2 hours',now()-interval '1 hour',true)",[uid(3)]);
    await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    await db.query('INSERT INTO tnm_private.test_agreed_cancellations VALUES ($1)',[uid(13)]);
    expect((await db.query<{id:string}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeTruthy();
    expect((await db.query<{amount:string}>('SELECT amount_exact::text amount FROM public.ledger_entries ORDER BY amount_exact')).rows.map(x=>x.amount)).toEqual(['-2.00','0.50','0.50','1.00']);
    expect((await db.query<{status:string}>('SELECT status FROM tnm_private.wallet_sandbox_operations ORDER BY status')).rows.map(x=>x.status)).toEqual(['refunded','settled']);
  });
  it.each(['before closeout','after closeout'] as const)(
    'puts conflicting verified absence in Admin reconciliation %s and resumes only after correction', async phase => {
      await setup();
      await db.exec(`CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
        CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz)
        LANGUAGE sql AS $$ SELECT '${uid(20)}'::uuid,'admin',now()+interval '1 day' WHERE $1='${uid(21)}' $$;`);
      await db.query("INSERT INTO public.users VALUES ($1,'admin','active'),($2,'admin','suspended')",[uid(20),uid(22)]);
      await db.exec(migration('20261128005736_handle_due_class_settlement_sandbox.sql'));
      const conflicts = migration('20261128102100_route_class_absence_conflicts_to_reconciliation.sql');
      // This fixture supplies explicit liability states. The companion absence
      // fixture verifies the source query emits 'conflict' only for this case.
      await db.exec(between(conflicts,'ALTER TABLE tnm_private.class_settlement_worker_retries',
        "SELECT pg_temp.patch_class_reconciliation('tnm_private.class_absence_liability_rows"));
      await db.exec(between(conflicts,'CREATE FUNCTION tnm_private.class_verified_absence_conflicts','COMMIT;'));

      const beforeCloseout = phase === 'before closeout';
      if (!beforeCloseout) await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
      const mark = () => db.query('SELECT tnm_private.finalize_due_class_closeout_marker() AS count');
      const settle = () => db.query('SELECT * FROM tnm_private.try_settle_next_sandbox_class(NULL)');
      const advance = beforeCloseout ? mark : settle;
      await db.query("INSERT INTO tnm_private.test_liabilities VALUES ($1,'learner','conflict',NULL)",[uid(5)]);
      await db.exec('UPDATE tnm_private.test_facts SET appeal_hold=true');
      await advance();
      expect((await db.query('SELECT request_id FROM tnm_private.class_settlement_worker_retries')).rows).toEqual([]);
      await db.exec('UPDATE tnm_private.test_facts SET appeal_hold=false');
      await advance();
      await advance();

      await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[uid(20)]);
      expect((await db.query(`SELECT request_id,failure_count FROM tnm_private.admin_class_settlement_reconciliation(
        $1,$2,NULL,NULL,'desc',20,0)`,[uid(20),uid(21)])).rows).toEqual([{request_id:uid(3),failure_count:1}]);
      expect((await db.query(`SELECT metadata FROM public.audit_logs WHERE action='class.settlement.reconciliation_required'`)).rows)
        .toEqual([{ metadata:{ databaseCode:'TF018',reason:'verified_absence_conflicts_with_completed_teaching',lessonIds:[uid(5)] } }]);
      expect((await db.query('SELECT recipient_id FROM public.notifications')).rows).toEqual([{ recipient_id:uid(20) }]);
      expect((await db.query('SELECT * FROM public.ledger_transactions')).rows).toHaveLength(0);
      expect((await db.query('SELECT status,final_transaction_id FROM tnm_private.wallet_sandbox_operations')).rows)
        .toEqual([{status:'held',final_transaction_id:null}]);
      expect((await db.query('SELECT request_id FROM tnm_private.class_financial_closeouts')).rows).toHaveLength(beforeCloseout ? 0 : 1);

      await db.exec("UPDATE tnm_private.test_liabilities SET state='clear',weight=0");
      if (beforeCloseout) expect((await mark()).rows).toEqual([{count:1}]);
      else expect((await settle()).rows).toEqual([{request_id:uid(3),posted:true}]);
      expect((await db.query('SELECT request_id FROM tnm_private.class_settlement_worker_retries')).rows).toEqual([]);
    },
  );
  it('does not post before the closeout appeal window ends', async () => {
    await setup(); await db.query('INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,clock_timestamp())',[uid(3)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    expect((await db.query('SELECT * FROM public.ledger_transactions')).rows).toHaveLength(0);
  });
  it('does not expose class earnings to another account', async () => {
    await setup(); await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[uid(4)]);
    await expect(db.query('SELECT tnm_private.class_settlement_earnings_summary($1)',[uid(2)])).rejects.toMatchObject({code:'TF002'});
  });
  it('keeps allocations held if a required available account is frozen', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.query("UPDATE public.financial_accounts SET status='frozen' WHERE id=$1",[uid(8)]);
    expect((await db.query<{id:string|null}>('SELECT tnm_private.class_settlement_post_clean($1) id',[uid(3)])).rows[0].id).toBeNull();
    expect((await db.query('SELECT * FROM public.ledger_transactions')).rows).toHaveLength(0);
  });
  it('rolls back all ledger and allocation changes if posting fails', async () => {
    await setup(); await db.query("INSERT INTO tnm_private.class_financial_closeouts VALUES ($1,now()-interval '25 hours')",[uid(3)]);
    await db.exec("CREATE FUNCTION public.test_fail_post() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status='posted' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_fail_post BEFORE UPDATE ON public.ledger_transactions FOR EACH ROW EXECUTE FUNCTION public.test_fail_post(); SAVEPOINT before_post");
    await expect(db.query('SELECT tnm_private.class_settlement_post_clean($1)',[uid(3)])).rejects.toThrow('injected failure');
    await db.exec('ROLLBACK TO SAVEPOINT before_post');
    expect((await db.query('SELECT * FROM public.ledger_transactions')).rows).toHaveLength(0);
    expect((await db.query('SELECT * FROM public.ledger_entries')).rows).toHaveLength(0);
    expect((await db.query<{status:string;final_transaction_id:string|null}>('SELECT status,final_transaction_id FROM tnm_private.wallet_sandbox_operations')).rows).toEqual([{status:'held',final_transaction_id:null}]);
  });
  it('does not enable fractional postings for unrelated ledger types', async () => {
    await setup();
    const tx = (await db.query<{id:string}>("INSERT INTO public.ledger_transactions(transaction_type,currency,idempotency_key) VALUES ('deposit','VND','test-deposit') RETURNING id")).rows[0].id;
    await db.query('INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths) VALUES ($1,$2,0,-50),($1,$3,0,50)',[tx,uid(7),uid(8)]);
    await expect(db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1",[tx])).rejects.toThrow('does not support fractional entries');
    await db.exec('ROLLBACK; BEGIN');
  });
});
