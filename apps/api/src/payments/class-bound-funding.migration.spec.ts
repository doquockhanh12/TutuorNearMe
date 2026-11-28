import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../../../../supabase/migrations/20261127194744_canonical_bound_funding_evidence.sql', import.meta.url),'utf8');
const id = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
// Minimal SQL-domain fixture: real verifier, stub slot/deadline helpers and
// synthetic prior rows; not a real BIND, Staging proof, or concurrency test.
const schema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,tutor_id uuid,learner_id uuid,fee_per_session_minor bigint,currency text,source_type text,created_at timestamptz);
CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,bound_at timestamptz,final_transaction_id uuid,learner_id uuid,tutor_user_id uuid,fee_per_session_minor bigint,currency text,session_count integer,amount_minor bigint,slots_snapshot jsonb,expires_at timestamptz,created_at timestamptz,initial_transaction_id uuid);
CREATE TABLE public.request_schedule_slots(id uuid PRIMARY KEY,request_id uuid,status text,starts_at timestamptz,ends_at timestamptz);
CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,source_request_schedule_slot_id uuid,status text,learner_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,cancelled_at timestamptz);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,request_schedule_slot_id uuid,confirmed_schedule_slot_id uuid,learner_id uuid,tutor_id uuid,status text,starts_at timestamptz,ends_at timestamptz,fee_per_session_minor bigint,currency text);
CREATE TABLE public.lesson_cancellations(lesson_id uuid,absence_notice_id uuid,cancelled_at timestamptz,class_termination_id uuid);
CREATE TABLE tnm_private.lesson_absence_notices(id uuid,lesson_id uuid);
CREATE TABLE tnm_private.class_terminations(id uuid PRIMARY KEY,request_id uuid,effective_at timestamptz,
  agreed boolean,responded_at timestamptz,voluntary_cutoff timestamptz,response_deadline timestamptz);
CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid,lesson_id uuid PRIMARY KEY,escrow_id uuid UNIQUE,amount_minor bigint);
CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,lesson_id uuid,operation_id uuid,kind text,owner_user_id uuid,beneficiary_user_id uuid,amount_minor bigint,currency text,status text,initial_transaction_id uuid,final_transaction_id uuid);
CREATE TABLE tnm_private.direct_request_consents(request_id uuid,funding_requested_at timestamptz);
CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,transaction_type text,currency text,reference_type text,reference_id uuid,idempotency_key text,metadata jsonb);
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,owner_user_id uuid,account_type text,currency text);
CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_exact numeric,fraction_hundredths smallint);
CREATE TABLE public.lesson_materials(id uuid,lesson_id uuid,uploaded_by uuid,kind text,size_bytes integer,sha256 text,created_at timestamptz);
CREATE TABLE tnm_private.lesson_material_uploads(id uuid,lesson_id uuid,uploaded_by uuid,kind text,size_bytes integer,sha256 text,ready_at timestamptz);
CREATE FUNCTION tnm_private.class_material_obligation_state(uuid,timestamptz)
  RETURNS TABLE(lesson_id uuid,original_ordinal integer,obligation_state text) LANGUAGE sql STABLE
  AS $$ SELECT l.id, 1, 'deadline_elapsed_with_resolved_materials'::text FROM public.lessons l WHERE l.request_id=$1 $$;
CREATE FUNCTION tnm_private.request_tuition_slots(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '["slot-snapshot"]'::jsonb $$;
CREATE FUNCTION tnm_private.direct_request_funding_deadline(uuid) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT NULL::timestamptz $$;
`;
describe('canonical bound funding reconciliation SQL',()=>{
  let db:PGlite;
  beforeAll(async()=>{db=new PGlite();await db.exec(schema);await db.exec(source);},60000);
  beforeEach(async()=>{
    await db.exec('BEGIN');
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)',[id(1),id(2)]);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,'accepted',$2,$3,1,'VND','chat_offer',now()-interval '3 days')",[id(3),id(1),id(4)]);
    await db.query("INSERT INTO public.request_schedule_slots VALUES ($1,$2,'confirmed',now()-interval '1 day',now()-interval '1 day'+interval '1 hour')",[id(5),id(3)]);
    await db.query("INSERT INTO public.confirmed_schedule_slots SELECT $1,$2,$3,'confirmed',$4,$5,starts_at,ends_at,NULL FROM public.request_schedule_slots WHERE id=$3",[id(6),id(3),id(5),id(4),id(1)]);
    await db.query("INSERT INTO public.lessons SELECT $1,$2,$3,$4,$5,$6,'scheduled',starts_at,ends_at,1,'VND' FROM public.request_schedule_slots WHERE id=$3",[id(7),id(3),id(5),id(6),id(4),id(1)]);
    await db.query("INSERT INTO public.ledger_transactions VALUES ($1,'posted','escrow_hold','VND','wallet_staging_sandbox',$2::uuid,'request-tuition-v1:hold:' || $2::uuid::text,'{\"namespace\":\"wallet-staging-v1\",\"sandbox\":true}')",[id(8),id(3)]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations SELECT $1,'bound',now(),NULL,$2,$3,1,'VND',1,1,'[\"slot-snapshot\"]',starts_at,now()-interval '2 days',$4 FROM public.request_schedule_slots WHERE id=$5",[id(3),id(4),id(2),id(8),id(5)]);
    await db.query("INSERT INTO public.financial_accounts VALUES ($1,$2,'user_available','VND'),($3,NULL,'escrow_liability','VND')",[id(9),id(4),id(10)]);
    await db.query('INSERT INTO public.ledger_entries VALUES ($1,$2,-1,0),($1,$3,1,0)',[id(8),id(9),id(10)]);
    await db.query("INSERT INTO tnm_private.wallet_sandbox_operations VALUES ($1,$2,$2,'escrow',$3,$4,1,'VND','held',$5,NULL)",[id(11),id(7),id(4),id(2),id(8)]);
    await db.query('INSERT INTO tnm_private.request_tuition_allocations VALUES ($1,$2,$3,1)',[id(3),id(7),id(11)]);
  });
  afterEach(async()=>{await db.exec('ROLLBACK');});
  afterAll(async()=>{await db?.close();});
  const valid = async() => (await db.query<{ok:boolean}>('SELECT tnm_private.canonical_bound_funding_valid($1) ok',[id(3)])).rows[0].ok;
  it('accepts the exact retained hold without consulting a mutable listing price',async()=>{expect(await valid()).toBe(true);});
  it('fails closed on altered beneficiary, schedule, source and fractional hold',async()=>{
    await db.exec("UPDATE tnm_private.wallet_sandbox_operations SET beneficiary_user_id='00000000-0000-4000-8000-000000000099'");expect(await valid()).toBe(false);
    await db.query('UPDATE tnm_private.wallet_sandbox_operations SET beneficiary_user_id=$1',[id(2)]);
    await db.exec("UPDATE public.lessons SET ends_at=ends_at+interval '1 minute'");expect(await valid()).toBe(false);
    await db.exec("UPDATE public.lessons SET ends_at=ends_at-interval '1 minute'; UPDATE public.ledger_transactions SET reference_type='other'");expect(await valid()).toBe(false);
    await db.exec("UPDATE public.ledger_transactions SET reference_type='wallet_staging_sandbox'; UPDATE public.ledger_entries SET fraction_hundredths=1 WHERE amount_exact=1");expect(await valid()).toBe(false);
  });
  it('accepts only an authorized linked future cancellation of an original slot',async()=>{
    await db.exec("UPDATE public.confirmed_schedule_slots SET status='cancelled',cancelled_at=starts_at-interval '1 day'; UPDATE public.lessons SET status='cancelled'");
    expect(await valid()).toBe(false);
    await db.query('INSERT INTO tnm_private.lesson_absence_notices VALUES ($1,$2)',[id(12),id(7)]);
    await db.query("INSERT INTO public.lesson_cancellations SELECT $1,$2,starts_at-interval '1 day',NULL FROM public.lessons WHERE id=$1",[id(7),id(12)]);
    expect(await valid()).toBe(true);
  });
  it('requires matching contract, effective time and slot release for a termination',async()=>{
    await db.exec("UPDATE public.confirmed_schedule_slots SET status='cancelled',cancelled_at=starts_at-interval '1 day'; UPDATE public.lessons SET status='cancelled'");
    await db.query("INSERT INTO public.lesson_cancellations SELECT $1,NULL,starts_at-interval '1 day',$2 FROM public.lessons WHERE id=$1",[id(7),id(12)]);
    await db.query("INSERT INTO tnm_private.class_terminations SELECT $1,$2,cancelled_at,true,cancelled_at,starts_at,starts_at FROM public.confirmed_schedule_slots",[id(12),id(99)]);
    expect(await valid()).toBe(false);
    await db.query("UPDATE tnm_private.class_terminations SET request_id=$1",[id(3)]);
    expect(await valid()).toBe(true);
    const approved = async() => (await db.query<{ok:boolean}>(
      'SELECT tnm_private.class_agreed_termination_cancelled_lesson($1,$2) ok', [id(3),id(7)],
    )).rows[0].ok;
    expect(await approved()).toBe(true);
    const materialAuditReady = async() => (await db.query<{ok:boolean}>(
      'SELECT tnm_private.class_material_obligations_ready($1,now()) ok', [id(3)],
    )).rows[0].ok;
    expect(await materialAuditReady()).toBe(true);
    await db.exec("UPDATE tnm_private.class_terminations SET agreed=false");
    expect(await approved()).toBe(false);
    expect(await materialAuditReady()).toBe(false);
    await db.exec("UPDATE public.confirmed_schedule_slots SET cancelled_at=cancelled_at+interval '1 second'");
    expect(await valid()).toBe(false);
  });
});
