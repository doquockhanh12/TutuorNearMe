import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const load = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [learner, tutor, otherLearner, profile, selectedPost, acceptedPost, standalonePost] = [1, 2, 3, 4, 5, 6, 7].map(id);
const [selected, accepted, standalone, pendingRequest, acceptedRequest, unrelatedRequest] = [8, 9, 10, 11, 12, 13].map(id);

describe('restricted pending class cleanup', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY, status text DEFAULT 'active');
      CREATE TABLE public.account_restrictions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid, starts_at timestamptz, restriction_type text, lifted_at timestamptz, ends_at timestamptz);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.class_posts(id uuid PRIMARY KEY,learner_id uuid,status text,selected_application_id uuid);
      CREATE TABLE public.class_applications(id uuid PRIMARY KEY,class_post_id uuid,tutor_id uuid,status text
        CONSTRAINT class_applications_status_v3_ck CHECK(status IN ('submitted','selected','rejected','withdrawn','expired','schedule_conflict')),
        proposed_fee_minor bigint,currency char(3),platform_fee_bps_snapshot integer,offering_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,class_post_id uuid,
        class_application_id uuid,status text,cancelled_at timestamptz);
      CREATE TABLE public.lessons(request_id uuid);
      CREATE TABLE public.confirmed_schedule_slots(request_id uuid);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text);
      CREATE TABLE tnm_private.direct_request_consents(request_id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid);
      CREATE TABLE tnm_private.fixture_refunds(request_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS 'SELECT';
      CREATE FUNCTION tnm_private.class_restriction_active(uuid,boolean) RETURNS boolean LANGUAGE sql AS $$
        SELECT EXISTS(SELECT 1 FROM public.account_restrictions ar WHERE ar.user_id=$1
          AND ar.starts_at <= clock_timestamp() AND ar.lifted_at IS NULL
          AND (ar.ends_at IS NULL OR ar.ends_at > clock_timestamp())
          AND ar.restriction_type='cannot_accept_classes')
      $$;
      CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v4(uuid,uuid) RETURNS jsonb
      LANGUAGE sql SECURITY DEFINER AS $$
        SELECT jsonb_build_object('requests',coalesce(jsonb_agg(r.data || jsonb_build_object('contractValid',true
          AND NOT tnm_private.class_restriction_active((r.data->>'learner_id')::uuid,false))),'[]'::jsonb))
        FROM (SELECT to_jsonb(q) AS data FROM public.tutoring_requests q WHERE class_post_id = $1) r
      $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(uuid,boolean) RETURNS public.tutoring_requests LANGUAGE sql AS $$
        SELECT r FROM public.tutoring_requests r WHERE r.id=$1 FOR UPDATE
      $$;
      CREATE FUNCTION tnm_private.release_request_tuition(uuid,boolean) RETURNS boolean LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE tnm_private.request_tuition_reservations f SET status='refunded'
        WHERE f.request_id=$1 AND f.status='reserved';
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO tnm_private.fixture_refunds VALUES($1);
        RETURN true;
      END $$;
    `);
    const prior = load('20261127161907_pending_request_deadlines.sql');
    for (const start of [
      'CREATE OR REPLACE FUNCTION public.guard_selected_application_source()',
      'CREATE OR REPLACE FUNCTION tnm_private.release_terminal_request_tuition()',
    ]) {
      const offset = prior.indexOf(start);
      await db.exec(prior.slice(offset, prior.indexOf('END $$;', offset) + 'END $$;'.length));
    }
    await db.exec(`
      CREATE TRIGGER guard_source BEFORE UPDATE OR DELETE ON public.class_applications
        FOR EACH ROW EXECUTE FUNCTION public.guard_selected_application_source();
      CREATE TRIGGER release_hold AFTER UPDATE OF status ON public.tutoring_requests
        FOR EACH ROW EXECUTE FUNCTION tnm_private.release_terminal_request_tuition();
    `);
    await db.exec(load('20261128010742_restricted_pending_class_cleanup.sql'));
    await db.exec(load('20261129110000_preserve_restricted_class_cleanup_targets.sql'));
  }, 60_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec(`
      BEGIN;
      INSERT INTO public.users(id) VALUES('${learner}'),('${tutor}'),('${otherLearner}');
      INSERT INTO public.tutor_profiles VALUES('${profile}','${tutor}');
      INSERT INTO public.class_posts VALUES
        ('${selectedPost}','${learner}','open','${selected}'),
        ('${acceptedPost}','${learner}','matched','${accepted}'),
        ('${standalonePost}','${learner}','open',NULL);
      INSERT INTO public.class_applications(id,class_post_id,tutor_id,status) VALUES
        ('${selected}','${selectedPost}','${profile}','selected'),
        ('${accepted}','${acceptedPost}','${profile}','selected'),
        ('${standalone}','${standalonePost}','${profile}','submitted');
      INSERT INTO public.tutoring_requests VALUES
        ('${pendingRequest}','${learner}','${profile}','${selectedPost}','${selected}','pending',NULL),
        ('${acceptedRequest}','${learner}','${profile}','${acceptedPost}','${accepted}','accepted',NULL),
        ('${unrelatedRequest}','${otherLearner}','${profile}',NULL,NULL,'pending',NULL);
      INSERT INTO tnm_private.request_tuition_reservations VALUES
        ('${pendingRequest}','reserved'),('${acceptedRequest}','bound');
    `);
  });
  afterEach(async () => { await db.exec('ROLLBACK'); });

  const restrict = (account: string, type = 'cannot_accept_classes') =>
    db.query("INSERT INTO public.account_restrictions(user_id,starts_at,restriction_type) VALUES($1,clock_timestamp()-interval '1 second',$2)", [account, type]);
  const close = (kind: number | null = null, cursor: string | null = null) => db.query<{
    kind: number; relationship_id: string; outcome: string;
  }>('SELECT * FROM tnm_private.close_next_restricted_class_relationship($1,$2)', [kind, cursor]);

  it('cancels a linked pending request and standalone application, releases one hold and preserves accepted rows', async () => {
    await restrict(learner);
    expect((await close()).rows).toEqual([{ kind: 0, relationship_id: pendingRequest, outcome: 'cancelled' }]);
    expect((await close(0, pendingRequest)).rows).toEqual([{ kind: 1, relationship_id: standalone, outcome: 'cancelled' }]);
    expect((await close()).rows).toEqual([]);
    expect((await db.query('SELECT id,status FROM public.class_applications ORDER BY id')).rows).toEqual([
      { id: selected, status: 'cancelled' }, { id: accepted, status: 'selected' }, { id: standalone, status: 'cancelled' },
    ]);
    expect((await db.query('SELECT id,status FROM public.tutoring_requests ORDER BY id')).rows).toEqual([
      { id: pendingRequest, status: 'cancelled' }, { id: acceptedRequest, status: 'accepted' }, { id: unrelatedRequest, status: 'pending' },
    ]);
    expect((await db.query('SELECT selected_application_id FROM public.class_posts WHERE id=$1', [selectedPost])).rows)
      .toEqual([{ selected_application_id: null }]);
    expect((await db.query('SELECT * FROM tnm_private.fixture_refunds')).rows).toEqual([{ request_id: pendingRequest }]);
    expect((await db.query('SELECT status FROM tnm_private.request_tuition_reservations WHERE request_id=$1', [acceptedRequest])).rows)
      .toEqual([{ status: 'bound' }]);
    expect((await db.query('SELECT count(*)::int AS n FROM public.users WHERE status=\'active\'')).rows).toEqual([{ n: 3 }]);
  });

  it('leaves bound or mismatched pending funds intact and continues the restricted tutor scan', async () => {
    await restrict(tutor);
    await db.query("UPDATE tnm_private.request_tuition_reservations SET status='bound' WHERE request_id=$1", [pendingRequest]);
    expect((await close()).rows).toEqual([{ kind: 0, relationship_id: pendingRequest, outcome: 'reconciliation_required' }]);
    expect((await close(0, pendingRequest)).rows).toEqual([{ kind: 0, relationship_id: unrelatedRequest, outcome: 'cancelled' }]);
    expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [pendingRequest])).rows)
      .toEqual([{ status: 'pending' }]);
    expect((await db.query('SELECT * FROM tnm_private.fixture_refunds')).rows).toEqual([]);
  });

  it('does not cancel under posting-only restrictions or grant browser access', async () => {
    await restrict(learner, 'cannot_post_classes');
    expect((await close()).rows).toEqual([]);
    expect((await db.query(`SELECT has_function_privilege('authenticated',
      'tnm_private.close_next_restricted_class_relationship(integer,uuid)','EXECUTE') AS allowed`)).rows)
      .toEqual([{ allowed: false }]);
  });

  it('keeps exact decision-time cleanup targets after lift without blocking restored account work', async () => {
    await restrict(learner);
    await db.query('UPDATE public.account_restrictions SET lifted_at=clock_timestamp() WHERE user_id=$1',[learner]);
    await db.query('INSERT INTO public.tutoring_requests VALUES($1,$2,$3,NULL,NULL,\'pending\',NULL)',[id(14),learner,profile]);
    await db.query('INSERT INTO public.class_applications(id,class_post_id,tutor_id,status) VALUES($1,$2,$3,\'submitted\')',
      [id(15),standalonePost,profile]);

    const blocked = async (sql: string, params: string[]) => {
      await db.exec('SAVEPOINT denied');
      await expect(db.query(sql,params)).rejects.toMatchObject({code:'TF004'});
      await db.exec('ROLLBACK TO SAVEPOINT denied');
    };
    await blocked("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1",[pendingRequest]);
    await blocked('INSERT INTO public.confirmed_schedule_slots VALUES($1)',[pendingRequest]);
    await blocked('INSERT INTO tnm_private.direct_request_consents VALUES($1)',[pendingRequest]);
    await blocked("INSERT INTO tnm_private.request_tuition_reservations VALUES($1,'reserved')",[pendingRequest]);
    await blocked("UPDATE public.class_applications SET status='selected' WHERE id=$1",[standalone]);
    const snapshot = (await db.query<{data:{requests:Array<{contractValid:boolean}>}}>(
      'SELECT tnm_private.scheduling_batch_snapshot_v4($1,$2) AS data',[selectedPost,id(30)])).rows[0].data;
    expect(snapshot.requests).toEqual([expect.objectContaining({contractValid:false})]);

    expect((await close()).rows).toEqual([{kind:0,relationship_id:pendingRequest,outcome:'cancelled'}]);
    expect((await close()).rows).toEqual([{kind:1,relationship_id:standalone,outcome:'cancelled'}]);
    expect((await close()).rows).toEqual([]);
    expect((await db.query('SELECT request_id FROM tnm_private.fixture_refunds')).rows).toEqual([{request_id:pendingRequest}]);
    expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[id(14)])).rows).toEqual([{status:'pending'}]);
    expect((await db.query('SELECT status FROM public.class_applications WHERE id=$1',[id(15)])).rows).toEqual([{status:'submitted'}]);
    await db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1",[id(14)]);
    await db.query("UPDATE public.class_applications SET status='selected' WHERE id=$1",[id(15)]);
  });

  it('retains pending cleanup after a restriction naturally expires', async () => {
    await db.query(`INSERT INTO public.account_restrictions(user_id,starts_at,restriction_type,ends_at)
      VALUES($1,clock_timestamp()-interval '1 day','cannot_accept_classes',clock_timestamp()+interval '200 milliseconds')`,[learner]);
    await db.query('SELECT pg_sleep(0.25)');
    expect((await db.query<{active:boolean}>('SELECT tnm_private.class_restriction_active($1,false) AS active',[learner])).rows)
      .toEqual([{active:false}]);
    expect((await close()).rows).toEqual([{kind:0,relationship_id:pendingRequest,outcome:'cancelled'}]);
    expect((await close()).rows).toEqual([{kind:1,relationship_id:standalone,outcome:'cancelled'}]);
  });

  it('keeps durable cleanup records and their writers private', async () => {
    const {rows} = await db.query(
      `SELECT has_table_privilege('tnm_backend','tnm_private.restricted_class_cleanup_targets','SELECT') AS read,
        has_function_privilege('tnm_backend','tnm_private.record_restricted_class_cleanup_targets(uuid,uuid)','EXECUTE') AS call`);
    expect(rows).toEqual([{read:false,call:false}]);
  });
});
