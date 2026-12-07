import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { ConfigService } from '@nestjs/config';
import { AccountSessionService, type AccountSessionResult } from './account-session.service.js';
import { hashAccountPassword } from './account-password.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (file: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const registry = sql('20261011055444_auth01_session_revocation.sql');
const foundation = sql('20261111105513_auth_v5_account_identity_credentials_sessions.sql');
const runtime = sql('20261112055342_auth_v5_runtime_identity_flows.sql');
const limited = sql('20261129115000_auth_v5_discipline_limited_sessions.sql');
const legacyScope = sql('20261129124000_prove_legacy_class_finality_for_auth.sql');
const legacyAdmin = sql('20261016204438_super_admin_direct_registration_v1.sql');
const adminManagement = sql('20261016184951_super_admin_management_v1.sql');
const fakeBcrypt = '$2b$04$' + 'a'.repeat(53);
const fakeScrypt = '$tnm$scrypt$v1$n=131072,r=8,p=1$' + 'A'.repeat(43) + '$' + 'A'.repeat(86);
let sequence = 100;
const digest = () => (++sequence).toString(16).padStart(64, '0');

describe('Auth V5 runtime on embedded PostgreSQL (not Cloud or concurrency E2E)', () => {
  let db: PGlite;
  const legacyUid = randomUUID(), legacyAccount = randomUUID();
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE ROLE supabase_auth_admin;CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text,email_confirmed_at timestamptz,
        phone text,phone_confirmed_at timestamptz,encrypted_password text,is_anonymous boolean NOT NULL DEFAULT false);
      CREATE UNIQUE INDEX auth_email_unique ON auth.users(lower(email));CREATE UNIQUE INDEX auth_phone_unique ON auth.users(phone);
      CREATE TABLE auth.identities(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),provider text);
      CREATE TABLE public.users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid UNIQUE REFERENCES auth.users(id),
        role varchar(20) NOT NULL,status text NOT NULL DEFAULT 'active',username text UNIQUE,full_name text,display_name text,
        email text,email_verified_at timestamptz,phone_e164 text,phone_verified_at timestamptz,
        legal_name text,date_of_birth date,identity_verification_status text DEFAULT 'unverified',identity_verified_at timestamptz);
      CREATE UNIQUE INDEX users_email_ci_uq ON public.users(lower(email));CREATE UNIQUE INDEX users_phone_uq ON public.users(phone_e164);
      CREATE TABLE public.learner_profiles(user_id uuid PRIMARY KEY REFERENCES public.users(id));
      CREATE TABLE public.tutor_profiles(user_id uuid PRIMARY KEY REFERENCES public.users(id),id uuid UNIQUE DEFAULT gen_random_uuid());
      CREATE TABLE public.audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_user_id uuid REFERENCES public.users(id),
        action text,entity_type text,entity_id uuid,after_data jsonb,metadata jsonb,created_at timestamptz DEFAULT now());
      CREATE TABLE public.user_identity_fingerprints(document_number_hash bytea PRIMARY KEY,user_id uuid REFERENCES public.users(id));
      CREATE TABLE public.user_identity_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES public.users(id),
        document_number_hash bytea,verification_status text DEFAULT 'pending');
      CREATE UNIQUE INDEX user_identity_documents_number_hash_uq ON public.user_identity_documents(document_number_hash)
        WHERE document_number_hash IS NOT NULL AND verification_status IN ('pending','verified');
      CREATE FUNCTION public.guard_identity_fingerprint_owner_v3() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW;END$$;
      CREATE TRIGGER fingerprint_guard BEFORE INSERT OR UPDATE ON public.user_identity_documents
        FOR EACH ROW EXECUTE FUNCTION public.guard_identity_fingerprint_owner_v3();`);
    await db.exec(registry);
    const start=adminManagement.indexOf('CREATE OR REPLACE FUNCTION tnm_private.assert_super_admin_actor');
    const end=adminManagement.indexOf('-- One atomic status transition',start);
    await db.exec(adminManagement.slice(start,end));
    await db.exec(`CREATE FUNCTION tnm_private.super_admin_create_invited(uuid,uuid,text,text) RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Obsolete fixture';END$$;`);
    await db.exec(legacyAdmin);
    await db.query(`INSERT INTO auth.users(id,email,email_confirmed_at,encrypted_password) VALUES($1,'legacy-v5@example.test',now(),$2)`, [legacyUid, fakeBcrypt]);
    await db.query(`INSERT INTO public.users(id,auth_user_id,role,email) VALUES($1,$2,'learner','legacy-v5@example.test')`, [legacyAccount, legacyUid]);
    await db.exec(foundation);
    await db.exec(runtime);
    await db.exec(`
      CREATE TABLE public.account_restrictions(id uuid PRIMARY KEY,user_id uuid,restriction_type text,reason text,
        starts_at timestamptz,ends_at timestamptz,lifted_at timestamptz);
      CREATE TABLE public.account_warnings(id uuid PRIMARY KEY,user_id uuid,reason text,issued_at timestamptz,revoked_at timestamptz);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text,learner_id uuid,tutor_id uuid,
        accepted_at timestamptz,currency text DEFAULT 'VND',fee_per_session_minor bigint);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,status text,posted_at timestamptz,transaction_type text,
        reference_type text,reference_id uuid,currency text DEFAULT 'VND',idempotency_key text);
      CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,account_type text,owner_user_id uuid,currency text DEFAULT 'VND');
      CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_exact numeric,fraction_hundredths smallint DEFAULT 0);
      CREATE TABLE public.request_schedule_slots(id uuid PRIMARY KEY,request_id uuid,starts_at timestamptz,ends_at timestamptz);
      CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,source_request_schedule_slot_id uuid UNIQUE,
        learner_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,status text,cancelled_at timestamptz);
      CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,request_schedule_slot_id uuid,
        confirmed_schedule_slot_id uuid UNIQUE,learner_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,
        currency text DEFAULT 'VND',fee_per_session_minor bigint,status text,completed_at timestamptz);
      CREATE TABLE public.escrows(id uuid PRIMARY KEY,request_id uuid);
      CREATE TABLE public.escrow_allocations(id uuid PRIMARY KEY,lesson_id uuid);
      CREATE TABLE public.lesson_cancellations(lesson_id uuid PRIMARY KEY,policy_version_id uuid,cancelled_at timestamptz,
        refund_amount_minor bigint,tutor_compensation_minor bigint);
      CREATE TABLE public.issues(id uuid PRIMARY KEY,request_id uuid,lesson_id uuid,status text);
      CREATE TABLE public.appeals(id uuid PRIMARY KEY,issue_id uuid,status text);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid,lesson_id uuid);
      CREATE TABLE tnm_private.class_teaching_closeouts(request_id uuid PRIMARY KEY,teaching_ended_at timestamptz,dispute_deadline_at timestamptz);
      CREATE TABLE tnm_private.class_settlement_worker_retries(request_id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,lesson_id uuid UNIQUE,kind text,currency text,
        owner_user_id uuid,beneficiary_user_id uuid,amount_minor bigint,status text,initial_transaction_id uuid,final_transaction_id uuid);
      CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY,tutor_user_id uuid,status text);
      CREATE TABLE tnm_private.lesson_completion_assessments(lesson_id uuid PRIMARY KEY,learner_user_id uuid,decision text);
      CREATE TABLE tnm_private.lesson_disputes(id uuid PRIMARY KEY,lesson_id uuid UNIQUE,status text);
      CREATE TABLE tnm_private.lesson_dispute_decisions(dispute_id uuid PRIMARY KEY,outcome text);
      CREATE TABLE tnm_private.class_appeal_cases(id uuid PRIMARY KEY,request_id uuid,finalized_at timestamptz);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY,tutor_user_id uuid,ledger_transaction_id uuid);
      CREATE TABLE tnm_private.class_absence_restriction_refs(account_id uuid,account_role text,accepting_restriction_id uuid,lifted_at timestamptz);
      CREATE TABLE tnm_private.class_termination_discipline_refs(account_id uuid,account_role text,accepting_id uuid);
    `);
    await db.exec(limited);
    await db.exec(legacyScope);
  }, 60000);
  afterAll(async () => { await db?.close(); });
  async function query<T = Record<string, unknown>>(statement: string, values: unknown[] = []) {
    return (await db.query<T>(statement, values)).rows;
  }
  async function rpc<T = any>(name: string, args: unknown[]) {
    await db.exec('SET ROLE tnm_backend');
    try { return (await query<{ result: T }>(`SELECT tnm_private.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) AS result`, args))[0].result; }
    finally { await db.exec('RESET ROLE'); }
  }
  async function newIdentity(verifiedPhone = true) {
    const uid = randomUUID(), email = `${uid}@example.test`, phone = `1202555${String(++sequence).padStart(4, '0')}`;
    await db.query(`INSERT INTO auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at) VALUES($1,$2,now(),$3,CASE WHEN $4 THEN now() END)`, [uid, email, phone, verifiedPhone]);
    return { uid, email, phone };
  }
  async function account(shared?: Awaited<ReturnType<typeof newIdentity>>, role = 'learner') {
    const identity = shared ?? await newIdentity();
    const prior = await query<{ id: string; grant: string }>(`SELECT u.id,g.id AS grant FROM public.users u JOIN tnm_private.account_login_grants g ON g.account_id=u.id
      WHERE u.auth_user_id=$1 AND g.method='email_password' AND g.enabled LIMIT 1`, [identity.uid]);
    const source = prior.length ? (await open(prior[0])).sessionId : null;
    const result = await rpc<{ id: string; role: string }>('auth_v5_provision', [identity.uid, role, 'email_password', null, fakeScrypt, randomUUID(), source]);
    const grants = await query<{ id: string }>(`SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1 AND method='email_password'`, [result.id]);
    return { ...identity, id: result.id, role, grant: grants[0].id };
  }
  async function open(a: { id: string; grant: string }, grant = a.grant, refreshHash = digest()) {
    const state = (await query<{ credential_revision: number; revision: number }>(`SELECT s.credential_revision,g.revision FROM tnm_private.account_auth_state s
      JOIN tnm_private.account_login_grants g ON g.account_id=s.account_id WHERE s.account_id=$1 AND g.id=$2`, [a.id, grant]))[0];
    return rpc<{ sessionId: string; context: string; accessScope: 'business'|'limited'|'onboarding' }>('auth_v5_session_open', [a.id, grant, String(state.credential_revision), String(state.revision), randomUUID(), randomUUID(), refreshHash, null]);
  }
  async function lookup(sid: string) {
    await db.exec('SET ROLE tnm_backend');
    try { return await query('SELECT * FROM tnm_private.auth_v5_session_lookup($1)', [sid]); }
    finally { await db.exec('RESET ROLE'); }
  }
  async function flow(accountId: string | null = null, sid: string | null = null, kind = 'signup') {
    const id = randomUUID(), proof = digest(), operation = digest();
    const row = await rpc('auth_v5_flow_create', [id, kind, proof, operation, 'encrypted-payload-fixture'.repeat(3), accountId, sid]);
    return { id, proof, operation, row };
  }
  it('applies both migrations without changing legacy account ownership and grants', async () => {
    expect(await query('SELECT id,auth_user_id FROM public.users WHERE id=$1', [legacyAccount])).toEqual([{ id: legacyAccount, auth_user_id: legacyUid }]);
    const state = await query('SELECT legacy_phone_exempt FROM tnm_private.account_auth_state WHERE account_id=$1', [legacyAccount]);
    expect(state).toEqual([{ legacy_phone_exempt: true }]);
    expect(await query(`SELECT account_id FROM tnm_private.auth_v5_recovery_target('email','legacy-v5@example.test','learner')`)).toEqual([{ account_id: legacyAccount }]);
  });
  it('requires the complete authoritative legacy Lesson and posted Ledger set before revoking a disciplined business session', async () => {
    const learner=await account(), tutor=await account(undefined,'tutor');
    const [{id:tutorId}]=await query<{id:string}>('SELECT id FROM public.tutor_profiles WHERE user_id=$1',[tutor.id]);
    const request=randomUUID(), restriction=randomUUID(), caseId=randomUUID();
    const learnerFunds=randomUUID(), tutorFunds=randomUUID(), escrowFunds=randomUUID();
    const schedule=Array.from({length:2}, () => ({
      original:randomUUID(), confirmed:randomUUID(), lesson:randomUUID(),
      operation:randomUUID(), hold:randomUUID(), final:randomUUID(),
    }));
    const [taught,cancelled]=schedule;
    const business=await open(learner);
    const other=await open(tutor);
    const businessScope=async() => expect(await rpc('auth_v5_session_access_scope',[business.sessionId])).toBe('business');
    await query(`INSERT INTO public.tutoring_requests VALUES($1,'accepted',$2,$3,'2020-01-01T08:00Z','VND',40000)`,
      [request,learner.id,tutorId]);
    await query(`INSERT INTO public.account_restrictions VALUES($1,$2,'cannot_accept_classes',
      'Verified absence discipline',now()-interval '1 day',NULL,NULL)`,[restriction,learner.id]);
    await query('INSERT INTO tnm_private.class_absence_restriction_refs VALUES($1,$2,$3,NULL)',[learner.id,'learner',restriction]);
    await query(`INSERT INTO tnm_private.class_teaching_closeouts VALUES($1,'2020-01-04T09:00Z','2020-01-05T09:00Z')`,[request]);
    await query(`INSERT INTO public.financial_accounts(id,account_type,owner_user_id) VALUES
      ($1,'user_available',$2),($3,'user_available',$4),($5,'escrow_liability',NULL)`,
      [learnerFunds,learner.id,tutorFunds,tutor.id,escrowFunds]);
    await businessScope();

    const seedSchedule=async (item: typeof taught, start: string, end: string, cancellation: string|null) => {
      await query('INSERT INTO public.request_schedule_slots VALUES($1,$2,$3,$4)',[item.original,request,start,end]);
      await query('INSERT INTO public.confirmed_schedule_slots VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [item.confirmed,request,item.original,learner.id,tutorId,start,end,cancellation?'cancelled':'confirmed',cancellation]);
    };
    const seedLesson=async (item: typeof taught, start: string, end: string, completed: boolean) => {
      await query("INSERT INTO public.lessons VALUES($1,$2,$3,$4,$5,$6,$7,$8,'VND',40000,$9,$10)",
        [item.lesson,request,item.original,item.confirmed,learner.id,tutorId,start,end,completed?'completed':'cancelled',completed?end:null]);
      await query("INSERT INTO tnm_private.wallet_sandbox_operations VALUES($1,$2,'escrow','VND',$3,$4,40000,'held',$5,NULL)",
        [item.operation,item.lesson,learner.id,tutor.id,item.hold]);
      await query(`INSERT INTO public.ledger_transactions VALUES
        ($1,'posted','2020-01-01T08:01Z','escrow_hold','wallet_staging_sandbox',$2,'VND',$3)`,
        [item.hold,item.operation,'wallet-stage-v1:hold:'+item.operation]);
      await query('INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_exact) VALUES($1,$2,-40000),($1,$3,40000)',
        [item.hold,learnerFunds,escrowFunds]);
    };
    const postFinal=async (item: typeof taught, refund: boolean, recordedReference = item.operation) => {
      await query(`INSERT INTO public.ledger_transactions VALUES
        ($1,'posted','2020-01-05T09:01Z',$2,'wallet_staging_sandbox',$3,'VND',$4)`,
        [item.final,refund?'refund':'lesson_settlement',recordedReference,'lesson-evidence-v1:final:'+item.operation]);
      await query('INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_exact) VALUES($1,$2,-40000),($1,$3,40000)',
        [item.final,escrowFunds,refund?learnerFunds:tutorFunds]);
      await query('UPDATE tnm_private.wallet_sandbox_operations SET status=$1,final_transaction_id=$2 WHERE id=$3',
        [refund?'refunded':'settled',item.final,item.operation]);
    };

    await seedSchedule(taught,'2020-01-04T08:00Z','2020-01-04T09:00Z',null);
    await seedSchedule(cancelled,'2020-01-11T08:00Z','2020-01-11T09:00Z','2020-01-04T08:30Z');
    await seedLesson(taught,'2020-01-04T08:00Z','2020-01-04T09:00Z',true);
    await query("INSERT INTO tnm_private.lesson_completions VALUES($1,$2,'completion_confirmed')",[taught.lesson,tutor.id]);
    await query("INSERT INTO tnm_private.lesson_completion_assessments VALUES($1,$2,'approve')",[taught.lesson,learner.id]);
    await postFinal(taught,false);
    await businessScope(); // One obligation is absent from the Lesson table.
    await seedLesson(cancelled,'2020-01-11T08:00Z','2020-01-11T09:00Z',false);
    await query("INSERT INTO public.lesson_cancellations VALUES($1,$2,'2020-01-04T08:30Z',40000,0)",[cancelled.lesson,randomUUID()]);
    await businessScope(); // There is a held operation and no final pointer.

    await postFinal(cancelled,true,randomUUID());
    await businessScope(); // A posted refund on a different reference does not count.
    await query('INSERT INTO tnm_private.class_appeal_cases VALUES($1,$2,NULL)',[caseId,request]);
    await query('UPDATE public.ledger_transactions SET reference_id=$1 WHERE id=$2',[cancelled.operation,cancelled.final]);
    await businessScope(); // Correct postings still cannot settle an open canonical case.
    const dispute=randomUUID(), issue=randomUUID(), appeal=randomUUID();
    await query("INSERT INTO tnm_private.lesson_disputes VALUES($1,$2,'open')",[dispute,taught.lesson]);
    await query("INSERT INTO public.issues VALUES($1,NULL,$2,'resolved')",[issue,taught.lesson]);
    await query("INSERT INTO public.appeals VALUES($1,$2,'pending')",[appeal,issue]);
    await query('UPDATE tnm_private.class_appeal_cases SET finalized_at=clock_timestamp() WHERE id=$1',[caseId]);
    await businessScope();
    await query("UPDATE tnm_private.lesson_disputes SET status='release' WHERE id=$1",[dispute]);
    await businessScope(); // An unresolved old appeal also blocks.

    await query('INSERT INTO tnm_private.request_tuition_reservations VALUES($1)',[request]);
    await query("UPDATE public.appeals SET status='resolved' WHERE id=$1",[appeal]);
    await businessScope(); // A canonical reservation must use its canonical final record.
    await query('DELETE FROM tnm_private.request_tuition_reservations WHERE request_id=$1',[request]);
    await query('INSERT INTO tnm_private.class_settlement_worker_retries VALUES($1)',[request]);
    await businessScope();
    await query('DELETE FROM tnm_private.class_settlement_worker_retries WHERE request_id=$1',[request]);
    await query('UPDATE public.ledger_entries SET amount_exact=amount_exact+1 WHERE transaction_id=$1 AND financial_account_id=$2',
      [cancelled.final,learnerFunds]);
    await businessScope(); // A malformed amount is never repaired or reclassified.
    await query('UPDATE public.ledger_entries SET amount_exact=40000 WHERE transaction_id=$1 AND financial_account_id=$2',
      [cancelled.final,learnerFunds]);
    await query("UPDATE public.appeals SET status='pending' WHERE id=$1",[appeal]);
    await businessScope();
    await query("UPDATE public.appeals SET status='resolved' WHERE id=$1",[appeal]);
    expect(await lookup(business.sessionId)).toEqual([]);
    expect((await query<{revoked:boolean}>('SELECT revoked_at IS NOT NULL AS revoked FROM public.app_session_bindings WHERE session_id=$1',
      [business.sessionId]))[0]).toEqual({revoked:true});
    expect((await open(learner)).accessScope).toBe('limited');
    expect(await rpc('auth_v5_session_access_scope',[other.sessionId])).toBe('business');
    await expect(rpc('auth_v5_legacy_class_posted',[request,new Date().toISOString()])).rejects.toMatchObject({code:'42501'});
  });
  it('revokes just the disciplined account after posted Ledger and case finality, with scope-safe reauth', async()=>{
    const learner=await account(), sibling=await account(learner,'tutor'), counterpart=await account(undefined,'tutor');
    const [{id:tutorId}]=await query<{id:string}>('SELECT id FROM public.tutor_profiles WHERE user_id=$1',[counterpart.id]);
    const firstRefresh=digest();
    const business=await open(learner,learner.grant,firstRefresh), unaffected=await open(sibling);
    const request=randomUUID(), restriction=randomUUID(), transaction=randomUUID(), appeal=randomUUID();
    await query("INSERT INTO public.tutoring_requests VALUES($1,'accepted',$2,$3)",[request,learner.id,tutorId]);
    await query(`INSERT INTO public.account_restrictions VALUES($1,$2,'cannot_accept_classes',
      'Verified absence discipline',now()-interval '1 day',NULL,NULL)`,[restriction,learner.id]);
    await query('INSERT INTO tnm_private.class_absence_restriction_refs VALUES($1,$2,$3,NULL)',[learner.id,'learner',restriction]);
    expect(await rpc('auth_v5_session_access_scope',[business.sessionId])).toBe('business');
    expect((await open(learner)).accessScope).toBe('business');
    await query('INSERT INTO tnm_private.class_appeal_cases VALUES($1,$2,NULL)',[appeal,request]);
    await query(`INSERT INTO public.ledger_transactions
      VALUES($1,'posted',clock_timestamp(),'class_settlement','class_financial_closeout',$2)`,[transaction,request]);
    await query('INSERT INTO tnm_private.class_financial_settlements VALUES($1,$2,$3)',[request,counterpart.id,transaction]);
    expect(await rpc('auth_v5_session_access_scope',[business.sessionId])).toBe('business');
    await query('UPDATE tnm_private.class_appeal_cases SET finalized_at=clock_timestamp() WHERE id=$1',[appeal]);
    expect(await lookup(business.sessionId)).toEqual([]);
    expect(await rpc('auth_v5_session_access_scope',[unaffected.sessionId])).toBe('business');
    expect(await rpc('auth_v5_session_access_scope',[business.sessionId])).toBeNull();
    const limitedRefresh=digest();
    const newSignIn=await open(learner,learner.grant,limitedRefresh);
    expect(newSignIn.accessScope).toBe('limited');
    expect(await rpc('auth_v5_session_access_scope',[newSignIn.sessionId])).toBe('limited');
    expect(await rpc('auth_v5_account_discipline_history',[sibling.id,newSignIn.sessionId])).toBeNull();
    expect(await rpc('auth_v5_account_discipline_history',[learner.id,newSignIn.sessionId]))
      .toMatchObject({restrictions:[{id:restriction}],warnings:[]});
    const nextRefresh=digest();
    await expect(rpc('auth_v5_session_refresh',[business.sessionId,randomUUID(),firstRefresh,digest(),'c'.repeat(80)]))
      .rejects.toMatchObject({code:'TA001'});
    expect(await rpc('auth_v5_session_refresh',[newSignIn.sessionId,randomUUID(),limitedRefresh,nextRefresh,'c'.repeat(80)]))
      .toMatchObject({ciphertext:'c'.repeat(80)});
    expect(await rpc('auth_v5_session_access_scope',[newSignIn.sessionId])).toBe('limited');
    await expect(query(`UPDATE tnm_private.account_session_contexts SET access_scope='business',
      refresh_revision=refresh_revision+1 WHERE session_id=$1`,[newSignIn.sessionId])).rejects.toMatchObject({code:'23514'});

    const switchRole=async(source:string,target:typeof learner)=>{
      const [state]=await query<{c:string;g:string}>(`
        SELECT s.credential_revision::text c,g.revision::text g FROM tnm_private.account_auth_state s
        JOIN tnm_private.account_login_grants g ON g.account_id=s.account_id WHERE s.account_id=$1 AND g.id=$2
      `,[target.id,target.grant]);
      return rpc('auth_v5_session_switch',[source,target.id,target.grant,state.c,state.g,randomUUID(),randomUUID(),digest(),null]);
    };
    await expect(switchRole(newSignIn.sessionId,sibling)).rejects.toMatchObject({code:'TA001'});
    await expect(switchRole(unaffected.sessionId,learner)).rejects.toMatchObject({code:'TA001'});

    await query('UPDATE public.account_restrictions SET lifted_at=clock_timestamp() WHERE id=$1',[restriction]);
    expect(await lookup(newSignIn.sessionId)).toEqual([]);
    await expect(rpc('auth_v5_session_refresh',[newSignIn.sessionId,randomUUID(),nextRefresh,digest(),'c'.repeat(80)]))
      .rejects.toMatchObject({code:'TA001'});
    expect(await lookup(business.sessionId)).toEqual([]);
    expect((await open(learner)).accessScope).toBe('business');
    expect(await rpc('auth_v5_session_access_scope',[unaffected.sessionId])).toBe('business');
  });
  it('does not escalate ordinary admission restrictions to limited sessions and mints time-bounded formal ones',async()=>{
    const role=await account(), temporary=randomUUID(), formal=randomUUID();
    const watch=await open(role);
    await query(`INSERT INTO public.account_restrictions VALUES
      ($1,$2,'cannot_accept_classes','Temporary admission restriction',now()-interval '1 day',NULL,NULL),
      ($3,$2,'cannot_accept_classes','Verified termination discipline',now()-interval '1 day',now()+interval '1 hour',NULL)`,
      [temporary,role.id,formal]);
    expect(await rpc('auth_v5_session_access_scope',[watch.sessionId])).toBe('business');
    await query('INSERT INTO tnm_private.class_termination_discipline_refs VALUES($1,$2,$3)',[role.id,'learner',formal]);
    expect(await lookup(watch.sessionId)).toEqual([]);
    const fresh=await open(role);
    expect(fresh.accessScope).toBe('limited');
    expect(await query(`
      SELECT c.expires_at=a.ends_at exact FROM tnm_private.account_session_contexts c
      JOIN public.account_restrictions a ON a.id=$2 WHERE c.session_id=$1
    `,[fresh.sessionId,formal])).toEqual([{exact:true}]);
  });
  it('preserves trusted Super Admin enrollment and gives only that new Admin an email grant without requiring phone', async()=>{
    const actorUid=randomUUID(),actorId=randomUUID(),adminUid=randomUUID(),email=`${adminUid}@example.test`;
    await db.query(`INSERT INTO auth.users(id,email,email_confirmed_at,encrypted_password) VALUES($1,$2,now(),$3),($4,$5,now(),$3)`,[actorUid,`${actorUid}@example.test`,fakeBcrypt,adminUid,email]);
    await db.query(`INSERT INTO public.users(id,auth_user_id,role) VALUES($1,$2,'super_admin')`,[actorId,actorUid]);
    await db.query(`SELECT set_config('tnm.actor_user_id',$1,false)`,[actorId]);
    await db.exec('SET ROLE tnm_backend');let created:string;
    try{created=(await query<{created_id:string}>(`SELECT * FROM tnm_private.super_admin_create_registered($1,$2,$3,'Synthetic Staff')`,[actorId,adminUid,email]))[0].created_id;}
    finally{await db.exec('RESET ROLE');}
    const grant=(await query<{id:string}>(`SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1`,[created]))[0].id;
    expect(await query(`SELECT legacy_phone_exempt,password_record FROM tnm_private.account_auth_state WHERE account_id=$1`,[created])).toEqual([{legacy_phone_exempt:true,password_record:fakeBcrypt}]);
    expect(await query(`SELECT method,enabled FROM tnm_private.account_login_grants WHERE account_id=$1`,[created])).toEqual([{method:'email_password',enabled:true}]);
    expect(await lookup((await open({id:created,grant})).sessionId)).toMatchObject([{role:'admin',account_id:created}]);
    await db.exec('SET ROLE tnm_backend');
    try{await expect(db.query(`SELECT * FROM tnm_private.super_admin_create_registered($1,$2,$3,'Synthetic Staff')`,[legacyAccount,randomUUID(),'forged-admin@example.test'])).rejects.toMatchObject({code:'42501'});}
    finally{await db.exec('RESET ROLE');await db.exec("SELECT set_config('tnm.actor_user_id','',false)");}
    expect(await query(`SELECT has_function_privilege('tnm_backend','tnm_private.super_admin_create_registered_v4(uuid,uuid,text,text)','EXECUTE') allowed`)).toEqual([{allowed:false}]);
  });
  it('requires an exact flow proof, one active claim and compare-and-swap completion', async () => {
    const f = await flow();
    await expect(rpc('auth_v5_flow_read', [f.id, digest()])).rejects.toMatchObject({ code: 'TA001' });
    const claimed = await rpc('auth_v5_flow_claim', [f.id, f.proof]);
    await expect(rpc('auth_v5_flow_claim', [f.id, f.proof])).rejects.toMatchObject({ code: 'TA409' });
    await expect(rpc('auth_v5_flow_store', [f.id, f.proof, randomUUID(), 'payload'.repeat(10), null, null, false])).rejects.toMatchObject({ code: 'TA001' });
    await rpc('auth_v5_flow_store', [f.id, f.proof, claimed.claim_id, 'payload'.repeat(10), 'result'.repeat(10), null, true]);
    expect(await rpc('auth_v5_flow_claim', [f.id, f.proof])).toMatchObject({ state: 'complete', result_ciphertext: 'result'.repeat(10) });
    await expect(rpc('auth_v5_flow_create', [f.id, 'signup', f.proof, digest(), 'payload'.repeat(10), null, null])).rejects.toMatchObject({ code: 'TA409' });
  });
  it('rejects expired flows and never silently retries a provider operation already processing', async () => {
    const f = await flow(); await db.query(`UPDATE tnm_private.auth_flows SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, [f.id]);
    await expect(rpc('auth_v5_flow_read', [f.id, f.proof])).rejects.toMatchObject({ code: 'TA001' });
    await expect(rpc('auth_v5_flow_claim', [f.id, f.proof])).rejects.toMatchObject({ code: 'TA001' });
  });
  it('replays a completed flow only for its exact committed input hash', async () => {
    const f=await flow(), input=digest();
    const claimed=await rpc('auth_v5_flow_claim',[f.id,f.proof,input]);
    await rpc('auth_v5_flow_store',[f.id,f.proof,claimed.claim_id,'payload'.repeat(10),'result'.repeat(10),null,true]);
    expect(await rpc('auth_v5_flow_claim',[f.id,f.proof,input])).toMatchObject({state:'complete'});
    await expect(rpc('auth_v5_flow_claim',[f.id,f.proof,digest()])).rejects.toMatchObject({code:'TA409'});
  });
  it('cannot replace the identity already established by a flow', async () => {
    const f = await flow(), a = await newIdentity(), b = await newIdentity();
    const first = await rpc('auth_v5_flow_claim', [f.id, f.proof]);
    await rpc('auth_v5_flow_store', [f.id, f.proof, first.claim_id, 'encrypted-a'.repeat(8), null, a.uid, false]);
    const next = await rpc('auth_v5_flow_claim', [f.id, f.proof]);
    await expect(rpc('auth_v5_flow_store', [f.id, f.proof, next.claim_id, 'encrypted-b'.repeat(8), null, b.uid, true])).rejects.toMatchObject({ code: 'TA001' });
    expect(await rpc('auth_v5_flow_read', [f.id, f.proof])).toMatchObject({ auth_user_id: a.uid, state: 'processing' });
  });
  it('provisions only phone-confirmed new roles, preserves legacy exemptions and replays a provision receipt once', async () => {
    const identity = await newIdentity(false), op = randomUUID();
    await expect(rpc('auth_v5_provision', [identity.uid, 'learner', 'email_password', null, fakeScrypt, op])).rejects.toMatchObject({ code: 'TA403' });
    expect(await query('SELECT * FROM public.users WHERE auth_user_id=$1', [identity.uid])).toEqual([]);
    await db.query('UPDATE auth.users SET phone_confirmed_at=now() WHERE id=$1', [identity.uid]);
    const one = await rpc('auth_v5_provision', [identity.uid, 'learner', 'email_password', null, fakeScrypt, op]);
    const grants = await query<{ id: string }>('SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1', [one.id]);
    const source = await open({ id: one.id, grant: grants[0].id });
    expect(await rpc('auth_v5_provision', [identity.uid, 'learner', 'email_password', null, fakeScrypt, op, source.sessionId])).toEqual(one);
    await expect(rpc('auth_v5_provision', [identity.uid, 'tutor', 'email_password', null, fakeScrypt, op, source.sessionId])).rejects.toMatchObject({ code: 'TA409' });
    expect(await query('SELECT legacy_phone_exempt FROM tnm_private.account_auth_state WHERE account_id=$1', [one.id])).toEqual([{ legacy_phone_exempt: false }]);
  });
  it('never provisions a role using Facebook or assigns an Admin role', async () => {
    const identity = await newIdentity();
    for (const [role, method] of [['learner','facebook'], ['admin','email_password'], ['super_admin','google']]) {
      await expect(rpc('auth_v5_provision', [identity.uid, role, method, null, fakeScrypt, randomUUID()])).rejects.toMatchObject({ code: 'TA004' });
    }
    expect(await query('SELECT * FROM public.users WHERE auth_user_id=$1', [identity.uid])).toEqual([]);
  });
  it('requires a live source account when provisioning the second role and does not copy Google into password grants', async () => {
    const a = await account(), source = await open(a), google = randomUUID();
    await db.query(`INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'google')`, [google, a.uid]);
    await expect(rpc('auth_v5_provision', [a.uid, 'tutor', 'google', google, null, randomUUID()])).rejects.toMatchObject({ code: 'TA001' });
    const tutor = await rpc('auth_v5_provision', [a.uid, 'tutor', 'google', google, null, randomUUID(), source.sessionId]);
    expect(await query(`SELECT method FROM tnm_private.account_login_grants WHERE account_id=$1`, [tutor.id])).toEqual([{ method: 'google' }]);
    expect(await query(`SELECT password_record,legacy_phone_exempt FROM tnm_private.account_auth_state WHERE account_id=$1`, [tutor.id]))
      .toEqual([{ password_record: null, legacy_phone_exempt: false }]);
  });
  it('links a provider only to the current account, protects its last method and preserves sibling grants', async () => {
    const a = await account(), sibling = await account(a, 'tutor'), one = await open(a), two = await open(sibling), google = randomUUID();
    await expect(rpc('auth_v5_grant_unlink', [one.sessionId, 'email_password', randomUUID(), digest()])).rejects.toMatchObject({ code: 'TA409' });
    await db.query(`INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'google')`, [google, a.uid]);
    const linked = await rpc('auth_v5_grant_link', [one.sessionId, 'google', google, null, randomUUID(), digest()]);
    expect(await rpc('auth_v5_methods', [one.sessionId])).toMatchObject({ methods: expect.arrayContaining([{ method: 'google', enabled: true }]) });
    const siblingMethods=await rpc('auth_v5_methods', [two.sessionId]);
    expect(siblingMethods.methods.filter((method:{enabled:boolean})=>method.enabled)).toEqual([{ method:'email_password',enabled:true }]);
    expect(siblingMethods.methods).toEqual(expect.arrayContaining([{ method:'google',enabled:false },{ method:'facebook',enabled:false },{ method:'phone_password',enabled:false }]));
    await rpc('auth_v5_grant_unlink', [one.sessionId, 'google', randomUUID(), digest()]);
    expect((await query<{ enabled: boolean }>('SELECT enabled FROM tnm_private.account_login_grants WHERE id=$1', [linked.grantId]))[0].enabled).toBe(false);
    expect(await lookup(two.sessionId)).toHaveLength(1);
  });
  it('does not accept a provider identity belonging to another UID or copy grants to a sibling', async () => {
    const a = await account(), b = await account(), one = await open(a), google = randomUUID();
    await db.query(`INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'google')`, [google, b.uid]);
    await expect(rpc('auth_v5_grant_link', [one.sessionId, 'google', google, null, randomUUID(), digest()])).rejects.toMatchObject({ code: 'TA001' });
    expect(await query(`SELECT * FROM tnm_private.account_login_grants WHERE account_id=$1 AND method='google'`, [a.id])).toEqual([]);
  });
  it('a grant operation receipt cannot be reused with another body or by another source session', async () => {
    const a = await account(), one = await open(a), other = await open(a), google = randomUUID(), op = randomUUID(), hash = digest();
    await db.query(`INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'google')`, [google, a.uid]);
    const result = await rpc('auth_v5_grant_link', [one.sessionId, 'google', google, null, op, hash]);
    expect(await rpc('auth_v5_grant_link', [one.sessionId, 'google', google, null, op, hash])).toEqual(result);
    await expect(rpc('auth_v5_grant_link', [one.sessionId, 'google', google, null, op, digest()])).rejects.toMatchObject({ code: 'TA409' });
    await expect(rpc('auth_v5_grant_link', [other.sessionId, 'google', google, null, op, hash])).rejects.toMatchObject({ code: 'TA409' });
    expect(await query(`SELECT revision FROM tnm_private.account_login_grants WHERE id=$1`, [result.grantId])).toEqual([{ revision: 1 }]);
  });
  it('secondary contacts may duplicate a primary but never create login or recovery authority', async () => {
    const a = await account(), one = await open(a);
    const added = await rpc('auth_v5_contact_mutate', [one.sessionId, 'email', 'legacy-v5@example.test', null, randomUUID(), digest()]);
    expect(await rpc('auth_v5_methods', [one.sessionId])).toMatchObject({ secondary: [{ id: added.id, kind: 'email', value: 'legacy-v5@example.test' }] });
    expect(await query(`SELECT account_id FROM tnm_private.auth_v5_recovery_target('email','legacy-v5@example.test','tutor')`)).toEqual([]);
    const b = await account(), other = await open(b);
    await expect(rpc('auth_v5_contact_mutate', [other.sessionId, null, null, added.id, randomUUID(), digest()])).rejects.toMatchObject({ code: 'TA404' });
    expect(await query('SELECT id FROM tnm_private.account_secondary_contacts WHERE id=$1', [added.id])).toHaveLength(1);
  });
  it('blocks direct primary changes and requires each sibling that depends on the old credential to consent', async () => {
    const a = await account(), sibling = await account(a, 'tutor'), one = await open(a), two = await open(sibling);
    const f = await flow(a.id, one.sessionId, 'primary'), next = `new-${a.email}`;
    await expect(db.query('UPDATE auth.users SET email=$1 WHERE id=$2', [next, a.uid])).rejects.toMatchObject({ code: '23514' });
    expect(await rpc('auth_v5_primary_consent', [f.id, one.sessionId, 'email', next])).toMatchObject({ requiredAccounts: [{ id: sibling.id, role: 'tutor' }] });
    await expect(db.query('UPDATE auth.users SET email=$1 WHERE id=$2', [next, a.uid])).rejects.toMatchObject({ code: '23514' });
    expect(await rpc('auth_v5_primary_consent', [f.id, two.sessionId, 'email', next])).toEqual({ requiredAccounts: [] });
    await db.query('UPDATE auth.users SET email=$1 WHERE id=$2', [next, a.uid]);
    expect(await query('SELECT id,email,email_verified_at IS NOT NULL AS verified FROM public.users WHERE auth_user_id=$1 ORDER BY id',[a.uid]))
      .toEqual([a.id,sibling.id].sort().map(id=>({id,email:next,verified:true})));
    expect(await query('SELECT legal_name,date_of_birth,identity_verification_status,identity_verified_at FROM public.users WHERE auth_user_id=$1',[a.uid]))
      .toEqual([0,1].map(()=>({legal_name:null,date_of_birth:null,identity_verification_status:'unverified',identity_verified_at:null})));
    expect(await lookup(one.sessionId)).toEqual([]); expect(await lookup(two.sessionId)).toEqual([]);
    expect(await query(`SELECT account_id FROM tnm_private.auth_v5_password_candidates('email_password',$1) ORDER BY account_id`, [next]))
      .toEqual([a.id, sibling.id].sort().map(account_id => ({ account_id })));
    expect(await query(`SELECT * FROM tnm_private.auth_v5_password_candidates('email_password',$1)`, [a.email])).toEqual([]);
  });
  it('an unrelated UID cannot consent to another UID primary flow', async () => {
    const a = await account(), b = await account(), one = await open(a), other = await open(b), f = await flow(a.id, one.sessionId, 'primary');
    await expect(rpc('auth_v5_primary_consent', [f.id, other.sessionId, 'email', `new-${a.email}`])).rejects.toMatchObject({ code: 'TA001' });
  });
  it('protects an inactive sibling last credential so reactivation does not strand that role', async () => {
    const a=await account(),sibling=await account(a,'tutor'),one=await open(a);
    await db.query("UPDATE public.users SET status='suspended' WHERE id=$1",[sibling.id]);
    const f=await flow(a.id,one.sessionId,'primary'),next=`new-${a.email}`;
    expect(await rpc('auth_v5_primary_consent',[f.id,one.sessionId,'email',next]))
      .toMatchObject({requiredAccounts:[{id:sibling.id,role:'tutor'}]});
    await expect(db.query('UPDATE auth.users SET email=$1 WHERE id=$2',[next,a.uid])).rejects.toMatchObject({code:'23514'});
    await db.query("UPDATE public.users SET status='active' WHERE id=$1",[sibling.id]);
    expect(await query('SELECT account_id FROM tnm_private.auth_v5_password_candidates($1,$2) ORDER BY account_id',['email_password',a.email]))
      .toEqual([a.id,sibling.id].sort().map(account_id=>({account_id})));
  });
  it('logout-all invalidates an earlier primary consent without revoking the sibling role', async () => {
    const a=await account(),sibling=await account(a,'tutor'),one=await open(a),two=await open(sibling);
    const f=await flow(a.id,one.sessionId,'primary'),next=`new-${a.email}`;
    await rpc('auth_v5_primary_consent',[f.id,one.sessionId,'email',next]);
    await rpc('auth_v5_primary_consent',[f.id,two.sessionId,'email',next]);
    await rpc('auth_v5_session_revoke',[a.id,one.sessionId,true,randomUUID()]);
    await expect(db.query('UPDATE auth.users SET email=$1 WHERE id=$2',[next,a.uid])).rejects.toMatchObject({code:'23514'});
    expect(await lookup(two.sessionId)).toHaveLength(1);
    expect(await query('SELECT email FROM auth.users WHERE id=$1',[a.uid])).toEqual([{email:a.email}]);
  });
  it('does not count an enabled but unverified alternative as the sibling last valid login method', async () => {
    const a = await account(), sibling = await account(a, 'tutor'), one = await open(a), two = await open(sibling);
    const phone = await rpc('auth_v5_grant_link', [one.sessionId, 'phone_password', null, null, randomUUID(), digest()]);
    await rpc('auth_v5_grant_link', [two.sessionId, 'phone_password', null, null, randomUUID(), digest()]);
    const current = await open(a, phone.grantId);
    await db.query('UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1', [a.uid]);
    const f = await flow(a.id, current.sessionId, 'primary');
    const result = await rpc('auth_v5_primary_consent', [f.id, current.sessionId, 'phone', '+12025559999']);
    expect(result.requiredAccounts).toEqual([{ id: sibling.id, role: 'tutor' }]);
  });
  it('a bridge permit is lease-bound, primary-bound and prevents wrong-UID creation during generate_link', async () => {
    const a = await newIdentity(), lease = randomUUID();
    expect(await rpc('auth_v5_identity_lease', [a.uid, lease, false])).toBe(true);
    await expect(rpc('auth_v5_identity_lease', [a.uid, randomUUID(), false])).rejects.toMatchObject({ code: 'TA409' });
    expect(await rpc('auth_v5_bridge_permit', [a.uid, lease, a.email])).toBe(true);
    expect(await rpc('auth_v5_bridge_allowed', [a.uid, lease, a.email])).toBe(true);
    expect(await rpc('auth_v5_bridge_allowed', [a.uid, randomUUID(), a.email])).toBe(false);
    // Simulate a concurrent canonical address change before generate_link: the insertion guard still protects the old email.
    await db.query('UPDATE auth.users SET email=$1 WHERE id=$2', [`moved-${a.email}`, a.uid]);
    await expect(db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [randomUUID(), a.email])).rejects.toMatchObject({ code: '23514' });
    await rpc('auth_v5_identity_lease', [a.uid, lease, true]);
    expect(await rpc('auth_v5_bridge_allowed', [a.uid, lease, a.email])).toBe(false);
  });
  it('password recovery changes only its fixed target and rejects stale credential revision or payload replay', async () => {
    const a = await account(), sibling = await account(a, 'tutor'), one = await open(a), other = await open(sibling), op = randomUUID(), hash = digest();
    expect(await rpc('auth_v5_password_reset', [a.id, a.uid, '1', fakeScrypt, op, hash, 'email_password', a.email])).toEqual({ changed: true, accountId: a.id });
    expect(await lookup(one.sessionId)).toEqual([]); expect(await lookup(other.sessionId)).toHaveLength(1);
    expect(await rpc('auth_v5_password_reset', [a.id, a.uid, '1', fakeScrypt, op, hash, 'email_password', a.email])).toEqual({ changed: true, accountId: a.id });
    await expect(rpc('auth_v5_password_reset', [a.id, a.uid, '1', fakeScrypt, op, digest(), 'email_password', a.email])).rejects.toMatchObject({ code: 'TA409' });
    await expect(rpc('auth_v5_password_reset', [a.id, a.uid, '1', fakeScrypt, randomUUID(), digest(), 'email_password', a.email])).rejects.toMatchObject({ code: 'TA409' });
    expect(await query('SELECT method FROM tnm_private.account_login_grants WHERE account_id=$1', [a.id])).toEqual([{ method: 'email_password' }]);
  });
  it('a recovery proof cannot recreate a revoked login grant', async () => {
    const a = await account();
    await db.query('UPDATE tnm_private.account_login_grants SET enabled=false,revision=revision+1 WHERE id=$1', [a.grant]);
    await expect(rpc('auth_v5_password_reset', [a.id, a.uid, '1', fakeScrypt, randomUUID(), digest(), 'email_password', a.email]))
      .rejects.toMatchObject({ code: 'TA001' });
    expect(await query('SELECT credential_revision FROM tnm_private.account_auth_state WHERE account_id=$1', [a.id])).toEqual([{ credential_revision: 1 }]);
    expect(await query('SELECT enabled FROM tnm_private.account_login_grants WHERE id=$1', [a.grant])).toEqual([{ enabled: false }]);
  });
  it('recovery outbox claims each send once and never resends a crashed or ambiguous delivery', async () => {
    const f = await flow(null, null, 'recovery');
    await expect(rpc('auth_v5_recovery_enqueue', [f.id, digest()])).rejects.toMatchObject({ code: 'TA001' });
    expect(await rpc('auth_v5_recovery_enqueue', [f.id, f.proof])).toBe(true);
    expect(await rpc('auth_v5_recovery_enqueue', [f.id, f.proof])).toBe(true);
    const claim = await rpc('auth_v5_recovery_dispatch_claim', []);
    expect(claim.flow.id).toBe(f.id); expect(await rpc('auth_v5_recovery_dispatch_claim', [])).toBeNull();
    expect(await rpc('auth_v5_recovery_dispatch_finish', [f.id, randomUUID(), true])).toBe(false);
    await db.query(`UPDATE tnm_private.auth_recovery_outbox SET claimed_at=clock_timestamp()-interval '3 minutes' WHERE flow_id=$1`, [f.id]);
    expect(await rpc('auth_v5_recovery_dispatch_claim', [])).toBeNull();
    expect(await query('SELECT state FROM tnm_private.auth_recovery_outbox WHERE flow_id=$1', [f.id])).toEqual([{ state: 'unknown' }]);
    expect(await rpc('auth_v5_recovery_dispatch_finish', [f.id, claim.claimId, true])).toBe(false);
  });
  it('SMS hook receipt is claimed once, replay-safe, terminal-outcome-safe and rate-limited without storing OTP', async () => {
    const webhook = randomUUID(), payload = digest(), recipient = digest();
    const claim = await rpc('auth_v5_sms_hook_claim', [webhook, payload, recipient, 'delivery-fixture']);
    expect(claim.state).toBe('claimed');
    expect(await rpc('auth_v5_sms_hook_claim', [webhook, payload, recipient, 'delivery-fixture'])).toMatchObject({ state: 'unknown', claimId: claim.claimId });
    await expect(rpc('auth_v5_sms_hook_claim', [webhook, digest(), recipient, 'delivery-fixture'])).rejects.toMatchObject({ code: 'TA409' });
    expect(await rpc('auth_v5_sms_hook_finish', [webhook, claim.claimId, 'accepted', null])).toEqual({ state: 'accepted' });
    await expect(rpc('auth_v5_sms_hook_finish', [webhook, claim.claimId, 'delivered', null])).rejects.toMatchObject({ code: 'TA409' });
    for (let i = 0; i < 4; i++) await rpc('auth_v5_sms_hook_claim', [randomUUID(), digest(), recipient, 'delivery-fixture']);
    await expect(rpc('auth_v5_sms_hook_claim', [randomUUID(), digest(), recipient, 'delivery-fixture'])).rejects.toMatchObject({ code: 'TA429' });
    const columns = await query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema='tnm_private' AND table_name='auth_sms_hook_receipts'`);
    expect(columns.map(c => c.column_name).filter(name => /^(otp|phone|token|message)$/.test(name))).toEqual([]);
  });
  it('protects private tables with forced RLS and grants only the exact backend RPC surface', async () => {
    const tables = await query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='tnm_private' AND relkind='r' AND relname LIKE 'auth_%'`);
    expect(tables.map(t => t.relname).sort()).toEqual(['auth_flows', 'auth_identity_leases', 'auth_primary_changes',
      'auth_primary_consents', 'auth_provision_receipts', 'auth_recovery_outbox', 'auth_sms_hook_receipts']);
    expect(tables.every(t => t.relrowsecurity && t.relforcerowsecurity)).toBe(true);
    for (const role of ['anon','authenticated','service_role','supabase_auth_admin','tnm_backend']) {
      expect((await query<{ allowed: boolean }>(`SELECT has_table_privilege($1,'tnm_private.auth_flows','SELECT,INSERT,UPDATE,DELETE') AS allowed`, [role]))[0].allowed).toBe(false);
    }
    for (const role of ['anon','authenticated','service_role','supabase_auth_admin']) {
      expect((await query<{ allowed: boolean }>(`SELECT has_function_privilege($1,'tnm_private.auth_v5_grant_link(uuid,text,uuid,text,uuid,text)','EXECUTE') AS allowed`, [role]))[0].allowed).toBe(false);
    }
    expect((await query<{ allowed: boolean }>(`SELECT has_function_privilege('tnm_backend','tnm_private.auth_v5_grant_link(uuid,text,uuid,text,uuid,text)','EXECUTE') AS allowed`))[0].allowed).toBe(true);
  });
  it('runs the password service against SQL RPCs: role-password isolation, context, refresh, switch and revocation', async () => {
    const a = await account(),
      sibling = await account(a, 'tutor');
    const tutorPassword = 'Tutor riêng 123!',
      learnerPassword = 'Learner riêng 456!';
    await db.query(
      'UPDATE tnm_private.account_auth_state SET password_record=$1,credential_revision=credential_revision+1 WHERE account_id=$2',
      [await hashAccountPassword(learnerPassword), a.id],
    );
    await db.query(
      'UPDATE tnm_private.account_auth_state SET password_record=$1,credential_revision=credential_revision+1 WHERE account_id=$2',
      [await hashAccountPassword(tutorPassword), sibling.id],
    );
    const prisma = {
      $queryRaw: async (
        strings: TemplateStringsArray,
        ...values: unknown[]
      ) => {
        const statement = strings.reduce(
          (sql, part, index) =>
            sql + part + (index < values.length ? `$${index + 1}` : ''),
          '',
        );
        await db.exec('SET ROLE tnm_backend');
        try {
          return (await db.query(statement, values)).rows;
        } finally {
          await db.exec('RESET ROLE');
        }
      },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => db.transaction(async tx => {
        await tx.exec('SET LOCAL ROLE tnm_backend');
        return callback({ $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const statement = strings.reduce((sql, part, index) => sql + part + (index < values.length ? `$${index + 1}` : ''), '');
          // PrismaPg rejects PostgreSQL void columns even though the embedded SQL driver accepts them.
          if (/SELECT\s+pg_advisory_xact_lock/i.test(statement)) expect(statement.trim()).toMatch(/::text$/);
          return (await tx.query(statement, values)).rows;
        } });
      }),
    } as unknown as PrismaService;
    const service = new AccountSessionService(
      prisma,
      new ConfigService({
        CSRF_HMAC_KEY: Buffer.alloc(32, 1).toString('base64url'),
      }),
    );
    const email = `${a.uid}@example.test`;
    await expect(
      service.login({ email, password: learnerPassword, role: 'tutor' }),
    ).rejects.toMatchObject({ status: 401 });
    const login = await service.login({ email, password: learnerPassword });
    expect(login.state).toBe('authenticated');
    const learner = login as AccountSessionResult;
    expect(learner.user.id).toBe(a.id);
    const verified = await service.authenticate(
      learner.tokens.accessToken,
      learner.context,
    );
    await expect(
      service.authenticate(learner.tokens.accessToken, {
        accountId: sibling.id,
        context: learner.context.context,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.switchAccount(verified, sibling.id, learnerPassword, randomUUID()),
    ).rejects.toMatchObject({ status: 401 });
    const operation = randomUUID();
    const refreshed = await service.refresh(
      learner.tokens.refreshToken,
      operation,
      learner.context,
    );
    expect(refreshed.tokens.refreshToken).not.toBe(learner.tokens.refreshToken);
    expect(
      await service.refresh(
        learner.tokens.refreshToken,
        operation,
        learner.context,
      ),
    ).toEqual(refreshed);
    await expect(
      service.refresh(
        learner.tokens.refreshToken,
        randomUUID(),
        learner.context,
      ),
    ).rejects.toMatchObject({ status: 409 });
    const switchOperation = randomUUID();
    const switched = await service.switchAccount(
      verified,
      sibling.id,
      tutorPassword,
      switchOperation,
    );
    expect(switched.user.id).toBe(sibling.id);
    await expect(
      service.authenticate(learner.tokens.accessToken, learner.context),
    ).rejects.toMatchObject({ status: 401 });
    expect(await service.switchAccount(verified, sibling.id, tutorPassword, switchOperation)).toEqual(switched);
    expect(await service.authenticateSwitchRetry(learner.tokens.accessToken, switchOperation, sibling.id, tutorPassword, learner.context))
      .toMatchObject({ accountId: a.id, context: learner.context.context });
    await expect(service.authenticateSwitchRetry(learner.tokens.accessToken, switchOperation, sibling.id, learnerPassword, learner.context))
      .rejects.toMatchObject({ status: 409 });
    await expect(service.switchAccount(verified, sibling.id, tutorPassword, randomUUID())).rejects.toMatchObject({ status: 401 });
    const tutor = await service.authenticate(
      switched.tokens.accessToken,
      switched.context,
    );
    await service.revoke(tutor, true, randomUUID());
    await expect(
      service.authenticate(switched.tokens.accessToken, switched.context),
    ).rejects.toMatchObject({ status: 401 });
    await expect(service.switchAccount(verified, sibling.id, tutorPassword, switchOperation)).rejects.toMatchObject({ status: 409 });
    await expect(
      service.authenticate('untrusted.raw.jwt'),
    ).rejects.toMatchObject({ status: 401 });
  }, 60000);

  it('keeps the selected grant provisional until a pinned adult role accepts the two current documents', async () => {
    const legacyGrant = (await query<{ id: string }>(
      'SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1 AND enabled', [legacyAccount],
    ))[0].id;
    const legacy = await open({ id: legacyAccount, grant: legacyGrant });
    await db.exec(sql('20261127111035_role_policy_acceptance_storage.sql'));
    await db.exec(
      'ALTER TABLE public.user_identity_documents ADD COLUMN extracted_date_of_birth date;' +
      'ALTER TABLE public.learner_profiles ADD COLUMN declaration_valid boolean NOT NULL DEFAULT false;' +
      'ALTER TABLE public.tutor_profiles ADD COLUMN moderation_status text;' +
      'CREATE TABLE tnm_private.school_catalog (id uuid PRIMARY KEY,status text,school_levels text[]);' +
      'CREATE TABLE tnm_private.tutor_occupations (tutor_id uuid,school_id uuid,kind text,major text,expertise text,' +
      'assigned_subjects text[],occupation_name text,workplace_name text);' +
      'CREATE TABLE tnm_private.wallet_sandbox_users (user_id uuid PRIMARY KEY);' +
      'CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE plpgsql AS $$BEGIN END$$;' +
      'CREATE FUNCTION tnm_private.learner_student_declaration_for_admission(uuid) RETURNS TABLE(current_catalog_valid boolean) ' +
      'LANGUAGE sql AS $$SELECT declaration_valid FROM public.learner_profiles WHERE user_id=$1$$;',
    );
    const legal = sql('20261129111000_class_participant_legal_snapshots.sql');
    await db.exec(legal.slice(legal.indexOf('CREATE FUNCTION tnm_private.class_participant_role_documents'),
      legal.indexOf('CREATE FUNCTION tnm_private.class_participant_school_snapshot')));
    const eligibility = sql('20261129117000_enforce_class_party_onboarding.sql');
    await db.exec(eligibility.slice(eligibility.indexOf('CREATE FUNCTION tnm_private.class_party_onboarding_ready'),
      eligibility.indexOf('CREATE OR REPLACE FUNCTION tnm_private.frozen_class_legal_state_valid')));
    const payos = sql('20261026161339_payos_wallet_topups.sql');
    await db.exec(payos.slice(payos.indexOf('CREATE FUNCTION tnm_private.payos_assert_owner'),
      payos.indexOf('CREATE FUNCTION tnm_private.payos_topup_result')));
    const sandbox = sql('20261017125303_wallet_staging_sandbox_v1.sql');
    await db.exec(sandbox.slice(sandbox.indexOf('CREATE FUNCTION tnm_private.wallet_sandbox_authorize'),
      sandbox.indexOf('CREATE FUNCTION tnm_private.wallet_sandbox_post')));
    const classAdmission = `SELECT tnm_private.assert_class_party_onboarding($1,'learner',clock_timestamp())`;
    const topup = 'SELECT tnm_private.payos_assert_owner($1,true)';
    const sandboxAccess = 'SELECT tnm_private.wallet_sandbox_authorize($1)';
    // An old account still requires role policy/declaration prerequisites for a new class.
    await expect(query(classAdmission, [legacyAccount])).rejects.toMatchObject({ code: 'TE008' });
    await db.exec(sql('20261129133000_auth_v5_role_activation.sql'));

    const pending = await account();
    const refreshHash = digest();
    const session = await open(pending, pending.grant, refreshHash);
    const siblingOnboardingSession = await open(pending);
    expect(session.accessScope).toBe('onboarding');
    expect((await lookup(session.sessionId))[0]).toMatchObject({ account_id: pending.id, grant_id: pending.grant });
    expect(await rpc('auth_v5_session_access_scope', [session.sessionId])).toBe('onboarding');
    expect(await query('SELECT enabled FROM tnm_private.account_login_grants WHERE id=$1', [pending.grant])).toEqual([{ enabled: false }]);
    expect(await query('SELECT account_id FROM tnm_private.auth_v5_account_candidate($1,$2)', [pending.id, pending.grant]))
      .toEqual([{ account_id: pending.id }]);
    expect(await query("SELECT account_id FROM tnm_private.auth_v5_password_candidates('email_password',$1)", [pending.email]))
      .toEqual([{ account_id: pending.id }]);
    expect(await query("SELECT account_id FROM tnm_private.auth_v5_password_candidates('phone_password',$1)", [pending.phone]))
      .toEqual([]);
    await expect(rpc('auth_v5_provision', [pending.uid, 'tutor', 'email_password', null, fakeScrypt, randomUUID(), session.sessionId]))
      .rejects.toMatchObject({ code: 'TA001' });
    await rpc('auth_v5_session_refresh', [session.sessionId, randomUUID(), refreshHash, digest(), 'fixture ciphertext'.repeat(4)]);
    expect(await rpc('auth_v5_session_access_scope', [session.sessionId])).toBe('onboarding');

    const activate = (context = session.context) => rpc('auth_v5_activate_role', [pending.id, session.sessionId, context]);
    await expect(activate()).rejects.toMatchObject({ code: '42501' });
    await query("SELECT set_config('tnm.actor_user_id',$1,false)", [pending.id]);
    await expect(activate(randomUUID())).rejects.toMatchObject({ code: '42501' });
    await expect(activate()).rejects.toMatchObject({ code: 'TA428' });
    await query('UPDATE public.learner_profiles SET declaration_valid=true WHERE user_id=$1', [pending.id]);
    await query("UPDATE public.users SET date_of_birth='2015-01-01',identity_verification_status='verified' WHERE id=$1", [pending.id]);
    await query("INSERT INTO public.user_identity_documents(user_id,document_number_hash,verification_status,extracted_date_of_birth) " +
      "VALUES($1,decode($2,'hex'),'verified','2015-01-01')", [pending.id, digest()]);

    async function publishAndAccept(kind: string, version: string, content: string, ageDays: number, accept = true) {
      const [document] = await query<{ content_hash: string }>(
        "INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs) " +
        "VALUES('learner',$1,$2,now()-($4::integer*interval '1 day'),$3,encode(sha256(convert_to($3,'UTF8')),'hex'),ARRAY['fixture']) RETURNING content_hash",
        [kind, version, content, ageDays],
      );
      if (accept) await rpc('accept_role_policy', [pending.id, session.sessionId, session.context, kind, version, document.content_hash, randomUUID(), true]);
      return document;
    }
    const terms = await publishAndAccept('terms_and_policy', 'v1', 'Fixture terms', 2);
    await publishAndAccept('role_commitment', 'v1', 'Fixture commitment', 2);
    await expect(activate()).rejects.toMatchObject({ code: 'TA428' });

    await query("UPDATE public.users SET date_of_birth='1990-01-01' WHERE id=$1", [pending.id]);
    await expect(activate()).rejects.toMatchObject({ code: 'TA428' });
    await query("UPDATE public.user_identity_documents SET extracted_date_of_birth='1990-01-01' WHERE user_id=$1", [pending.id]);
    const current = await publishAndAccept('role_commitment', 'v2', 'Fixture updated commitment', 1, false);
    await expect(activate()).rejects.toMatchObject({ code: 'TA428' });
    await rpc('accept_role_policy', [pending.id, session.sessionId, session.context, 'role_commitment', 'v2', current.content_hash, randomUUID(), true]);
    await query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1),($2)', [pending.id, legacyAccount]);
    expect(await query(`SELECT tnm_private.class_party_onboarding_prerequisites($1,'learner',clock_timestamp()) AS ready`, [pending.id]))
      .toEqual([{ ready: true }]);
    await expect(query(classAdmission, [pending.id])).rejects.toMatchObject({ code: 'TE008' });
    await expect(query(topup, [pending.id])).rejects.toMatchObject({ code: 'TP002' });
    await expect(query(sandboxAccess, [pending.id])).rejects.toMatchObject({ code: 'TF002' });
    await activate();
    await query(classAdmission, [pending.id]);
    await query(topup, [pending.id]);
    await query(sandboxAccess, [pending.id]);
    expect(await lookup(session.sessionId)).toEqual([]);
    expect(await lookup(siblingOnboardingSession.sessionId)).toEqual([]);
    expect(await rpc('auth_v5_session_access_scope', [legacy.sessionId])).toBe('business');
    expect((await open(pending)).accessScope).toBe('business');
    expect(await query('SELECT enabled FROM tnm_private.account_login_grants WHERE id=$1', [pending.grant])).toEqual([{ enabled: true }]);
    expect(await query("SELECT count(*)::int AS count FROM public.audit_logs WHERE actor_user_id=$1 AND action='auth.v5.role_activated'", [pending.id]))
      .toEqual([{ count: 1 }]);
    await expect(activate()).rejects.toMatchObject({ code: '42501' });

    await expect(query(classAdmission, [legacyAccount])).rejects.toMatchObject({ code: 'TE008' });
    await query('INSERT INTO public.learner_profiles(user_id,declaration_valid) VALUES($1,true) ON CONFLICT(user_id) DO UPDATE SET declaration_valid=true', [legacyAccount]);
    await query("UPDATE public.users SET identity_verification_status='verified' WHERE id=$1", [legacyAccount]);
    await query("SELECT set_config('tnm.actor_user_id',$1,false)", [legacyAccount]);
    await rpc('accept_role_policy', [legacyAccount, legacy.sessionId, legacy.context, 'terms_and_policy', 'v1', terms.content_hash, randomUUID(), true]);
    await rpc('accept_role_policy', [legacyAccount, legacy.sessionId, legacy.context, 'role_commitment', 'v2', current.content_hash, randomUUID(), true]);
    await query(classAdmission, [legacyAccount]);
    await query(topup, [legacyAccount]);
    await query(sandboxAccess, [legacyAccount]);
  }, 60000);

  it('activates a second role with the same UID proof and invalidates the projection if the proof is superseded', async () => {
    await db.exec(`
      ALTER TABLE public.users ADD COLUMN updated_at timestamptz DEFAULT now();
      ALTER TABLE public.user_identity_documents ADD COLUMN extracted_legal_name text,
        ADD COLUMN verified_at timestamptz, ADD COLUMN expires_at date;
    `);
    const validation = sql('20261011220316_core_api_v1_provisioning_profiles.sql');
    await db.exec(validation.slice(validation.indexOf('CREATE OR REPLACE FUNCTION tnm_private.registration_contact_matches'),
      validation.indexOf('GRANT INSERT (auth_user_id')));
    await db.exec(`CREATE TRIGGER users_identity_v3_trg BEFORE INSERT OR UPDATE OF
      auth_user_id,email,email_verified_at,phone_e164,phone_verified_at,legal_name,date_of_birth,
      identity_verification_status,identity_verified_at ON public.users
      FOR EACH ROW EXECUTE FUNCTION public.validate_user_profile_identity_v3()`);
    const directIdentity = sql('20261007180000_database_v3_identity_privacy.sql');
    await db.exec(directIdentity.slice(directIdentity.indexOf('create or replace function public.sync_verified_identity_to_user_v3'),
      directIdentity.indexOf('-- Move any legacy tutor identity_card rows')));
    const funding = sql('20261127161208_request_consent_funding.sql');
    await db.exec(funding.slice(0, funding.indexOf('CREATE OR REPLACE FUNCTION tnm_private.guard_tutor_new_obligation')));
    await db.exec(sql('20261129136000_auth_v5_same_uid_identity_reuse.sql'));

    const owner = await account();
    const ownerSession = await open(owner);
    const birthDate = '1990-01-01';
    const name = 'Local test fixture';
    await query('UPDATE public.learner_profiles SET declaration_valid=true WHERE user_id=$1', [owner.id]);

    async function completePolicies(accountId: string, role: string, session: { sessionId: string; context: string },
      kinds = ['terms_and_policy', 'role_commitment']) {
      await query("SELECT set_config('tnm.actor_user_id',$1,false)", [accountId]);
      for (const kind of kinds) {
        const [doc] = await query<{ version: string; content_hash: string }>(
          `SELECT version,content_hash FROM tnm_private.role_policy_documents WHERE role=$1 AND kind=$2
           ORDER BY effective_at DESC LIMIT 1`, [role, kind],
        );
        await rpc('accept_role_policy', [accountId, session.sessionId, session.context, kind, doc.version, doc.content_hash, randomUUID(), true]);
      }
    }
    async function activateRole(accountId: string, session: { sessionId: string; context: string }) {
      await query("SELECT set_config('tnm.actor_user_id',$1,false)", [accountId]);
      await rpc('auth_v5_activate_role', [accountId, session.sessionId, session.context]);
    }
    async function addVerifiedProof(accountId: string, expiresAt: string | null = null) {
      const [doc] = await query<{ id: string }>(
        `INSERT INTO public.user_identity_documents(user_id,document_number_hash,verification_status,extracted_date_of_birth,
          extracted_legal_name,verified_at,expires_at) VALUES($1,decode($2,'hex'),'verified',$3,$4,now(),$5) RETURNING id`,
        [accountId, digest(), birthDate, name, expiresAt],
      );
      return doc.id;
    }
    const oldProof = await addVerifiedProof(owner.id, '2009-01-01');
    await completePolicies(owner.id, 'learner', ownerSession);
    await activateRole(owner.id, ownerSession);

    const second = await account(owner, 'tutor');
    const session = await open(second);
    expect(session.accessScope).toBe('onboarding');
    await query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
      SELECT id,'other','Local occupation','Local workplace' FROM public.tutor_profiles WHERE user_id=$1`, [second.id]);
    await query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
      SELECT 'tutor',kind,version,effective_at,content,content_hash,official_source_refs FROM tnm_private.role_policy_documents
      WHERE role='learner' AND version='v1'`);
    await completePolicies(second.id, 'tutor', session);
    await expect(activateRole(second.id, session)).rejects.toMatchObject({ code: 'TA428' });
    expect(await query('SELECT account_id FROM tnm_private.auth_v5_reused_identity')).toEqual([]);

    await query("UPDATE public.user_identity_documents SET verification_status='superseded' WHERE id=$1", [oldProof]);
    const proof = await addVerifiedProof(owner.id);

    const unrelated = await account();
    const unrelatedSession = await open(unrelated);
    await query('UPDATE public.learner_profiles SET declaration_valid=true WHERE user_id=$1', [unrelated.id]);
    await completePolicies(unrelated.id, 'learner', unrelatedSession);
    await expect(activateRole(unrelated.id, unrelatedSession)).rejects.toMatchObject({ code: 'TA428' });
    await addVerifiedProof(unrelated.id);
    await activateRole(unrelated.id, unrelatedSession);

    // Being a verified sibling does not bypass a newer role-specific acceptance.
    await query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
      SELECT 'tutor',kind,version,effective_at,content,content_hash,official_source_refs FROM tnm_private.role_policy_documents
      WHERE role='learner' AND version='v2'`);
    await expect(activateRole(second.id, session)).rejects.toMatchObject({ code: 'TA428' });
    await completePolicies(second.id, 'tutor', session, ['role_commitment']);
    await expect(rpc('auth_v5_reuse_sibling_identity', [second.id, new Date()])).rejects.toMatchObject({ code: '42501' });
    await activateRole(second.id, session);
    expect(await query('SELECT account_id,source_document_id,invalidated_at FROM tnm_private.auth_v5_reused_identity')).toEqual([
      { account_id: second.id, source_document_id: proof, invalidated_at: null },
    ]);
    expect(await query('SELECT id FROM public.user_identity_documents WHERE user_id=$1', [second.id])).toEqual([]);
    expect(await query("SELECT identity_verification_status AS status,legal_name AS name,date_of_birth::text AS dob FROM public.users WHERE id=$1", [second.id]))
      .toEqual([{ status: 'verified', name, dob: birthDate }]);
    expect(await lookup(session.sessionId)).toEqual([]);
    expect((await open(second)).accessScope).toBe('business');
    expect(await query('SELECT tnm_private.new_class_identity_failure($1,$2) AS reason', [owner.id, second.id])).toEqual([{ reason: 'TE002' }]);
    expect(await query('SELECT tnm_private.new_class_identity_failure($1,$2) AS reason', [unrelated.id, second.id])).toEqual([{ reason: null }]);
    await expect(query("UPDATE public.users SET legal_name='Changed' WHERE id=$1", [second.id])).rejects.toThrow(/re-verification/);

    await query("UPDATE public.user_identity_documents SET verification_status='superseded' WHERE id=$1", [proof]);
    expect(await query('SELECT invalidated_at IS NOT NULL AS invalidated FROM tnm_private.auth_v5_reused_identity WHERE account_id=$1', [second.id]))
      .toEqual([{ invalidated: true }]);
    expect(await query('SELECT identity_verification_status AS status FROM public.users WHERE id=$1', [second.id])).toEqual([{ status: 'unverified' }]);
    expect(await query('SELECT tnm_private.new_class_identity_failure($1,$2) AS reason', [unrelated.id, second.id])).toEqual([{ reason: 'TE003' }]);
  }, 60000);
});
