import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { performance } from 'node:perf_hooks';
import { LatencyHistogram } from '../common/latency-histogram.js';

import { PrismaClient } from '../generated/prisma/client.js';

function boundedInteger(config: ConfigService, key: string, fallback: number, minimum: number, maximum: number) {
  const raw = config.get<string | number>(key) ?? fallback;
  const value = typeof raw === 'number' ? raw : /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error(`Invalid ${key} configuration`);
  return value;
}

export function databasePoolOptions(config: ConfigService) {
  return { max: boundedInteger(config, 'DB_POOL_MAX', 10, 1, 30),
    connectionTimeoutMillis: boundedInteger(config, 'DB_POOL_CONNECTION_TIMEOUT_MS', 5000, 100, 60_000),
    idleTimeoutMillis: 30_000 };
}

type Queryable = Pick<Awaited<ReturnType<PrismaPg['connect']>>, 'queryRaw' | 'executeRaw'>;
export function measureDatabaseQueries(driver: Queryable, histogram: LatencyHistogram): void {
  for (const method of ['queryRaw', 'executeRaw'] as const) {
    const query = driver[method].bind(driver);
    // Both driver methods share a query input; preserve their respective result types.
    const timed = async (input: Parameters<typeof query>[0]) => {
      const started = performance.now();
      let failed = true;
      try { const result = await query(input); failed = false; return result; }
      finally { histogram.observe(performance.now() - started, failed); }
    };
    if (method === 'queryRaw') driver.queryRaw = timed as Queryable['queryRaw'];
    else driver.executeRaw = timed as Queryable['executeRaw'];
  }
}
export function validateProductionDatabaseUrl(connectionString:string) {
  let url:URL;
  try{url=new URL(connectionString);}catch{throw new Error('Invalid database configuration');}
  if(!['postgres:','postgresql:'].includes(url.protocol))throw new Error('Invalid database configuration');
  if(!url.hostname || !url.username || !url.pathname.slice(1) || url.hash)throw new Error('Invalid database configuration');
  const seen=new Set<string>();
  const overrides=new Set(['host','hostaddr','port','user','username','password','database','dbname','ssl','options']);
  for(const key of url.searchParams.keys()) {
    const normalized=key.toLowerCase();
    if(key!==normalized || seen.has(normalized) || overrides.has(normalized))throw new Error('Invalid database configuration');
    seen.add(normalized);
  }
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(!loopback&&url.searchParams.get('sslmode')!=='verify-full') {
    throw new Error('Production remote database requires verified TLS');
  }
}
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly production:boolean;
  private readonly pool: Pool;
  private readonly databaseLatency: LatencyHistogram;
  private readonly transactionStartLatency: LatencyHistogram;
  constructor(configService: ConfigService) {
    const connectionString = configService.getOrThrow<string>('DATABASE_URL');
    const production=configService.get<string>('NODE_ENV')==='production';
    if(production)validateProductionDatabaseUrl(connectionString);
    const pool = new Pool({ connectionString, ...databasePoolOptions(configService) });
    const databaseLatency = new LatencyHistogram();
    const transactionStartLatency = new LatencyHistogram();
    // The adapter uses this single pool and owns its shutdown, including in-flight work.
    const adapter = new PrismaPg(pool, { disposeExternalPool: true });
    const connect = adapter.connect.bind(adapter);
    adapter.connect = async () => {
      const driver = await connect();
      measureDatabaseQueries(driver, databaseLatency);
      const startTransaction = driver.startTransaction.bind(driver);
      driver.startTransaction = async (...args) => {
        const started = performance.now();
        let failed = true;
        try {
          const transaction = await startTransaction(...args);
          measureDatabaseQueries(transaction, databaseLatency);
          failed = false;
          return transaction;
        } finally {
          transactionStartLatency.observe(performance.now() - started, failed);
        }
      };
      return driver;
    };

    super({ adapter });
    this.production=production;
    this.pool=pool;
    this.databaseLatency=databaseLatency;
    this.transactionStartLatency = transactionStartLatency;
  }

  takeDatabaseMetrics() {
    return { ...this.databaseLatency.take(), transactionStart: this.transactionStartLatency.take(),
      pool: { total: this.pool.totalCount, idle: this.pool.idleCount,
      waiting: this.pool.waitingCount, maximum: this.pool.options.max } };
  }

  async onModuleInit() {
    await this.$connect();
    if(this.production) {
      const rows=await this.$queryRaw<Array<{role:string;rolsuper:boolean;rolbypassrls:boolean;rolinherit:boolean;rolcreaterole:boolean;rolcreatedb:boolean;rolreplication:boolean;member:boolean;owns:boolean;creates:boolean;auth_read:boolean;kyc_write:boolean;approval_write:boolean}>>`
        SELECT current_user::text AS role,r.rolsuper,r.rolbypassrls,r.rolinherit,r.rolcreaterole,r.rolcreatedb,r.rolreplication,
          EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS member,
          EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE c.relowner=r.oid AND n.nspname IN ('public','auth','tnm_private'))
            OR EXISTS(SELECT 1 FROM pg_database d WHERE d.datname=current_database() AND d.datdba=r.oid)
            OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','auth','tnm_private') AND n.nspowner=r.oid)
            OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname IN ('public','auth','tnm_private') AND p.proowner=r.oid) AS owns,
          has_database_privilege(current_user,current_database(),'CREATE')
            OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','auth','tnm_private')
              AND has_schema_privilege(current_user,n.oid,'CREATE')) AS creates,
          EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='auth' AND c.relkind IN ('r','p','v','m','f')
              AND has_any_column_privilege(current_user,c.oid,'SELECT')) AS auth_read,
          has_column_privilege(current_user,'public.users','identity_verification_status','UPDATE') AS kyc_write,
          has_column_privilege(current_user,'public.tutor_profiles','moderation_status','UPDATE') AS approval_write
        FROM pg_roles r WHERE r.rolname=current_user`;
      const role=rows[0];
      if(!role||role.role!=='tnm_backend'||role.rolsuper!==false||role.rolbypassrls!==false||role.rolinherit!==false
        ||role.rolcreaterole!==false||role.rolcreatedb!==false||role.rolreplication!==false
        ||role.member!==false||role.owns!==false||role.creates!==false||role.auth_read!==false||role.kyc_write!==false||role.approval_write!==false) {
        await this.$disconnect();
        throw new Error('Production database runtime must be the restricted tnm_backend role');
      }
    }
  }

  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
