import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [superAdmin, admin, tutor, learner, superSession, adminSession, tutorSession, beforeRequest, laterRequest] =
  Array.from({ length: 9 }, (_, i) => uuid(i + 1));

describe('Super Admin settings and audit SQL migration', () => {
  let db: PGlite;
  const settings = (actor: string, session: string) => db.query<{ data: { platformFeeBps: number; revision: string } }>(
    'SELECT tnm_private.super_admin_get_settings($1,$2) AS data', [actor, session]);
  const write = (currentRevision: string, fee: number) => db.query<{ data: { platformFeeBps: number; revision: string } }>(
    'SELECT tnm_private.super_admin_update_settings($1,$2,$3,$4,$5) AS data',
    [superAdmin, superSession, fee, currentRevision, 'Approved historical fixture']);
  const audit = () => db.query<{ data: Record<string, unknown> }>(
    `SELECT tnm_private.super_admin_list_audit($1,$2,$1,'super_admin',
      'super_admin.settings.platform_fee.update','platform_settings',NULL,NULL,NULL,10,0) AS data`, [superAdmin, superSession]);

  async function scopedActor(actor: string) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actor]);
    await db.exec('SET LOCAL ROLE tnm_backend');
  }

  async function rejectsWithCode(fn: () => Promise<unknown>, code: string) {
    await db.exec('SAVEPOINT denied');
    try { await expect(fn()).rejects.toMatchObject({ code }); }
    finally { await db.exec('ROLLBACK TO SAVEPOINT denied; RELEASE SAVEPOINT denied'); }
  }

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend, anon, authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text NOT NULL, status text NOT NULL);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid NOT NULL);
      CREATE TABLE public.user_identity_documents(id uuid PRIMARY KEY, user_id uuid NOT NULL);
      CREATE TABLE public.issues(id uuid PRIMARY KEY);
      CREATE TABLE public.account_restrictions(user_id uuid, restriction_type text, lifted_at timestamptz, starts_at timestamptz, ends_at timestamptz);
      CREATE TABLE public.audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id uuid,
        action varchar(100) NOT NULL, entity_type varchar(80), entity_id uuid, correlation_id uuid,
        before_data jsonb, after_data jsonb, metadata jsonb DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT clock_timestamp());
      CREATE TABLE public.platform_settings(key text PRIMARY KEY, value jsonb NOT NULL, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
      CREATE POLICY tnm_backend_read ON public.platform_settings FOR SELECT TO tnm_backend USING (true);
      GRANT SELECT ON public.platform_settings TO tnm_backend;
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_settings, public.audit_logs TO service_role;
      CREATE FUNCTION public.enforce_admin_actor_columns() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.updated_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.users WHERE id=NEW.updated_by AND role='admin')
        THEN RAISE EXCEPTION 'Expected an Admin actor'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER platform_settings_admin_actor_trg BEFORE INSERT OR UPDATE OF updated_by ON public.platform_settings
        FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_actor_columns('updated_by');
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at:=now(); RETURN NEW; END $$;
      CREATE TRIGGER platform_settings_set_updated_at_trg BEFORE UPDATE ON public.platform_settings
        FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
      CREATE TABLE tnm_private.fixture_sessions(session_id uuid PRIMARY KEY, account_id uuid, revoked_at timestamptz);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid, role text)
        LANGUAGE sql SECURITY DEFINER AS $$ SELECT s.account_id,u.role FROM tnm_private.fixture_sessions s JOIN public.users u ON u.id=s.account_id
        WHERE s.session_id=p_session AND s.revoked_at IS NULL AND u.status='active' $$;
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
        SELECT EXISTS(SELECT 1 FROM public.users WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND role='admin' AND status='active') $$;
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY, tutor_id uuid, learner_id uuid, source_type text, status text,
        class_application_id uuid, class_post_id uuid, commercial_offer_id uuid);
      CREATE TABLE tnm_private.direct_request_consents(request_id uuid, tutor_user_id uuid);
      CREATE TABLE public.class_applications(id uuid, tutor_id uuid, class_post_id uuid, status text, platform_fee_bps_snapshot integer);
      CREATE TABLE public.commercial_offers(id uuid, learner_user_id uuid, tutor_user_id uuid, status text);
      INSERT INTO public.platform_settings(key,value) VALUES ('platform_fee_bps', '1000'), ('unrelated_setting', '{}');
    `);
    await db.query("INSERT INTO public.users VALUES ($1,'super_admin','active'),($2,'admin','active'),($3,'tutor','active'),($4,'learner','active')",
      [superAdmin, admin, tutor, learner]);
    await db.query('INSERT INTO tnm_private.fixture_sessions VALUES ($1,$2,NULL),($3,$4,NULL),($5,$6,NULL)',
      [superSession, superAdmin, adminSession, admin, tutorSession, tutor]);
    const priorSuper = migration('20261016184951_super_admin_management_v1');
    await db.exec(priorSuper.slice(priorSuper.indexOf('CREATE OR REPLACE FUNCTION tnm_private.assert_super_admin_actor'),
      priorSuper.indexOf('-- One atomic status transition')));
    await db.exec(migration('20261016205759_admin_user_status_audited_v1'));
    await db.exec(migration('20261127191315_prospective_class_fee_snapshot'));
    await db.exec(migration('20261201090000_admin_super_admin_boundaries'));
  }, 30_000);
  beforeEach(async () => { await db.exec('BEGIN'); });
  afterEach(async () => { await db.exec('ROLLBACK'); });
  afterAll(async () => { await db?.close(); });

  it('updates the official fee with a new revision and atomically records its audit', async () => {
    await scopedActor(superAdmin);
    const original = (await settings(superAdmin, superSession)).rows[0].data;
    const changed = (await write(original.revision, 2000)).rows[0].data;
    expect(changed).toMatchObject({ platformFeeBps: 2000, accountSafety: { editable: false } });
    expect(changed.revision).not.toBe(original.revision);
    expect((await audit()).rows).toMatchObject([{ data: {
      actorId: superAdmin, actorRole: 'super_admin', result: 'succeeded',
      before: { platformFeeBps: 1000, revision: original.revision }, after: { platformFeeBps: 2000, revision: changed.revision },
    } }]);
    await rejectsWithCode(() => write(original.revision, 3000), 'PT409');
    await rejectsWithCode(() => write(changed.revision, 10001), '22023');
    expect((await audit()).rows).toHaveLength(1);
  });

  it('keeps previously captured class terms and uses the new fee for a subsequent consent', async () => {
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$1)', [tutor]);
    await db.query("INSERT INTO public.tutoring_requests(id,tutor_id,learner_id,source_type,status) VALUES ($1,$2,$3,'direct','pending'),($4,$2,$3,'direct','pending')",
      [beforeRequest, tutor, learner, laterRequest]);
    await db.query('INSERT INTO tnm_private.direct_request_consents VALUES ($1,$2)', [beforeRequest, tutor]);
    await scopedActor(superAdmin);
    const original = (await settings(superAdmin, superSession)).rows[0].data;
    await write(original.revision, 2000);
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO tnm_private.direct_request_consents VALUES ($1,$2)', [laterRequest, tutor]);
    expect((await db.query('SELECT request_id,platform_fee_bps FROM tnm_private.class_fee_snapshots ORDER BY request_id')).rows)
      .toEqual([{ request_id: beforeRequest, platform_fee_bps: 1000 }, { request_id: laterRequest, platform_fee_bps: 2000 }]);
  });

  it('rolls back the fee and revision if the audit write fails', async () => {
    await db.exec("ALTER TABLE public.audit_logs ADD CHECK (action <> 'super_admin.settings.platform_fee.update')");
    await scopedActor(superAdmin);
    const original = (await settings(superAdmin, superSession)).rows[0].data;
    await rejectsWithCode(() => write(original.revision, 2000), '23514');
    expect((await settings(superAdmin, superSession)).rows[0].data).toEqual(original);
    expect((await audit()).rows).toHaveLength(0);
  });

  it('binds the system methods to the active Super Admin session', async () => {
    await scopedActor(admin);
    await rejectsWithCode(() => settings(admin, adminSession), '42501');
    await rejectsWithCode(() => audit(), '42501');
    await scopedActor(tutor);
    await rejectsWithCode(() => settings(tutor, tutorSession), '42501');
    await scopedActor(superAdmin);
    await rejectsWithCode(() => settings(superAdmin, adminSession), '42501');
    await db.exec('RESET ROLE');
    await db.query('UPDATE tnm_private.fixture_sessions SET revoked_at=now() WHERE session_id=$1', [superSession]);
    await scopedActor(superAdmin);
    await rejectsWithCode(() => settings(superAdmin, superSession), '42501');
  });

  it('continues learner/tutor case history and hides management targets from Admin', async () => {
    await scopedActor(admin);
    const status = (target: string) => db.query(
      "SELECT * FROM tnm_private.admin_set_user_status($1,$2,'suspended','Approved moderation fixture')", [admin, target]);
    const history = (scope: string, target: string | null) => db.query(
      'SELECT * FROM tnm_private.admin_audit_history($1,$2,$3,10,0)', [admin, scope, target]);
    await rejectsWithCode(() => status(admin), 'P0002');
    await rejectsWithCode(() => status(superAdmin), 'P0002');
    await rejectsWithCode(() => status(uuid(99)), 'P0002');
    await rejectsWithCode(() => history('all', null), '42501');
    await rejectsWithCode(() => history('users', superAdmin), 'P0002');
    expect((await status(learner)).rows).toEqual([{ updated_id: learner, updated_status: 'suspended' }]);
    expect((await history('users', learner)).rows).toMatchObject([{ action: 'admin.user.suspend', actor_user_id: admin }]);
  });

  it('provides only the safe audit projection and scoped fee read grants', async () => {
    await db.query(`INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,metadata)
      VALUES ($1,'admin.case.review','issues',$2,'{"internalNote":"restricted"}','{"result":"internal descriptor"}')`, [admin, learner]);
    await scopedActor(superAdmin);
    const result = await db.query<{ data: Record<string, unknown> }>(
      "SELECT tnm_private.super_admin_list_audit($1,$2,$3,'admin','admin.case.review','issues',$4,NULL,NULL,10,0) AS data",
      [superAdmin, superSession, admin, learner]);
    expect(result.rows).toMatchObject([{ data: { actorRole: 'admin', result: 'recorded', before: null, after: null } }]);
    expect(JSON.stringify(result.rows)).not.toContain('restricted');
    const grants = (await db.query(`SELECT has_table_privilege('tnm_backend','public.audit_logs','SELECT') AS backend_audit,
      has_table_privilege('service_role','public.audit_logs','SELECT') AS service_audit,
      has_function_privilege('authenticated','tnm_private.super_admin_get_settings(uuid,uuid)','EXECUTE') AS client_rpc,
      has_table_privilege('tnm_backend','public.platform_settings','UPDATE') AS backend_fee_write`)).rows[0];
    expect(grants).toEqual({ backend_audit: false, service_audit: false, client_rpc: false, backend_fee_write: false });
    expect((await db.query('SELECT key,value FROM public.platform_settings')).rows).toEqual([{ key: 'platform_fee_bps', value: 1000 }]);
  });
});
