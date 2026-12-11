import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from 'vitest';

const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const sql = (name: string) => readFileSync(new URL(name, migrations), 'utf8');
function source(text: string, name: string) {
  const found = text.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION tnm_private\\.${name}\\([^]*?\\$\\$;`));
  if (!found) throw new Error(`Missing migration function ${name}`);
  return found[0];
}
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('AV-16 historical same-UID rows fail the native reservation and renewal identity guards', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text,auth_user_id uuid,identity_verification_status text,date_of_birth date,legal_name text,identity_verified_at timestamptz);
      CREATE TABLE public.user_identity_documents(user_id uuid,document_number_hash bytea,extracted_date_of_birth date,verification_status text);
      CREATE TABLE public.user_identity_fingerprints(document_number_hash bytea,auth_user_id uuid);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,status text,discipline_id uuid,fee_per_session_minor bigint,currency text,goal text,source_type text,class_post_id uuid,class_application_id uuid,commercial_offer_id uuid,offering_id uuid,address_id uuid,renewal_proposal_id uuid);
      CREATE TABLE public.request_levels(request_id uuid,education_level_id uuid); CREATE TABLE public.request_skill_levels(request_id uuid,skill_level_id uuid);
      CREATE TABLE public.user_addresses(id uuid PRIMARY KEY,user_id uuid); CREATE TABLE public.lessons(request_id uuid);
      CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipient_id uuid,type text,title text,body text,created_at timestamptz);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,expires_at timestamptz);
      CREATE TABLE tnm_private.direct_request_consents(request_id uuid,funding_deadline timestamptz,contract_snapshot jsonb);
      CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY,account_id uuid,role text,expires_at timestamptz);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz) LANGUAGE sql AS $$ SELECT s.account_id,s.role,s.expires_at FROM tnm_private.test_sessions s WHERE s.id=p $$;
      CREATE FUNCTION tnm_private.auth_v5_reused_identity_document(uuid,uuid,timestamptz) RETURNS TABLE(document_number_hash bytea,extracted_date_of_birth date,extracted_legal_name text,verified_at timestamptz) LANGUAGE sql AS $$ SELECT NULL::bytea,NULL::date,NULL::text,NULL::timestamptz WHERE false $$;
      CREATE FUNCTION tnm_private.lock_class_legal_reference_data() RETURNS void LANGUAGE sql AS $$ SELECT $$;
      CREATE FUNCTION tnm_private.assert_class_party_onboarding(uuid,text,timestamptz,uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
      CREATE FUNCTION tnm_private.new_class_school_conflict(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION tnm_private.resolve_class_post_source(uuid,uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(p uuid,boolean) RETURNS public.tutoring_requests LANGUAGE sql AS $$ SELECT r FROM public.tutoring_requests r WHERE id=p $$;
      CREATE FUNCTION tnm_private.request_tuition_valid(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.direct_request_consent_snapshot(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
      CREATE FUNCTION tnm_private.class_renewal_cycle_end(uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT clock_timestamp()+interval '1 hour' $$;
      CREATE FUNCTION tnm_private.tutor_new_class_allowed(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION tnm_private.class_restriction_active(uuid,boolean) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    `);
    const identity = sql('20261129136000_auth_v5_same_uid_identity_reuse.sql');
    await db.exec(source(identity, 'auth_v5_class_identity_fingerprints'));
    await db.exec(source(identity, 'new_class_identity_failure'));
    const current = sql('20261209010000_class_post_student_declarations.sql');
    const guardStart = current.indexOf('CREATE FUNCTION tnm_private.assert_new_class_identity(p_learner uuid, p_tutor uuid, p_post uuid)');
    const guardEnd = current.indexOf('CREATE OR REPLACE FUNCTION tnm_private.guard_tutor_new_obligation()', guardStart);
    expect(guardStart).toBeGreaterThan(-1); expect(guardEnd).toBeGreaterThan(guardStart);
    await db.exec(current.slice(guardStart, guardEnd));
    const funding = source(sql('20261127161208_request_consent_funding.sql'), 'assert_request_tuition_reserved');
    const patchedFunding = funding.replace('tnm_private.assert_new_class_identity(r.learner_id,(SELECT user_id FROM public.tutor_profiles WHERE id=r.tutor_id));',
      'tnm_private.assert_new_class_identity(r.learner_id,(SELECT user_id FROM public.tutor_profiles WHERE id=r.tutor_id),tnm_private.resolve_class_post_source(r.class_post_id,r.renewal_proposal_id));');
    expect(patchedFunding).not.toBe(funding);
    await db.exec(patchedFunding);
    let renewal = sql('20261128005454_renewal_proposal_source.sql');
    const prior = 'tnm_private.assert_new_class_identity(r.learner_id,tutor_user);';
    expect(renewal).toContain(prior);
    renewal = renewal.replace(prior, 'tnm_private.assert_new_class_identity(r.learner_id,tutor_user,tnm_private.resolve_class_post_source(r.class_post_id,r.renewal_proposal_id));');
    await db.exec(renewal);
    await db.query(`INSERT INTO public.users(id,role,status,auth_user_id,identity_verification_status,date_of_birth)
      VALUES($1,'learner','active',$4,'verified','1990-01-01'),($2,'tutor','active',$4,'verified','1991-01-01'),($3,'tutor','active',$5,'verified','1992-01-01')`, [id(1),id(2),id(3),id(10),id(11)]);
    await db.query("INSERT INTO public.user_identity_documents VALUES($1,decode('aa','hex'),'1990-01-01','verified'),($2,decode('bb','hex'),'1992-01-01','verified')", [id(1),id(3)]);
    await db.query("INSERT INTO public.user_identity_fingerprints VALUES(decode('aa','hex'),$1),(decode('bb','hex'),$2)", [id(10),id(11)]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2),($3,$4)', [id(20),id(2),id(21),id(3)]);
    await db.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,status,discipline_id,fee_per_session_minor,currency,source_type)
      VALUES($1,$3,$4,'pending',$6,180000,'VND','direct'),($2,$3,$4,'accepted',$6,180000,'VND','direct'),($5,$3,$7,'pending',$6,180000,'VND','direct')`, [id(30),id(31),id(1),id(20),id(32),id(50),id(21)]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,'reserved',now()+interval '1 day'),($2,'reserved',now()+interval '1 day')", [id(30),id(32)]);
    await db.query("INSERT INTO tnm_private.test_sessions VALUES($1,$2,'learner',now()+interval '1 day')", [id(40),id(1)]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [id(1)]);
    const before = (await db.query('SELECT * FROM tnm_private.request_tuition_reservations ORDER BY request_id')).rows;
    await expect(db.query('SELECT tnm_private.assert_request_tuition_reserved($1)', [id(30)])).rejects.toMatchObject({ code: 'TE002' });
    await expect(db.query('SELECT tnm_private.assert_request_tuition_reserved($1)', [id(32)])).resolves.toBeTruthy();
    const start = Math.ceil(Date.now()/60000)*60000+10*86400000;
    const terms = { format: 'online', feePerSessionMinor: '175000', sessions: Array.from({length:4},(_,i)=>({ startsAt:new Date(start+i*7*86400000).toISOString(), endsAt:new Date(start+i*7*86400000+3600000).toISOString() })) };
    await expect(db.query('SELECT tnm_private.create_renewal_proposal($1,$2,$3,$4,$5::jsonb)', [id(1),id(40),id(31),id(41),JSON.stringify(terms)])).rejects.toMatchObject({ code: 'TE002' });
    expect((await db.query('SELECT * FROM tnm_private.request_tuition_reservations ORDER BY request_id')).rows).toEqual(before);
    expect((await db.query('SELECT * FROM public.lessons')).rows).toEqual([]);
    expect((await db.query('SELECT * FROM tnm_private.class_renewal_proposals')).rows).toEqual([]);
    await db.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,status,discipline_id,fee_per_session_minor,currency,source_type)
      VALUES($1,$2,$3,'accepted',$4,180000,'VND','direct')`, [id(33),id(1),id(21),id(50)]);
    const control = await db.query<{data: {proposalId: string}}>('SELECT tnm_private.create_renewal_proposal($1,$2,$3,$4,$5::jsonb) AS data', [id(1),id(40),id(33),id(42),JSON.stringify(terms)]);
    expect(control.rows[0].data.proposalId).toBeTruthy();
    expect((await db.query('SELECT original_request_id FROM tnm_private.class_renewal_proposals')).rows).toEqual([{ original_request_id: id(33) }]);
  } finally { await db.close(); }
}, 60000);
