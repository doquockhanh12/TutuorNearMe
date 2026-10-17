import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { IdentityService } from '../src/identity/identity.service.js';

const migrationDir = new URL('../../../supabase/migrations/', import.meta.url);
const names = readdirSync(migrationDir).filter(name => /^\d+_idv01_identity_sessions\.sql$/.test(name));
const sql = names.length === 1 ? readFileSync(new URL(names[0], migrationDir), 'utf8') : '';
const tables = ['identity_verification_sessions', 'identity_verification_start_operations', 'identity_verification_evidence_receipts'];
describe('Identity migration static boundary', () => {
  it('is additive, isolates new tables and grants no client or verification privileges', () => {
    expect(names).toHaveLength(1);
    expect(sql).not.toMatch(/(?:DROP|TRUNCATE|UPDATE\s+public\.users|ALTER\s+TABLE\s+public\.users)\b/i);
    expect(sql).not.toContain("'verified'");
    for (const name of tables) expect(sql).toContain(`ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY`);
    expect(sql).toContain('FROM PUBLIC, anon, authenticated, service_role');
    expect(sql).toContain("WHERE status IN ('in_progress', 'submitted')");
    expect(sql).toContain('PRIMARY KEY (user_id, operation_id)');
    expect(sql).toContain('FOREIGN KEY (session_id, user_id)');
    expect(sql).toContain('PRIMARY KEY (provider, provider_event_id)');
    expect(sql).toContain('UNIQUE (evidence_sha256)');
  });
});

// Opt in only to a newly-created, empty loopback database; never use app DATABASE_URL.
const url = process.env.IDV01_TEST_DATABASE_URL;
describe.skipIf(!url)('Identity PostgreSQL integration (isolated local database)', () => {
  let pool: Pool, prisma: PrismaService, service: IdentityService;
  beforeAll(async () => {
    const target = new URL(url!);
    if (!['postgres:', 'postgresql:'].includes(target.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
      || !/^\/idv01_test_[a-z0-9_]+$/.test(target.pathname) || target.search || target.hash) {
      throw new Error('IDV tests require an empty local idv01_test_* database');
    }
    pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
    const { rows } = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    if (rows.length) throw new Error('Refusing to modify a database with existing public tables');
    await pool.query(`CREATE TABLE public.users (id uuid PRIMARY KEY, role text NOT NULL DEFAULT 'learner', status text NOT NULL DEFAULT 'active', identity_verification_status text NOT NULL DEFAULT 'unverified', identity_verified_at timestamptz)`);
    await pool.query(sql);
    prisma = new PrismaService(new ConfigService({ DATABASE_URL: url }));
    await prisma.$connect(); service = new IdentityService(prisma);
  }, 20000);
  afterAll(async () => { await prisma?.$disconnect(); await pool?.end(); });
  async function owner() {
    const id = randomUUID(); await pool.query('INSERT INTO public.users (id) VALUES ($1)', [id]); return id;
  }
  async function rollbackProbe(probe: (client: PoolClient) => Promise<void>) {
    const client = await pool.connect();
    try { await client.query('BEGIN'); await probe(client); }
    finally { await client.query('ROLLBACK'); client.release(); }
  }
  it('serializes concurrent operation IDs and retries into one session', async () => {
    const user = await owner(); const operations = Array.from({ length: 6 }, () => randomUUID());
    const results = await Promise.all(operations.map(operation => service.startVerification(user, operation)));
    expect(new Set(results.map(result => result.verificationId)).size).toBe(1);
    expect(results.filter(result => !result.resumed)).toHaveLength(1);
    expect((await service.startVerification(user, operations[0])).verificationId).toBe(results[0].verificationId);
    expect((await pool.query('SELECT session_id FROM public.identity_verification_start_operations WHERE user_id=$1', [user])).rows).toHaveLength(6);
    expect((await pool.query('SELECT identity_verification_status FROM public.users WHERE id=$1', [user])).rows[0].identity_verification_status).toBe('unverified');
  });
  it('concurrent retries of exactly one operation insert one binding and one session', async () => {
    const user = await owner(), operation = randomUUID();
    const results = await Promise.all(Array.from({ length: 6 }, () => service.startVerification(user, operation)));
    expect(new Set(results.map(result => result.verificationId)).size).toBe(1);
    expect(results.filter(result => !result.resumed)).toHaveLength(1);
    expect((await pool.query('SELECT * FROM public.identity_verification_start_operations WHERE user_id=$1', [user])).rows).toHaveLength(1);
  });
  it('uses the time after waiting for the account lock rather than transaction-start time', async () => {
    const user = await owner(); const first = await service.startVerification(user, randomUUID());
    await pool.query("UPDATE public.identity_verification_sessions SET expires_at=clock_timestamp()+interval '1 second' WHERE id=$1", [first.verificationId]);
    const client = await pool.connect();
    let pending: ReturnType<IdentityService['startVerification']>;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [user]);
      pending = service.startVerification(user, randomUUID());
      await client.query('SELECT pg_sleep(1.2)');
      await client.query('COMMIT');
    } finally { await client.query('ROLLBACK'); client.release(); }
    expect((await pending!).verificationId).not.toBe(first.verificationId);
  });
  it('expires by database time, refuses aliases from expired sessions and creates only for a new operation', async () => {
    const user = await owner(), operation = randomUUID(), alias = randomUUID();
    const first = await service.startVerification(user, operation);
    await service.startVerification(user, alias);
    await pool.query("UPDATE public.identity_verification_sessions SET created_at=clock_timestamp()-interval '25 hours', expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1", [first.verificationId]);
    expect((await service.getVerificationStatus(user)).session?.status).toBe('expired');
    for (const replay of [operation, alias]) await expect(service.startVerification(user, replay)).rejects.toMatchObject({ response: { code: 'KYC_OPERATION_CLOSED' } });
    expect((await pool.query('SELECT status FROM public.identity_verification_sessions WHERE id=$1', [first.verificationId])).rows[0].status).toBe('expired');
    const second = await service.startVerification(user, randomUUID());
    expect(second.verificationId).not.toBe(first.verificationId);
    expect((await pool.query('SELECT status FROM public.identity_verification_sessions WHERE id=$1', [first.verificationId])).rows[0].status).toBe('expired');
  });
  it('blocks starts while submitted and does not change account verification', async () => {
    const user = await owner(), operation = randomUUID(); const first = await service.startVerification(user, operation);
    await pool.query("UPDATE public.identity_verification_sessions SET status='submitted', current_step='finish' WHERE id=$1", [first.verificationId]);
    await expect(service.startVerification(user, randomUUID())).rejects.toMatchObject({ response: { code: 'KYC_REVIEW_PENDING' } });
    await expect(service.startVerification(user, operation)).rejects.toMatchObject({ response: { code: 'KYC_OPERATION_CLOSED' } });
  });
  it('allows the same operation UUID for different owners without returning another owner session', async () => {
    const a = await owner(), b = await owner(), operation = randomUUID();
    const first = await service.startVerification(a, operation), second = await service.startVerification(b, operation);
    expect(second.verificationId).not.toBe(first.verificationId);
    expect((await service.getVerificationStatus(a)).session?.verificationId).toBe(first.verificationId);
    expect((await service.getVerificationStatus(b)).session?.verificationId).toBe(second.verificationId);
  });
  it('database rejects duplicate open sessions and cross-owner operation bindings', async () => {
    const a = await owner(), b = await owner(), first = await service.startVerification(a, randomUUID());
    await rollbackProbe(async client => {
      await expect(client.query('INSERT INTO public.identity_verification_sessions (user_id) VALUES ($1)', [a])).rejects.toMatchObject({ code: '23505' });
    });
    await rollbackProbe(async client => {
      await expect(client.query('INSERT INTO public.identity_verification_start_operations (user_id,operation_id,session_id) VALUES ($1,$2,$3)', [b, randomUUID(), first.verificationId])).rejects.toMatchObject({ code: '23503' });
    });
  });
  it('database rejects invalid expiry, status and submitted steps', async () => {
    for (const fragment of ["expires_at=created_at", "status='verified'", "status='submitted',current_step='front'"]) {
      const user = await owner(), first = await service.startVerification(user, randomUUID());
      await rollbackProbe(async client => {
        await expect(client.query(`UPDATE public.identity_verification_sessions SET ${fragment} WHERE id=$1`, [first.verificationId])).rejects.toMatchObject({ code: '23514' });
      });
    }
  });
  it('RLS/ACL prevent direct client reads and writes', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      for (const table of tables) await rollbackProbe(async client => {
        await client.query(`SET LOCAL ROLE ${role}`);
        await expect(client.query(`SELECT * FROM public.${table}`)).rejects.toMatchObject({ code: '42501' });
      });
      await rollbackProbe(async client => {
        await client.query(`SET LOCAL ROLE ${role}`);
        await expect(client.query('INSERT INTO public.identity_verification_sessions DEFAULT VALUES')).rejects.toMatchObject({ code: '42501' });
      });
    }
  });
  it('evidence ledger rejects duplicate event, digest, session and cross-owner replay', async () => {
    const user = await owner(), other = await owner();
    const first = await service.startVerification(user, randomUUID()), second = await service.startVerification(other, randomUUID());
    const insert = 'INSERT INTO public.identity_verification_evidence_receipts (provider,provider_event_id,session_id,user_id,evidence_sha256) VALUES ($1,$2,$3,$4,$5)';
    // Digests are synthetic transport identifiers, not document or biometric results.
    await pool.query(insert, ['regula', 'test-event', first.verificationId, user, 'a'.repeat(64)]);
    for (const args of [
      ['regula', 'test-event', second.verificationId, other, 'b'.repeat(64)],
      ['regula', 'different-event', second.verificationId, other, 'a'.repeat(64)],
      ['regula', 'different-event', first.verificationId, user, 'b'.repeat(64)],
    ]) await rollbackProbe(async client => { await expect(client.query(insert, args)).rejects.toMatchObject({ code: '23505' }); });
    await rollbackProbe(async client => {
      await expect(client.query(insert, ['regula', 'wrong-owner', second.verificationId, user, 'c'.repeat(64)])).rejects.toMatchObject({ code: '23503' });
    });
  });
});
