import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';

const migration=readFileSync(new URL('../../../../supabase/migrations/20261128005454_renewal_proposal_source.sql',import.meta.url),'utf8');
const fundingMigration=readFileSync(new URL('../../../../supabase/migrations/20261128025420_renewal_request_funding_and_bind.sql',import.meta.url),'utf8');
const creatorFeeMigration=readFileSync(new URL('../../../../supabase/migrations/20261011062143_class_creator_fee_source_precedence_fix.sql',import.meta.url),'utf8');
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const terms=(format='online')=>{const base=Math.ceil(Date.now()/60000)*60000+3*86400000;return {format,feePerSessionMinor:'175000',sessions:Array.from({length:4},(_,i)=>{
 const start=new Date(base+i*7*86400000);return {startsAt:start.toISOString(),endsAt:new Date(start.getTime()+3600000).toISOString()};
})};};
// Isolated SQL fixture: session, eligibility and prior cycle helpers are stubs;
// no real notifications, Staging accounts, funding, scheduling or BIND occurs.
const schema=`
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE ROLE supabase_auth_admin;CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,status text,discipline_id uuid,fee_per_session_minor bigint,currency text,goal text,source_type text,class_post_id uuid,class_application_id uuid,commercial_offer_id uuid,offering_id uuid,address_id uuid);
CREATE TABLE public.request_levels(request_id uuid,education_level_id uuid);CREATE TABLE public.request_skill_levels(request_id uuid,skill_level_id uuid);
CREATE TABLE public.user_addresses(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipient_id uuid,type text,title text,body text,created_at timestamptz);
CREATE TABLE tnm_private.test_sessions(id uuid PRIMARY KEY,account_id uuid,role text,expires_at timestamptz);
CREATE FUNCTION tnm_private.auth_v5_session_lookup(p uuid) RETURNS TABLE(account_id uuid,role text,expires_at timestamptz) LANGUAGE sql AS $$ SELECT s.account_id,s.role,s.expires_at FROM tnm_private.test_sessions s WHERE s.id=p $$;
CREATE FUNCTION tnm_private.class_renewal_cycle_end(uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT clock_timestamp()+interval '1 hour' $$;
CREATE FUNCTION tnm_private.assert_new_class_identity(uuid,uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.tutor_new_class_allowed(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION tnm_private.class_restriction_active(uuid,boolean) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`;
describe('renewal proposal SQL source',()=>{
 let db:PGlite;
 beforeAll(async()=>{db=new PGlite();await db.exec(schema);await db.exec(migration);},60000);
 beforeEach(async()=>{
  await db.exec('BEGIN');
  await db.query("INSERT INTO public.users VALUES ($1,'learner','active'),($2,'tutor','active'),($3,'learner','active')",[id(1),id(2),id(3)]);
  await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)',[id(4),id(2)]);
  await db.query("INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,status,discipline_id,fee_per_session_minor,currency,source_type) VALUES ($1,$2,$3,'accepted',$4,150000,'VND','direct')",[id(5),id(1),id(4),id(6)]);
  await db.query('INSERT INTO public.user_addresses VALUES ($1,$2)',[id(7),id(1)]);
  await db.query("INSERT INTO tnm_private.test_sessions VALUES ($1,$2,'learner',now()+interval '1 day'),($3,$4,'tutor',now()+interval '1 day'),($5,$6,'learner',now()+interval '1 day')",[id(11),id(1),id(12),id(2),id(13),id(3)]);
 });
 afterEach(async()=>{await db.exec('ROLLBACK');});afterAll(async()=>{await db?.close();});
 const actor=async(n:number)=>db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[id(n)]);
 const create=async(input:object=terms(),op=id(20))=>(await db.query<{data:any}>('SELECT tnm_private.create_renewal_proposal($1,$2,$3,$4,$5::jsonb) data',[id(1),id(11),id(5),op,JSON.stringify(input)])).rows[0].data;
 it('persists exact terms and original fee once, notifies Tutor and creates no class or funding',async()=>{
  await actor(1);const input=terms(),first=await create(input),replay=await create(input);
  expect(replay.proposalId).toBe(first.proposalId);expect(first).toMatchObject({status:'pending',fundingStatus:'unavailable',classCreated:false,terms:{feePerSessionMinor:'175000'},originalTerms:{feePerSessionMinor:'150000',currency:'VND'}});
  expect(new Date(first.consentDeadline).getTime()-new Date(first.notifiedAt).getTime()).toBe(86400000);
  expect((await db.query('SELECT id FROM public.tutoring_requests')).rows).toHaveLength(1);
  expect((await db.query<{recipient_id:string}>('SELECT recipient_id FROM public.notifications')).rows).toEqual([{recipient_id:id(2)}]);
 });
 it('accepts only the original Tutor session and replays one consent',async()=>{
  await actor(1);const proposal=await create();await actor(2);
  const accept=async(op=id(21))=>(await db.query<{data:any}>('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false) data',[id(2),id(12),proposal.proposalId,op])).rows[0].data;
  expect((await accept()).status).toBe('counterparty_consented');expect((await accept()).status).toBe('counterparty_consented');
  expect((await db.query('SELECT * FROM public.notifications')).rows).toHaveLength(2);
  await expect(accept(id(22))).rejects.toMatchObject({code:'RN010'});
 });
 it('materializes one unfunded request carrying the accepted snapshot and a separate funding deadline',async()=>{
  // Isolate the new acceptance trigger, provenance predicates and proposal
  // projection; the shared legacy admission/ledger gates are checked separately.
  await db.exec(`
   ALTER TABLE public.tutoring_requests ALTER COLUMN id SET DEFAULT gen_random_uuid(),
     ADD COLUMN renewal_proposal_id uuid UNIQUE REFERENCES tnm_private.class_renewal_proposals(id),
     ADD COLUMN created_at timestamptz;
   CREATE TABLE public.request_schedule_slots(request_id uuid,starts_at timestamptz,ends_at timestamptz);
   CREATE TABLE public.request_formats(request_id uuid,format text);
   CREATE TABLE public.class_listing_prices(class_post_id uuid,tutor_offering_id uuid,fee_per_session_minor bigint,currency char(3));
   CREATE TABLE tnm_private.class_fee_snapshots(request_id uuid PRIMARY KEY,platform_fee_bps integer,source text,source_id uuid);
   CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid,status text);
   CREATE FUNCTION tnm_private.current_platform_fee_bps_locked() RETURNS integer LANGUAGE sql AS 'SELECT 1250';
  `);
  await db.exec(fundingMigration.slice(fundingMigration.indexOf('CREATE FUNCTION tnm_private.renewal_request_terms_match'),
    fundingMigration.indexOf('-- Extend the existing gates')));
  await db.exec(creatorFeeMigration.slice(creatorFeeMigration.indexOf('CREATE OR REPLACE FUNCTION public.enforce_fixed_request_fee()'),
    creatorFeeMigration.indexOf('REVOKE ALL ON FUNCTION public.enforce_fixed_request_fee()')));
  const feePatchStart=fundingMigration.indexOf("SELECT pg_temp.extend_renewal_gate('public.enforce_fixed_request_fee()'");
  await db.exec(fundingMigration.slice(fundingMigration.indexOf('CREATE FUNCTION pg_temp.extend_renewal_gate'),
    fundingMigration.indexOf('-- Source integrity')));
  await db.exec(fundingMigration.slice(feePatchStart,fundingMigration.indexOf("SELECT pg_temp.extend_renewal_gate('public.guard_class_price_snapshots()'")));
  await db.exec(`CREATE TRIGGER enforce_fee BEFORE INSERT ON public.tutoring_requests
    FOR EACH ROW EXECUTE FUNCTION public.enforce_fixed_request_fee()`);
  await db.exec(fundingMigration.slice(fundingMigration.indexOf('CREATE OR REPLACE FUNCTION tnm_private.renewal_proposal_present'),
    fundingMigration.indexOf('REVOKE ALL ON FUNCTION tnm_private.renewal_request_terms_match')));
  await actor(1);const proposal=await create();
  await db.exec('SAVEPOINT accept_as_proposer');
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',
    [id(1),id(11),proposal.proposalId,id(21)])).rejects.toMatchObject({code:'RN003'});
  await db.exec('ROLLBACK TO SAVEPOINT accept_as_proposer');
  expect((await db.query('SELECT count(*)::int n FROM public.tutoring_requests')).rows).toEqual([{n:1}]);
  expect((await db.query('SELECT count(*)::int n FROM tnm_private.class_fee_snapshots')).rows).toEqual([{n:0}]);
  await actor(2);
  const accept=async()=>(await db.query<{data:any}>('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false) data',
    [id(2),id(12),proposal.proposalId,id(21)])).rows[0].data;
  const accepted=await accept();
  expect(accepted).toMatchObject({status:'counterparty_consented',fundingStatus:'unfunded',classCreated:false});
  expect((await accept()).requestId).toBe(accepted.requestId);
  expect(new Date(accepted.fundingDeadline).getTime()-new Date(accepted.acceptedAt).getTime()).toBe(86400000);
  expect((await db.query(`SELECT status,source_type,offering_id,fee_per_session_minor::text,renewal_proposal_id
    FROM public.tutoring_requests WHERE id=$1`,[accepted.requestId])).rows).toEqual([{
     status:'pending',source_type:'renewal',offering_id:null,fee_per_session_minor:'175000',renewal_proposal_id:proposal.proposalId,
    }]);
  expect((await db.query(`SELECT count(*)::int n FROM tnm_private.request_tuition_reservations`)).rows).toEqual([{n:0}]);
  expect((await db.query(`SELECT platform_fee_bps,source,source_id FROM tnm_private.class_fee_snapshots`)).rows)
    .toEqual([{platform_fee_bps:1250,source:'renewal_consent',source_id:proposal.proposalId}]);
  const snapshot=async()=>(await db.query<{matches:boolean}>(
    'SELECT tnm_private.renewal_request_snapshot_matches(r) matches FROM public.tutoring_requests r WHERE r.id=$1',
    [accepted.requestId])).rows[0].matches;
  expect(await snapshot()).toBe(true);
  await db.query('UPDATE public.request_schedule_slots SET ends_at=ends_at+interval \'1 minute\' WHERE request_id=$1',[accepted.requestId]);
  expect(await snapshot()).toBe(false);
 });
 it('lets the Tutor propose a new price and only the Learner consent to the fixed terms',async()=>{
  await actor(2);const input=terms();
  const proposal=(await db.query<{data:any}>('SELECT tnm_private.create_renewal_proposal($1,$2,$3,$4,$5::jsonb) data',[id(2),id(12),id(5),id(20),JSON.stringify(input)])).rows[0].data;
  expect(proposal).toMatchObject({proposerRole:'tutor',responderRole:'learner',terms:{feePerSessionMinor:'175000'},originalTerms:{feePerSessionMinor:'150000'}});
  expect((await db.query<{recipient_id:string}>('SELECT recipient_id FROM public.notifications')).rows).toEqual([{recipient_id:id(1)}]);
  await db.exec('SAVEPOINT wrong_responder');
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',[id(2),id(12),proposal.proposalId,id(21)])).rejects.toMatchObject({code:'RN003'});
  await db.exec('ROLLBACK TO SAVEPOINT wrong_responder');await actor(1);
  const accepted=(await db.query<{data:any}>('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false) data',[id(1),id(11),proposal.proposalId,id(21)])).rows[0].data;
  expect(accepted).toMatchObject({status:'counterparty_consented',classCreated:false,fundingStatus:'unavailable'});
 });
 it('requires Learner confirmation of the current prior address for a Tutor in-person proposal',async()=>{
  await db.query('UPDATE public.tutoring_requests SET address_id=$1 WHERE id=$2',[id(7),id(5)]);await actor(2);
  const input={...terms('in_person'),addressId:id(7)};
  const proposal=(await db.query<{data:any}>('SELECT tnm_private.create_renewal_proposal($1,$2,$3,$4,$5::jsonb) data',[id(2),id(12),id(5),id(20),JSON.stringify(input)])).rows[0].data;
  await actor(1);await db.exec('SAVEPOINT unconfirmed');
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',[id(1),id(11),proposal.proposalId,id(21)])).rejects.toMatchObject({code:'RN001'});
  await db.exec('ROLLBACK TO SAVEPOINT unconfirmed');
  const accepted=(await db.query<{data:any}>('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,true) data',[id(1),id(11),proposal.proposalId,id(21)])).rows[0].data;
  expect(accepted).toMatchObject({status:'counterparty_consented',addressConfirmed:true});
  expect((await db.query<{data:any}>('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,true) data',[id(1),id(11),proposal.proposalId,id(21)])).rows[0].data.addressConfirmed).toBe(true);
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',[id(1),id(11),proposal.proposalId,id(21)])).rejects.toMatchObject({code:'RN010'});
 });
 it('rejects a Tutor selecting any other Learner address',async()=>{
  await db.query('UPDATE public.tutoring_requests SET address_id=$1 WHERE id=$2',[id(7),id(5)]);
  await db.query('INSERT INTO public.user_addresses VALUES ($1,$2)',[id(8),id(1)]);await actor(2);
  await expect(db.query('SELECT tnm_private.create_renewal_proposal($1,$2,$3,$4,$5::jsonb)',[id(2),id(12),id(5),id(20),JSON.stringify({...terms('in_person'),addressId:id(8)})])).rejects.toMatchObject({code:'RN001'});
 });
 it('does not reveal a proposal to another account',async()=>{
  await actor(1);const proposal=await create();await actor(3);
  const listed=(await db.query<{data:unknown[]}>('SELECT tnm_private.list_renewal_proposals($1,$2,$3) data',[id(3),id(13),'learner'])).rows[0].data;
  expect(listed).toEqual([]);
  await expect(db.query('SELECT tnm_private.read_renewal_proposal($1,$2,$3)',[id(3),id(13),proposal.proposalId])).rejects.toMatchObject({code:'RN003'});
 });
 it('does not accept if the original Tutor ownership has changed',async()=>{
  await actor(1);const proposal=await create();await db.query('UPDATE public.tutor_profiles SET user_id=$1 WHERE id=$2',[id(3),id(4)]);await actor(2);
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',[id(2),id(12),proposal.proposalId,id(21)])).rejects.toMatchObject({code:'RN003'});
 });
 it('rejects an incomplete recurring set',async()=>{
  await actor(1);const input=terms();input.sessions.pop();await expect(create(input)).rejects.toMatchObject({code:'RN001'});
 });
 it('rejects invalid or out-of-range proposed prices without creating a notification',async()=>{
  await actor(1);
  for(const fee of ['0','1.50','50000001']) {
   await db.exec('SAVEPOINT invalid_price');await expect(create({...terms(),feePerSessionMinor:fee})).rejects.toMatchObject({code:'RN001'});
   await db.exec('ROLLBACK TO SAVEPOINT invalid_price');
  }
  expect((await db.query('SELECT * FROM public.notifications')).rows).toHaveLength(0);
 });
 it('rejects overlapping recurring sessions within the proposed class',async()=>{
  await actor(1);const input=terms();const second=input.sessions.map(s=>({startsAt:new Date(new Date(s.startsAt).getTime()+1800000).toISOString(),endsAt:new Date(new Date(s.endsAt).getTime()+1800000).toISOString()}));
  await expect(create({...input,sessions:[...input.sessions,...second]})).rejects.toMatchObject({code:'RN001'});
 });
 it('rejects an unowned in-person address',async()=>{
  await actor(1);await expect(create({...terms('in_person'),addressId:id(50)})).rejects.toMatchObject({code:'RN001'});
 });
 it('rejects changes to an idempotent operation and keeps original terms immutable',async()=>{
  await actor(1);const input=terms(),proposal=await create(input);await db.exec('SAVEPOINT retry');
  await expect(create({...input,format:'in_person'})).rejects.toMatchObject({code:'RN010'});await db.exec('ROLLBACK TO SAVEPOINT retry');
  await expect(db.query("UPDATE tnm_private.class_renewal_proposals SET proposed_terms='{}' WHERE id=$1",[proposal.proposalId])).rejects.toMatchObject({code:'23514'});
 });
 it('rejects a Tutor response after the fixed deadline',async()=>{
  const notice=(await db.query<{id:string}>("INSERT INTO public.notifications(recipient_id,type,title,body,created_at) VALUES ($1,'renewal','renewal','renewal',now()-interval '25 hours') RETURNING id",[id(2)])).rows[0].id;
  await db.query("INSERT INTO tnm_private.class_renewal_proposals(original_request_id,learner_id,tutor_user_id,tutor_id,proposer_id,responder_id,proposer_role,responder_role,operation_id,proposed_terms,original_terms,notification_id,notified_at,consent_deadline) VALUES ($1,$2,$3,$4,$2,$3,'learner','tutor',$5,'{}','{}',$6,now()-interval '25 hours',now()-interval '1 hour')",[id(5),id(1),id(2),id(4),id(20),notice]);
  const proposal=(await db.query<{id:string}>('SELECT id FROM tnm_private.class_renewal_proposals')).rows[0].id;await actor(2);
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',[id(2),id(12),proposal,id(21)])).rejects.toMatchObject({code:'RN009'});
 });
 it('does not accept an expired Tutor session',async()=>{
  await actor(1);const proposal=await create();await actor(2);
  await db.query("UPDATE tnm_private.test_sessions SET expires_at=now()-interval '1 second' WHERE id=$1",[id(12)]);
  await expect(db.query('SELECT tnm_private.accept_renewal_proposal($1,$2,$3,$4,false)',[id(2),id(12),proposal.proposalId,id(21)])).rejects.toMatchObject({code:'RN002'});
 });
});
