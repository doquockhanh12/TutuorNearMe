import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { ConfigService } from '@nestjs/config';
import { describe,expect,it,vi } from 'vitest';
import { PaymentsService } from './payments.service.js';

const id = (i: number) => `70000000-0000-4000-8000-${String(i).padStart(12,'0')}`;

describe('local sandbox provider dispatch scheduling', () => {
  it('claims at most ten aged operations and lets a later operation progress while previous leases wait', async () => {
    const db=new PGlite();
    try {
      await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin;
        CREATE ROLE tnm_backend;
        CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
        CREATE TABLE tnm_private.wallet_sandbox_config(enabled boolean);
        CREATE TABLE tnm_private.wallet_sandbox_operations(id uuid PRIMARY KEY,kind text,status text,
          created_at timestamptz,amount_minor bigint,currency varchar);
        INSERT INTO tnm_private.wallet_sandbox_config VALUES (true);
        CREATE FUNCTION tnm_private.wallet_sandbox_pending() RETURNS TABLE(id uuid,amount text,currency text)
          LANGUAGE sql AS $$ SELECT NULL::uuid,NULL::text,NULL::text WHERE false $$;`);
      const migration=readFileSync(new URL('../../../../supabase/migrations/20261129112000_fair_sandbox_provider_dispatch.sql',import.meta.url),'utf8');
      await db.exec(migration);
      for (let i=1;i<=12;i++) await db.query(`INSERT INTO tnm_private.wallet_sandbox_operations
        VALUES($1,'deposit','pending',clock_timestamp()-interval '5 minutes'+make_interval(secs=>$2),100,'VND')`,[id(i),i]);
      await db.query(`INSERT INTO tnm_private.wallet_sandbox_operations VALUES
        ($1,'payout','paid',clock_timestamp()-interval '1 hour',100,'VND'),
        ($2,'deposit','pending',clock_timestamp(),100,'VND'),
        ($3,'escrow','pending',clock_timestamp()-interval '1 hour',100,'VND')`,[id(13),id(14),id(15)]);
      const claim=async ()=>{
        await db.exec('SET ROLE tnm_backend');
        try { return (await db.query<{id:string}>('SELECT * FROM tnm_private.wallet_sandbox_pending()')).rows.map(row=>row.id); }
        finally { await db.exec('RESET ROLE'); }
      };
      expect(await claim()).toEqual(Array.from({length:10},(_,index)=>id(index+1)));
      expect(await claim()).toEqual([id(11),id(12)]);
      expect(await claim()).toEqual([]);
      expect((await db.query<{active:number}>(`SELECT count(*)::int AS active FROM tnm_private.wallet_sandbox_operations
        WHERE provider_retry_after>clock_timestamp()+interval '50 seconds'`)).rows[0].active).toBe(12);
      await db.query(`UPDATE tnm_private.wallet_sandbox_operations SET provider_retry_after=clock_timestamp()-interval '1 second'
        WHERE id IN ($1,$2)`,[id(1),id(2)]);
      await db.query("UPDATE tnm_private.wallet_sandbox_operations SET status='succeeded' WHERE id=$1",[id(1)]);
      expect(await claim()).toEqual([id(2)]);
      await db.query('UPDATE tnm_private.wallet_sandbox_config SET enabled=false');
      await db.query("UPDATE tnm_private.wallet_sandbox_operations SET provider_retry_after=NULL WHERE id=$1",[id(6)]);
      expect(await claim()).toEqual([]);
      expect((await db.query(`SELECT has_function_privilege('authenticated','tnm_private.wallet_sandbox_pending()','EXECUTE') AS client,
        has_function_privilege('service_role','tnm_private.wallet_sandbox_pending()','EXECUTE') AS provider`)).rows)
        .toEqual([{client:false,provider:false}]);
    } finally { await db.close(); }
  },60_000);

  it('continues to deliver the next claimed operation after an uncertain result',async ()=>{
    const workerBatch=[{id:id(1),amount:'110',currency:'VND'},{id:id(2),amount:'120',currency:'VND'}];
    const query=vi.fn().mockResolvedValueOnce(workerBatch).mockResolvedValue([]);
    const service=new PaymentsService({$queryRaw:query} as never,new ConfigService({
      NODE_ENV:'test',PAYMENTS_SANDBOX_AUTOPROCESS:'on',PORT:'3000',
      SUPABASE_URL:'https://gxplhjprdiomwdrmjwge.supabase.co',
      DATABASE_URL:'postgresql://tnm_backend.gxplhjprdiomwdrmjwge:unused@aws-1.pooler.supabase.com/postgres',
      CSRF_HMAC_KEY:Buffer.alloc(32).toString('base64url'),
    }));
    const fetch=vi.fn().mockRejectedValueOnce(new TypeError('Connection closed')).mockResolvedValue({ok:true});
    vi.useFakeTimers();
    vi.stubGlobal('fetch',fetch);
    service.onModuleInit();
    try {
      await vi.advanceTimersByTimeAsync(2500);
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const [index,row] of workerBatch.entries()) {
        const [,init]=fetch.mock.calls[index];
        expect(JSON.parse(init.body)).toEqual({eventId:row.id,operationId:row.id,status:'succeeded',amountMinor:row.amount,currency:row.currency});
      }
      await vi.advanceTimersByTimeAsync(2500);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      await service.onModuleDestroy();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
