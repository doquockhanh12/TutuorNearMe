import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { ConfigService } from '@nestjs/config';
import { AccountSessionService, type AccountSessionResult } from './account-session.service.js';
import { hashAccountPassword } from './account-password.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (file: string) => readFileSync(new URL(`../../../../supabase/migrations/${file}`, import.meta.url), 'utf8');
const registry = sql('20261011055444_auth01_session_revocation.sql');
const foundation = sql('20261111105513_auth_v5_account_identity_credentials_sessions.sql');
const runtime = sql('20261112055342_auth_v5_runtime_identity_flows.sql');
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
      CREATE TABLE public.tutor_profiles(user_id uuid PRIMARY KEY REFERENCES public.users(id));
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
  async function open(a: { id: string; grant: string }, grant = a.grant) {
    const state = (await query<{ credential_revision: number; revision: number }>(`SELECT s.credential_revision,g.revision FROM tnm_private.account_auth_state s
      JOIN tnm_private.account_login_grants g ON g.account_id=s.account_id WHERE s.account_id=$1 AND g.id=$2`, [a.id, grant]))[0];
    return rpc<{ sessionId: string; context: string }>('auth_v5_session_open', [a.id, grant, String(state.credential_revision), String(state.revision), randomUUID(), randomUUID(), digest(), null]);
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
});
