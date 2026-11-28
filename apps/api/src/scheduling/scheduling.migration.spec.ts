import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

describe('Class Post canonical acceptance (isolated PostgreSQL fixture)', () => {
  let scheduleDb: PGlite;

  beforeAll(async () => {
    scheduleDb = new PGlite();
    await scheduleDb.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.tutoring_requests(id integer PRIMARY KEY, class_post_id integer, source_type text,
        status text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.request_schedule_slots(id integer PRIMARY KEY, request_id integer,
        source_class_post_schedule_slot_id integer, status text);
      CREATE TABLE public.confirmed_schedule_slots(request_id integer, source_request_schedule_slot_id integer UNIQUE,
        source_class_post_schedule_slot_id integer, status text);
      CREATE TABLE public.class_post_schedule_slots(id integer PRIMARY KEY, class_post_id integer);
      CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id integer, created_at timestamptz, retired_at timestamptz);
      INSERT INTO public.class_post_schedule_slots VALUES (99, 1), (100, 2);
      INSERT INTO tnm_private.class_post_schedule_proposals VALUES (1, now() - interval '1 minute', NULL);
      INSERT INTO public.tutoring_requests(id,class_post_id,source_type,status)
        VALUES (1,1,'class_application','pending'), (2,1,'class_application','pending'), (3,2,'class_application','pending');
      INSERT INTO public.request_schedule_slots VALUES (1,1,NULL,'proposed'), (2,2,NULL,'proposed'), (3,3,NULL,'proposed');
      INSERT INTO public.confirmed_schedule_slots VALUES (1,1,NULL,'confirmed'), (3,3,NULL,'confirmed');`);
    await scheduleDb.exec(await readFile(new URL('../../../../supabase/migrations/20261128034000_class_application_canonical_schedule_acceptance.sql', import.meta.url), 'utf8'));
    await scheduleDb.exec(`CREATE TRIGGER require_schedule BEFORE UPDATE OF status ON public.tutoring_requests
      FOR EACH ROW EXECUTE FUNCTION public.require_schedule_before_request_accept_v3();`);
  }, 30_000);

  afterAll(async () => { await scheduleDb?.close(); });

  it('accepts canonical request slots without legacy Class Post pointers and still requires every confirmed slot', async () => {
    await expect(scheduleDb.exec("UPDATE public.tutoring_requests SET status='accepted' WHERE id=1")).resolves.toBeDefined();
    await expect(scheduleDb.exec("UPDATE public.tutoring_requests SET status='accepted' WHERE id=2"))
      .rejects.toThrow('Accept requires exactly one confirmed slot');
  });

  it('preserves the legacy fixed-slot pointer requirement', async () => {
    await expect(scheduleDb.exec("UPDATE public.tutoring_requests SET status='accepted' WHERE id=3"))
      .rejects.toThrow('All class schedule slots must be confirmed');
    await scheduleDb.exec('UPDATE public.request_schedule_slots SET source_class_post_schedule_slot_id=100 WHERE id=3');
    await scheduleDb.exec('UPDATE public.confirmed_schedule_slots SET source_class_post_schedule_slot_id=100 WHERE request_id=3');
    await expect(scheduleDb.exec("UPDATE public.tutoring_requests SET status='accepted' WHERE id=3")).resolves.toBeDefined();
  });
});

const tutor = '11111111-1111-4111-8111-111111111111';
const learner = '22222222-2222-4222-8222-222222222222';
const tutorUser = '33333333-3333-4333-8333-333333333333';
const stranger = '44444444-4444-4444-8444-444444444444';
const uuid = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
let db: PGlite;

async function actor(id: string) { await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [id]); }
async function request(id: number, source = 'direct', funded = true) {
  await db.query('INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,status,funded) VALUES($1,$2,$3,$4,\'pending\',$5)', [uuid(id), learner, tutor, source, funded]);
  await db.query(`INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,status)
    SELECT $1,now()+interval '1 day'+n*interval '7 days',now()+interval '1 day 1 hour'+n*interval '7 days','proposed' FROM generate_series(0,3) n`, [uuid(id)]);
}
async function enqueue(id: number, operation = id) {
  const result = await db.query<{ result: { batchId: string; status: string } }>('SELECT tnm_private.enqueue_scheduling_candidate($1,$2,$3) AS result', [tutorUser, uuid(id), uuid(operation + 1000)]);
  return result.rows[0].result;
}
async function claim() {
  const result = await db.query<{ result: { id: string; leaseToken: string; attempt: number; members: unknown[] } | null }>('SELECT tnm_private.claim_scheduling_batch() AS result');
  return result.rows[0].result;
}
async function close(batchId: string, date = '2000-01-01T00:00:00Z') {
  await db.query("UPDATE tnm_private.scheduling_batches SET opened_at=$2::timestamptz,closes_at=$2::timestamptz+interval '1 second' WHERE id=$1", [batchId, date]);
}

describe('V3 durable SQL (isolated PostgreSQL fixture)', () => {
  beforeAll(async () => {
    db = new PGlite();
    // Existing finance routines are represented only by their lock/authorization/funding contracts.
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid REFERENCES public.users(id));
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,source_type text,status text,funded boolean);
      CREATE TABLE public.request_schedule_slots(request_id uuid REFERENCES public.tutoring_requests(id),starts_at timestamptz,ends_at timestamptz,status text);
      CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid,p_authorize boolean) RETURNS public.tutoring_requests
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE r public.tutoring_requests%ROWTYPE;owner_id uuid;
      BEGIN SELECT * INTO r FROM public.tutoring_requests WHERE id=p_request;
       SELECT user_id INTO owner_id FROM public.tutor_profiles WHERE id=r.tutor_id;
       IF r.id IS NULL OR nullif(current_setting('tnm.actor_user_id',true),'')::uuid NOT IN (r.learner_id,owner_id)
        THEN RAISE EXCEPTION 'Not found' USING ERRCODE='TF003'; END IF;
       PERFORM 1 FROM public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE; RETURN r; END $$;
      CREATE FUNCTION tnm_private.assert_request_tuition_reserved(p_request uuid) RETURNS void
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN IF NOT (SELECT funded FROM public.tutoring_requests WHERE id=p_request)
       THEN RAISE EXCEPTION 'Not funded' USING ERRCODE='TF004'; END IF; END $$;`);
    await db.exec(await readFile(new URL('../../../../supabase/migrations/20261020175141_scheduling_v3_microbatches.sql', import.meta.url), 'utf8'));
  }, 30_000);
  beforeEach(async () => {
    await db.exec('RESET ROLE; TRUNCATE tnm_private.scheduling_candidates,tnm_private.scheduling_batches,public.request_schedule_slots,public.tutoring_requests,public.tutor_profiles,public.users CASCADE');
    await db.query('INSERT INTO public.users(id) VALUES($1),($2),($3)', [learner, tutorUser, stranger]);
    await db.query('INSERT INTO public.tutor_profiles(id,user_id) VALUES($1,$2)', [tutor, tutorUser]);
    await actor(tutorUser);
  });
  afterAll(async () => { await db?.close(); });

  it('admits a funded request once and replays the identical operation', async () => {
    await request(1);
    const first = await enqueue(1);
    expect(await enqueue(1)).toEqual(first);
    expect((await db.query('SELECT * FROM tnm_private.scheduling_candidates')).rows).toHaveLength(1);
    await expect(enqueue(1, 2)).rejects.toMatchObject({ code: 'TS002' });
    await request(2);
    await expect(enqueue(2, 1)).rejects.toMatchObject({ code: 'TS002' });
  });

  it('rejects missing actor binding, wrong acceptance owner and unfunded requests', async () => {
    await request(1);
    await actor(learner);
    await expect(enqueue(1)).rejects.toMatchObject({ code: 'TS001' });
    await expect(db.query('SELECT tnm_private.enqueue_scheduling_candidate($1,$2,$3)', [learner, uuid(1), uuid(1001)])).rejects.toMatchObject({ code: 'TS001' });
    await actor(tutorUser);
    await request(2, 'direct', false);
    await expect(enqueue(2)).rejects.toMatchObject({ code: 'TF004' });
  });

  it('requires learner ownership for application/offer acceptance', async () => {
    await request(1, 'class_application');
    await expect(enqueue(1)).rejects.toMatchObject({ code: 'TS001' });
    await actor(learner);
    const result = await db.query<{ result: { status: string } }>('SELECT tnm_private.enqueue_scheduling_candidate($1,$2,$3) AS result', [learner, uuid(1), uuid(1001)]);
    expect(result.rows[0].result.status).toBe('queued');
  });

  it('groups five arrivals in one fixed window and never claims it early', async () => {
    for (let id = 1; id <= 5; id++) await request(id);
    const receipts = [];
    for (let id = 1; id <= 5; id++) receipts.push(await enqueue(id));
    expect(new Set(receipts.map(item => item.batchId)).size).toBe(1);
    const intervals = await db.query<{ ms: number }>('SELECT extract(epoch FROM closes_at-opened_at)*1000 AS ms FROM tnm_private.scheduling_batches');
    expect(Number(intervals.rows[0].ms)).toBe(1000);
    expect(await claim()).toBeNull();
    await close(receipts[0].batchId);
    expect((await claim())?.members).toHaveLength(5);
  });

  it('keeps newer batches behind older leases and recovers expired leases after restart', async () => {
    await request(1); const first = await enqueue(1); await close(first.batchId);
    await request(2); const second = await enqueue(2); await close(second.batchId, '2000-01-02T00:00:00Z');
    const original = await claim();
    expect(original?.id).toBe(first.batchId);
    expect(await claim()).toBeNull();
    await db.query("UPDATE tnm_private.scheduling_batches SET lease_until=now()-interval '1 second' WHERE id=$1", [first.batchId]);
    const recovered = await claim();
    expect(recovered?.id).toBe(first.batchId);
    expect(recovered?.attempt).toBe(2);
    expect(recovered?.leaseToken).not.toBe(original?.leaseToken);
    await expect(db.query('SELECT tnm_private.assert_scheduling_lease($1,$2)', [first.batchId, original?.leaseToken])).rejects.toMatchObject({ code: 'TS004' });
  });

  it('caps failed attempts without accepting anything, then permits the next batch', async () => {
    await request(1); const first = await enqueue(1); await close(first.batchId);
    await request(2); const second = await enqueue(2); await close(second.batchId, '2000-01-02T00:00:00Z');
    for (let attempt = 1; attempt <= 3; attempt++) {
      const work = await claim(); expect(work?.attempt).toBe(attempt);
      await db.query("SELECT tnm_private.retry_scheduling_batch($1,$2,'SCHEDULING_TIMEOUT')", [work?.id, work?.leaseToken]);
      await db.query("UPDATE tnm_private.scheduling_batches SET retry_after='-infinity' WHERE id=$1", [first.batchId]);
    }
    expect((await claim())?.id).toBe(second.batchId);
    expect((await db.query<{ status: string }>('SELECT status FROM tnm_private.scheduling_batches WHERE id=$1', [first.batchId])).rows[0].status).toBe('failed');
    expect((await db.query<{ status: string }>('SELECT status FROM public.tutoring_requests WHERE id=$1', [uuid(1)])).rows[0].status).toBe('pending');
  });

  it('requires proven winners already committed and preserves rollback on failure', async () => {
    await request(1); const receipt = await enqueue(1); await close(receipt.batchId);
    const work = await claim();
    const result = JSON.stringify({ winnerIds: [uuid(1)], provenOptimal: true });
    await expect(db.query('SELECT tnm_private.complete_scheduling_batch($1,$2,$3)', [work?.id, work?.leaseToken, result])).rejects.toMatchObject({ code: 'TS005' });
    await db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1", [uuid(1)]);
    await expect(db.query('SELECT tnm_private.complete_scheduling_batch($1,$2,$3)', [work?.id, work?.leaseToken, JSON.stringify({ winnerIds: [uuid(1)], provenOptimal: false })])).rejects.toMatchObject({ code: 'TS005' });
    await expect(db.query('SELECT tnm_private.complete_scheduling_batch($1,$2,$3)', [work?.id, work?.leaseToken, JSON.stringify({ winnerIds: [], provenOptimal: true })])).rejects.toMatchObject({ code: 'TS005' });
    await db.query("UPDATE public.tutoring_requests SET status='pending' WHERE id=$1", [uuid(1)]);
    await db.exec('BEGIN');
    await db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1", [uuid(1)]);
    await db.query('SELECT tnm_private.complete_scheduling_batch($1,$2,$3)', [work?.id, work?.leaseToken, result]);
    await db.exec('ROLLBACK');
    expect((await db.query<{ status: string }>('SELECT status FROM tnm_private.scheduling_batches WHERE id=$1', [work?.id])).rows[0].status).toBe('processing');
    expect((await db.query<{ status: string }>('SELECT status FROM public.tutoring_requests WHERE id=$1', [uuid(1)])).rows[0].status).toBe('pending');
  });

  it('denies client execution and direct backend table writes', async () => {
    await db.exec('SET ROLE anon');
    await expect(db.query('SELECT tnm_private.claim_scheduling_batch()')).rejects.toMatchObject({ code: '42501' });
    await db.exec('RESET ROLE; SET ROLE tnm_backend');
    await expect(db.query('SELECT * FROM tnm_private.scheduling_batches')).rejects.toMatchObject({ code: '42501' });
    expect((await db.query<{ result: unknown }>('SELECT tnm_private.claim_scheduling_batch() AS result')).rows[0].result).toBeNull();
  });
});
