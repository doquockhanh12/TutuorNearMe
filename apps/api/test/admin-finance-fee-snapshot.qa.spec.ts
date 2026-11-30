import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migrations = new URL('../../../supabase/migrations/', import.meta.url);
const existing = readFileSync(new URL('20261128005736_handle_due_class_settlement_sandbox.sql', migrations), 'utf8');
const newReader = readFileSync(new URL('20261201090100_admin_finance_fee_snapshot_read.sql', migrations), 'utf8');
const readerName = 'CREATE FUNCTION tnm_private.admin_class_settlement_reconciliation(';
const originalReader = existing.slice(existing.indexOf(readerName)).split('REVOKE ALL ON FUNCTION')[0];

it('SA-09 joins the frozen fees on the authorized Admin Finance reconciliation page', async () => {
  const db = new PGlite();
  const admin = '11111111-1111-4111-8111-111111111111';
  const owner = '22222222-2222-4222-8222-222222222222';
  const first = '33333333-3333-4333-8333-333333333333';
  const second = '44444444-4444-4444-8444-444444444444';
  const outsideReconciliation = '55555555-5555-4555-8555-555555555555';
  const query = `SELECT request_id, failure_count, platform_fee_bps_snapshot
      FROM tnm_private.admin_class_reconciliation_with_fee($1,$1,null,null,$2,$3,$4)`;

  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users (id uuid PRIMARY KEY, role text NOT NULL, status text NOT NULL);
      CREATE TABLE tnm_private.class_settlement_worker_retries (request_id uuid PRIMARY KEY, failure_count int NOT NULL,
        updated_at timestamptz NOT NULL, reconciliation_required boolean NOT NULL);
      CREATE TABLE tnm_private.class_fee_snapshots (request_id uuid PRIMARY KEY, platform_fee_bps int NOT NULL);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid)
      RETURNS TABLE (account_id uuid, role text, expires_at timestamptz)
      LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
        SELECT u.id, u.role, CURRENT_TIMESTAMP + interval '1 day'
        FROM public.users u WHERE u.id = p_session
      $$;
    `);
    await db.exec(originalReader);
    await db.exec(newReader);
    await db.query(`INSERT INTO public.users(id,role,status) VALUES ($1,'admin','active'),($2,'super_admin','active')`, [admin,owner]);
    await db.query(`INSERT INTO tnm_private.class_settlement_worker_retries VALUES
      ($1,3,'2026-11-28T00:00:00Z',true),($2,5,'2026-11-29T00:00:00Z',true),($3,1,'2026-11-30T00:00:00Z',false)`,
      [first,second,outsideReconciliation]);
    await db.query(`INSERT INTO tnm_private.class_fee_snapshots VALUES ($1,1000),($2,2000)`, [first,outsideReconciliation]);

    await db.transaction(async tx => {
      await tx.exec(`SET LOCAL ROLE tnm_backend`);
      await tx.query(`SELECT set_config('tnm.actor_user_id',$1,true)`, [admin]);
      expect((await tx.query(query, [admin,'desc',5,0])).rows).toEqual([
        { request_id: second, failure_count: 5, platform_fee_bps_snapshot: null },
        { request_id: first, failure_count: 3, platform_fee_bps_snapshot: 1000 },
      ]);
      expect((await tx.query(query, [admin,'asc',1,1])).rows).toEqual([
        { request_id: second, failure_count: 5, platform_fee_bps_snapshot: null },
      ]);
    });

    await expect(db.transaction(async tx => {
      await tx.exec(`SET LOCAL ROLE tnm_backend`);
      await tx.query(`SELECT set_config('tnm.actor_user_id',$1,true)`, [owner]);
      return tx.query(query, [owner,'desc',5,0]);
    })).rejects.toMatchObject({ code: '42501' });
  } finally {
    await db.close();
  }
}, 60_000);
