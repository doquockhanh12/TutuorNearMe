import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(new URL('../../../../supabase/migrations/20261128005736_handle_due_class_settlement_sandbox.sql', import.meta.url), 'utf8');
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const admin = '00000000-0000-4000-8000-000000000003';
const adminSession = '00000000-0000-4000-8000-000000000004';

it('persists retry backoff and routes an unreconciled class to audit without blocking later candidates', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE tnm_private.class_financial_closeouts(request_id uuid PRIMARY KEY,closed_at timestamptz);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      INSERT INTO public.users VALUES ('${admin}','admin','active');
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid)
      RETURNS TABLE(account_id uuid,role text,expires_at timestamptz) LANGUAGE sql AS $session$
        SELECT '${admin}'::uuid,'admin'::text,now()+interval '1 hour' WHERE $1='${adminSession}'::uuid
      $session$;
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
      CREATE FUNCTION tnm_private.class_settlement_post_clean(uuid) RETURNS uuid LANGUAGE plpgsql AS $fixture$
      BEGIN
        IF $1='${first}'::uuid THEN RAISE EXCEPTION 'fixture lock timeout' USING ERRCODE='55P03'; END IF;
        INSERT INTO tnm_private.class_financial_settlements VALUES ($1);
        RETURN $1;
      END;
      $fixture$;
      INSERT INTO tnm_private.class_financial_closeouts VALUES
        ('${first}',now()-interval '2 days'),('${second}',now()-interval '2 days');
    `);
    await db.exec(migration);
    const run = async () => (await db.query(
      'SELECT * FROM tnm_private.try_settle_next_sandbox_class(NULL)',
    )).rows;
    expect(await run()).toEqual([{ request_id:first,posted:false }]);
    expect(await run()).toEqual([{ request_id:second,posted:true }]);
    expect(await run()).toEqual([]);
    for (const [attempt, delay] of [1,5,15,30].entries()) {
      expect((await db.query(`SELECT failure_count, extract(epoch FROM retry_at-updated_at)::integer/60 AS minutes
        FROM tnm_private.class_settlement_worker_retries`)).rows).toEqual([{ failure_count:attempt+1,minutes:delay }]);
      await db.exec("UPDATE tnm_private.class_settlement_worker_retries SET retry_at=now()-interval '1 second'");
      expect(await run()).toEqual([{ request_id:first,posted:false }]);
    }
    expect(await run()).toEqual([]);
    expect((await db.query('SELECT failure_count,reconciliation_required FROM tnm_private.class_settlement_worker_retries')).rows)
      .toEqual([{ failure_count:5,reconciliation_required:true }]);
    expect((await db.query('SELECT action,entity_id FROM public.audit_logs')).rows)
      .toEqual([{ action:'class.settlement.reconciliation_required',entity_id:first }]);
    expect((await db.query('SELECT recipient_id,type FROM public.notifications')).rows)
      .toEqual([{ recipient_id:admin,type:'class_settlement_reconciliation' }]);
    const adminRead = () => db.query(
      "SELECT request_id,failure_count FROM tnm_private.admin_class_settlement_reconciliation($1,$2,NULL,NULL,'desc',20,0)",
      [admin,adminSession],
    );
    await expect(adminRead()).rejects.toMatchObject({ code:'42501' });
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [admin]);
    expect((await adminRead()).rows).toEqual([{ request_id:first,failure_count:5 }]);
  } finally {
    await db.close();
  }
}, 25_000);
