import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';

const migration=readFileSync(new URL('../../../../supabase/migrations/20261128004543_class_renewal_reminders.sql',import.meta.url),'utf8');
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
// Isolated PostgreSQL fixture; no Staging, notifications or real participants.
const schema=`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE TABLE public.users(id uuid PRIMARY KEY);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,status text);
CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text,session_count integer,learner_id uuid,tutor_user_id uuid,slots_snapshot jsonb);
CREATE TABLE tnm_private.class_terminations(request_id uuid,effective_at timestamptz);
CREATE TABLE public.request_schedule_slots(id uuid PRIMARY KEY,request_id uuid,starts_at timestamptz,ends_at timestamptz);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,request_schedule_slot_id uuid,learner_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipient_id uuid,type text,title text,body text);
CREATE FUNCTION tnm_private.request_tuition_slots(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '["retained-snapshot"]'::jsonb $$;
`;
describe('four-week renewal reminders SQL',()=>{
  let db:PGlite;
  beforeAll(async()=>{db=new PGlite();await db.exec(schema);await db.exec(migration);},60000);
  beforeEach(async()=>{
    await db.exec('BEGIN');
    await db.query('INSERT INTO public.users VALUES ($1),($2)',[id(1),id(2)]);
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)',[id(3),id(2)]);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'accepted')",[id(4),id(1),id(3)]);
    await db.query("INSERT INTO tnm_private.request_tuition_reservations VALUES ($1,'bound',4,$2,$3,'[\"retained-snapshot\"]')",[id(4),id(1),id(2)]);
    for(let i=0;i<4;i++){
      await db.query("INSERT INTO public.request_schedule_slots VALUES ($1,$2,now()-interval '26 days 1 hour'+$3::int*interval '7 days',now()-interval '26 days 1 hour'+$3::int*interval '7 days'+interval '1 hour')",[id(10+i),id(4),i]);
      await db.query("INSERT INTO public.lessons SELECT $1,request_id,id,$2,$3,starts_at,ends_at,'scheduled' FROM public.request_schedule_slots WHERE id=$4",[id(20+i),id(1),id(3),id(10+i)]);
    }
  });
  afterEach(async()=>{await db.exec('ROLLBACK');});
  afterAll(async()=>{await db?.close();});
  const run=async()=>(await db.query<{n:number}>('SELECT tnm_private.notify_due_class_renewal() n')).rows[0].n;
  it('sends one reminder to each party and retries without duplicates',async()=>{
    expect((await db.query<{seconds:number}>('SELECT extract(epoch FROM (tnm_private.class_renewal_cycle_end($1)-min(starts_at)))::integer seconds FROM public.lessons WHERE request_id=$1',[id(4)])).rows[0].seconds).toBe(28*24*60*60);
    expect(await run()).toBe(1);expect(await run()).toBe(0);
    expect((await db.query<{recipient_id:string}>('SELECT recipient_id FROM public.notifications ORDER BY recipient_id')).rows.map(x=>x.recipient_id)).toEqual([id(1),id(2)]);
    expect((await db.query('SELECT * FROM tnm_private.class_renewal_reminder_events')).rows).toHaveLength(1);
    expect((await db.query<{status:string}>('SELECT status FROM public.tutoring_requests')).rows[0].status).toBe('accepted');
    expect((await db.query<{status:string}>('SELECT status FROM tnm_private.request_tuition_reservations')).rows[0].status).toBe('bound');
    expect((await db.query<{allowed:boolean}>("SELECT has_function_privilege('tnm_backend','tnm_private.notify_due_class_renewal()','EXECUTE') allowed")).rows[0].allowed).toBe(true);
    for(const role of ['anon','authenticated','service_role','supabase_auth_admin'])
      expect((await db.query<{allowed:boolean}>("SELECT has_function_privilege($1,'tnm_private.notify_due_class_renewal()','EXECUTE') allowed",[role])).rows[0].allowed).toBe(false);
  });
  it('does not notify earlier than 48 hours or after the cycle ends',async()=>{
    await db.exec("UPDATE public.request_schedule_slots SET starts_at=starts_at+interval '2 days',ends_at=ends_at+interval '2 days'; UPDATE public.lessons SET starts_at=starts_at+interval '2 days',ends_at=ends_at+interval '2 days'");expect(await run()).toBe(0);
    await db.exec("UPDATE public.request_schedule_slots SET starts_at=starts_at-interval '5 days',ends_at=ends_at-interval '5 days'; UPDATE public.lessons SET starts_at=starts_at-interval '5 days',ends_at=ends_at-interval '5 days'");expect(await run()).toBe(0);
  });
  it('keeps original cancelled lessons in the four-week cycle and excludes effective termination',async()=>{
    await db.exec("UPDATE public.lessons SET status='cancelled' WHERE id='00000000-0000-4000-8000-000000000023'");
    expect((await db.query<{cycle:Date|null}>('SELECT tnm_private.class_renewal_cycle_end($1) cycle',[id(4)])).rows[0].cycle).not.toBeNull();
    await db.query('INSERT INTO tnm_private.class_terminations VALUES ($1,now())',[id(4)]);expect(await run()).toBe(0);
  });
  it('fails closed on malformed or incomplete original schedules',async()=>{
    await db.query("UPDATE public.lessons SET ends_at=ends_at+interval '1 minute' WHERE id=$1",[id(20)]);
    expect((await db.query<{cycle:Date|null}>('SELECT tnm_private.class_renewal_cycle_end($1) cycle',[id(4)])).rows[0].cycle).toBeNull();expect(await run()).toBe(0);
  });
  it('rolls back the durable event if notification insertion fails',async()=>{
    await db.exec("CREATE FUNCTION public.fail_reminder() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$; CREATE TRIGGER fail_reminder BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fail_reminder(); SAVEPOINT before_reminder");
    await expect(run()).rejects.toThrow('injected');await db.exec('ROLLBACK TO SAVEPOINT before_reminder');
    expect((await db.query('SELECT * FROM tnm_private.class_renewal_reminder_events')).rows).toHaveLength(0);
  });
});
