import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { PostgresThrottlerStorage } from '../src/common/postgres-throttler-storage.js';

describe.runIf(process.env.AUTH02_LOCAL_INTEGRATION==='1')('Distributed PostgreSQL request admission with actual backend role',()=>{
  let prisma:PrismaService;let runtime:Pool;let first:PostgresThrottlerStorage;let second:PostgresThrottlerStorage;
  beforeAll(async()=>{
    const url=new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    const adminUrl=new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    if(url.hostname!=='127.0.0.1'||url.username!=='tnm_backend'||url.pathname!=='/auth02_test'
      ||adminUrl.hostname!==url.hostname||adminUrl.port!==url.port||adminUrl.pathname!==url.pathname
      ||!process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) throw new Error('Disposable runtime required');
    runtime=new Pool({connectionString:url.href});
    const proof=new Pool({connectionString:adminUrl.href});
    try {expect((await proof.query('SELECT run_id FROM public.auth02_test_environment')).rows)
      .toEqual([{run_id:process.env.AUTH02_TEST_RUN_ID}]);} finally{await proof.end();}
    expect((await runtime.query('SELECT current_user AS role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows)
      .toEqual([{role:'tnm_backend',rolsuper:false,rolbypassrls:false}]);
    prisma=new PrismaService(new ConfigService({DATABASE_URL:url.href}));await prisma.$connect();
    first=new PostgresThrottlerStorage(prisma);second=new PostgresThrottlerStorage(prisma);
  });
  afterAll(async()=>{await prisma?.$disconnect();await runtime?.end();});
  it('admits exactly the configured concurrent quota across independent instances',async()=>{
    const key=randomUUID();
    const results=await Promise.all(Array.from({length:12},(_,i)=>(i%2?first:second).increment(key,60000,5,60000,'actual-concurrent')));
    expect(results.filter(row=>!row.isBlocked)).toHaveLength(5);
    expect(results.filter(row=>row.isBlocked)).toHaveLength(7);
    expect(Math.max(...results.map(row=>row.totalHits))).toBe(6);
    expect((await second.increment(key,60000,5,60000,'actual-concurrent')).isBlocked).toBe(true);
  });
  it('uses DB time for block expiry and keeps independent buckets independent',async()=>{
    const key=randomUUID();
    expect((await first.increment(key,40,1,100,'actual-expiry')).isBlocked).toBe(false);
    expect((await second.increment(key,40,1,100,'actual-expiry')).isBlocked).toBe(true);
    expect((await first.increment(randomUUID(),40,1,100,'actual-expiry')).isBlocked).toBe(false);
    await new Promise(resolve=>setTimeout(resolve,130));
    expect(await second.increment(key,40,1,100,'actual-expiry')).toMatchObject({totalHits:1,isBlocked:false});
  });
  it('stores only hashed keys and restricts helper grants/default function execution',async()=>{
    expect((await runtime.query("SELECT count(*)::int AS invalid FROM tnm_private.api_rate_limit_buckets WHERE bucket_key !~ '^[0-9a-f]{64}$'")).rows)
      .toEqual([{invalid:0}]);
    for(const role of ['anon','authenticated','service_role','supabase_auth_admin']) {
      expect((await runtime.query("SELECT has_function_privilege($1,'tnm_private.api_rate_limit_increment(text,integer,integer,integer)','EXECUTE') AS allowed",[role])).rows)
        .toEqual([{allowed:false}]);
    }
    await expect(runtime.query("SELECT * FROM tnm_private.api_rate_limit_increment('invalid',1,1,1)"))
      .rejects.toMatchObject({code:'22023'});
  });
  it('starts production with the actual restricted backend and rejects administrative credentials',async()=>{
    const permitted=new PrismaService(new ConfigService({DATABASE_URL:process.env.AUTH02_TEST_RUNTIME_DATABASE_URL,NODE_ENV:'production'}));
    try{await expect(permitted.onModuleInit()).resolves.toBeUndefined();}finally{await permitted.$disconnect();}
    const forbidden=new PrismaService(new ConfigService({DATABASE_URL:process.env.AUTH02_TEST_DATABASE_URL,NODE_ENV:'production'}));
    try{await expect(forbidden.onModuleInit()).rejects.toThrow('restricted tnm_backend');}finally{await forbidden.$disconnect();}
  });
  it('fails closed when the DB admission service cannot be reached',async()=>{
    const server=createServer();await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const address=server.address();if(!address||typeof address==='string')throw new Error('No loopback port');
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    const url=new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);url.port=String(address.port);
    const disconnected=new PrismaService(new ConfigService({DATABASE_URL:url.href}));
    try {await expect(new PostgresThrottlerStorage(disconnected).increment(randomUUID(),60000,5,60000,'outage'))
      .rejects.toMatchObject({status:503});} finally{await disconnected.$disconnect();}
  });
  it.each([
    ['GRANT SELECT(encrypted_password) ON auth.users TO tnm_backend','REVOKE SELECT(encrypted_password) ON auth.users FROM tnm_backend'],
    ['GRANT SELECT ON auth.refresh_tokens TO tnm_backend','REVOKE SELECT ON auth.refresh_tokens FROM tnm_backend'],
    ['ALTER ROLE tnm_backend CREATEROLE','ALTER ROLE tnm_backend NOCREATEROLE'],
    ['GRANT CREATE ON SCHEMA public TO tnm_backend','REVOKE CREATE ON SCHEMA public FROM tnm_backend'],
  ])('rejects actual runtime privilege drift: %s',async(grant,revoke)=>{
    const admin=new Pool({connectionString:process.env.AUTH02_TEST_DATABASE_URL});
    const candidate=new PrismaService(new ConfigService({DATABASE_URL:process.env.AUTH02_TEST_RUNTIME_DATABASE_URL,NODE_ENV:'production'}));
    try {
      await admin.query(grant);
      await expect(candidate.onModuleInit()).rejects.toThrow('restricted tnm_backend');
    } finally {
      await candidate.$disconnect();
      try{await admin.query(revoke);}finally{await admin.end();}
    }
  });
});
