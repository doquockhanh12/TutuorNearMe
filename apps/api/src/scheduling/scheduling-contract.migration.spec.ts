import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: PGlite;
const fixture = `CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend; CREATE SCHEMA tnm_private;
 GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
 CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text,identity_verification_status text);
 CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid,base_address_id uuid,moderation_status text);
 CREATE TABLE public.class_posts(id uuid PRIMARY KEY,session_minutes integer);
 CREATE TABLE public.tutor_offerings(id uuid PRIMARY KEY,tutor_id uuid,status text,session_minutes integer);
 CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,source_type text,status text,class_post_id uuid,class_application_id uuid,commercial_offer_id uuid,offering_id uuid,fee_per_session_minor bigint,currency text,address_id uuid,created_at timestamptz);
 CREATE TABLE public.request_schedule_slots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid,starts_at timestamptz,ends_at timestamptz,status text DEFAULT 'proposed',source_tutor_availability_slot_id uuid,source_class_post_schedule_slot_id uuid,source_offer_session_slot_id uuid);
 CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid,status text,expires_at timestamptz);
 CREATE FUNCTION tnm_private.request_tuition_valid(request uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
 CREATE TABLE public.class_listing_prices(class_post_id uuid,tutor_offering_id uuid,fee_per_session_minor bigint,currency text);
 CREATE TABLE public.request_formats(request_id uuid,format text);
 CREATE TABLE public.class_applications(id uuid PRIMARY KEY,platform_fee_bps_snapshot integer);
 CREATE TABLE public.class_post_schedule_slots(id uuid PRIMARY KEY,class_post_id uuid);
 CREATE TABLE public.commercial_offers(id uuid PRIMARY KEY,tutor_user_id uuid,class_post_id uuid,offering_id uuid,status text);
 CREATE TABLE public.offer_session_slots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),offer_id uuid,starts_at timestamptz,ends_at timestamptz,source_tutor_availability_slot_id uuid);
 CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid,tutor_id uuid,learner_id uuid,source_type text,status text,starts_at timestamptz,ends_at timestamptz,session_minutes_snapshot integer,source_request_schedule_slot_id uuid,source_tutor_availability_slot_id uuid,source_class_post_schedule_slot_id uuid);
 CREATE TABLE public.platform_settings(key text PRIMARY KEY,value jsonb);
 CREATE TABLE tnm_private.offering_schedule_proposals(offering_id uuid,weekday integer,starts_local time,timezone text,retired_at timestamptz);
 CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id uuid,weekday integer,starts_local time,timezone text,retired_at timestamptz);
 CREATE TABLE tnm_private.scheduling_batches(id uuid PRIMARY KEY,tutor_id uuid,status text,lease_token uuid,lease_until timestamptz);
 CREATE TABLE tnm_private.scheduling_candidates(request_id uuid PRIMARY KEY,batch_id uuid,actor_id uuid);
 CREATE FUNCTION tnm_private.assert_scheduling_lease(batch uuid,lease uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
 BEGIN IF NOT EXISTS(SELECT 1 FROM tnm_private.scheduling_batches WHERE id=batch AND status='processing' AND lease_token=lease AND lease_until>clock_timestamp()) THEN RAISE EXCEPTION 'Lease rejected' USING ERRCODE='TS004'; END IF; END $$;
 CREATE FUNCTION tnm_private.assert_request_tuition_reserved(request uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
 ALTER TABLE public.tutoring_requests ENABLE ROW LEVEL SECURITY;
 ALTER TABLE public.confirmed_schedule_slots ENABLE ROW LEVEL SECURITY;
 GRANT SELECT ON public.tutoring_requests,public.confirmed_schedule_slots TO tnm_backend;`;
async function insertSlots(count = 4, offset = 0) {
 await db.query(`INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at)
  SELECT $1,'2030-01-07 09:00Z'::timestamptz+(week+$3)*interval '7 days','2030-01-07 10:00Z'::timestamptz+(week+$3)*interval '7 days' FROM generate_series(0,$2-1) week`,[id(4),count,offset]);
}

describe('scheduling contract SQL on isolated embedded PostgreSQL', () => {
 beforeAll(async () => {
  db = new PGlite(); await db.exec(fixture);
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261020224447_scheduling_authoritative_batch_contract.sql',import.meta.url),'utf8'));
  await db.exec(`CREATE TRIGGER source_guard BEFORE INSERT ON public.request_schedule_slots FOR EACH ROW EXECUTE FUNCTION public.validate_request_schedule_source_v3();
   CREATE TRIGGER confirmation_guard BEFORE INSERT OR UPDATE ON public.confirmed_schedule_slots FOR EACH ROW EXECUTE FUNCTION public.validate_confirmed_schedule_slot_v3();
   CREATE TRIGGER offer_guard BEFORE INSERT ON public.offer_session_slots FOR EACH ROW EXECUTE FUNCTION tnm_private.d07_offer_slot_source();`);
 },30_000);
 beforeEach(async () => {
  await db.exec('RESET ROLE; TRUNCATE public.users,public.tutor_profiles,public.tutor_offerings,public.tutoring_requests,public.request_schedule_slots,public.request_formats,public.confirmed_schedule_slots,public.platform_settings,public.class_listing_prices,tnm_private.request_tuition_reservations,tnm_private.offering_schedule_proposals,tnm_private.class_post_schedule_proposals,tnm_private.scheduling_batches,tnm_private.scheduling_candidates;');
  await db.query(`INSERT INTO public.users VALUES($1,'tutor','active','verified'),($2,'learner','active','verified');`,[id(1),id(2)]);
  await db.query(`INSERT INTO public.tutor_profiles VALUES($1,$2,$3,'approved')`,[id(3),id(1),id(10)]);
  await db.query(`INSERT INTO public.tutor_offerings VALUES($1,$2,'active',60)`,[id(5),id(3)]);
  await db.query(`INSERT INTO public.tutoring_requests VALUES($1,$2,$3,'direct','pending',NULL,NULL,NULL,$4,220000,'VND',$5,'2030-01-01 00:00:00Z');`,[id(4),id(2),id(3),id(5),id(10)]);
  await db.query(`INSERT INTO public.request_formats VALUES($1,'in_person')`,[id(4)]);
  await db.exec(`INSERT INTO public.platform_settings VALUES('platform_fee_bps','1000')`);
  await db.query(`INSERT INTO public.class_listing_prices VALUES(NULL,$1,220000,'VND')`,[id(5)]);
  await db.query(`INSERT INTO tnm_private.request_tuition_reservations VALUES($1,'reserved',now()+interval '1 day')`,[id(4)]);
  await db.query(`INSERT INTO tnm_private.offering_schedule_proposals VALUES($1,1,'09:00','UTC',NULL);`,[id(5)]);
  await db.query(`INSERT INTO tnm_private.scheduling_batches VALUES($1,$2,'processing',$3,now()+interval '1 minute')`,[id(6),id(3),id(7)]);
  await db.query(`INSERT INTO tnm_private.scheduling_candidates VALUES($1,$2,$3)`,[id(4),id(6),id(1)]);
 });
 afterAll(async () => { await db?.close(); });

 it('rejects partial and delayed weekly sets while accepting the nearest four-week set',async()=>{
  await expect(insertSlots(3)).rejects.toMatchObject({code:'23514'});
  expect((await db.query('SELECT id FROM public.request_schedule_slots')).rows).toEqual([]);
  await expect(insertSlots(4,1)).rejects.toMatchObject({code:'23514'});
  await insertSlots(); expect((await db.query('SELECT id FROM public.request_schedule_slots')).rows).toHaveLength(4);
 });
 it('reads hidden learner commitments only through the claimed lease without widening table RLS',async()=>{
  await insertSlots();
  await db.exec('SET ROLE tnm_backend');
  expect((await db.query('SELECT * FROM public.tutoring_requests')).rows).toEqual([]);
  const response = await db.query<{data:{requests:unknown[]}}>('SELECT tnm_private.scheduling_batch_snapshot($1,$2) AS data',[id(6),id(7)]);
  expect(response.rows[0].data.requests).toHaveLength(1);
  await expect(db.query('SELECT tnm_private.scheduling_batch_snapshot($1,$2)',[id(6),id(8)])).rejects.toMatchObject({code:'TS004'});
  expect((await db.query('SELECT * FROM public.tutoring_requests')).rows).toEqual([]);
 });
 it('bounds authoritative commitments to all four weeks plus one Tutor neighbor on each side', async () => {
  await insertSlots();
  await db.query(`INSERT INTO public.tutor_profiles VALUES($1,$2,$3,'approved')`,[id(20),id(1),id(10)]);
  await db.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,status,address_id) VALUES($1,$2,$3,'direct','accepted',$4)`,[id(21),id(2),id(20),id(10)]);
  const row = async (n: number, start: string, end: string, otherTutor = false) => db.query(`INSERT INTO public.confirmed_schedule_slots(id,request_id,tutor_id,learner_id,status,starts_at,ends_at)
   VALUES($1,$2,$3,$4,'confirmed',$5,$6)`,[id(n),otherTutor ? id(21) : id(4),otherTutor ? id(20) : id(3),otherTutor ? id(2) : id(30),start,end]);
  // Seed pre-existing history as the fixture owner; runtime inserts still use the current guard.
  await db.exec('ALTER TABLE public.confirmed_schedule_slots DISABLE TRIGGER confirmation_guard');
  await row(31,'2020-01-01T09:00:00Z','2020-01-01T10:00:00Z');
  await row(32,'2030-01-07T07:00:00Z','2030-01-07T08:00:00Z');
  await row(33,'2030-01-28T08:00:00Z','2030-01-28T09:00:00Z');
  await row(34,'2030-01-28T11:00:00Z','2030-01-28T12:00:00Z');
  await row(35,'2040-01-01T09:00:00Z','2040-01-01T10:00:00Z');
  await row(36,'2020-01-01T09:00:00Z','2020-01-01T10:00:00Z',true);
  await row(37,'2030-01-28T09:00:00Z','2030-01-28T10:00:00Z',true);
  await row(38,'2040-01-01T09:00:00Z','2040-01-01T10:00:00Z',true);
  await db.exec('ALTER TABLE public.confirmed_schedule_slots ENABLE TRIGGER confirmation_guard');
  await db.exec('SET ROLE tnm_backend');
  const response = await db.query<{data:{commitments:Array<{id:string}>}}>('SELECT tnm_private.scheduling_batch_snapshot($1,$2) AS data',[id(6),id(7)]);
  expect(response.rows[0].data.commitments.map(slot=>slot.id)).toEqual([id(32),id(33),id(37),id(34)]);
  expect((await db.query('SELECT * FROM public.confirmed_schedule_slots')).rows).toEqual([]);
 });
 it('rejects unrelated offering times and all new global-pool source references',async()=>{
  await expect(db.query(`INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at) VALUES($1,'2030-01-07 11:00Z','2030-01-07 12:00Z')`,[id(4)])).rejects.toMatchObject({code:'23514'});
  await expect(db.query(`INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_tutor_availability_slot_id) VALUES($1,'2030-01-07 09:00Z','2030-01-07 10:00Z',$2)`,[id(4),id(9)])).rejects.toMatchObject({code:'23514'});
 });
 it('requires a claimed actor-bound lease and exact immutable request interval for confirmation',async()=>{
  await insertSlots();
  const sql = `INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,status,starts_at,ends_at,session_minutes_snapshot,source_request_schedule_slot_id)
   SELECT request_id,$2,$3,'direct','confirmed',starts_at,ends_at,60,id FROM public.request_schedule_slots WHERE request_id=$1`;
  await expect(db.query(sql,[id(4),id(3),id(2)])).rejects.toMatchObject({code:'TS004'});
  await db.query("SELECT set_config('tnm.scheduling_batch_id',$1,false),set_config('tnm.scheduling_lease_token',$2,false),set_config('tnm.actor_user_id',$3,false)",[id(6),id(7),id(1)]);
  await db.query(sql,[id(4),id(3),id(2)]);
  expect((await db.query('SELECT id FROM public.confirmed_schedule_slots')).rows).toHaveLength(4);
  await expect(db.query("UPDATE public.confirmed_schedule_slots SET starts_at=starts_at+interval '1 minute'")).rejects.toMatchObject({code:'23514'});
 });
});
