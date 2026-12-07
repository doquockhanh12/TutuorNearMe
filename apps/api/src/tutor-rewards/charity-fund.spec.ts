import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import http from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSessionService } from '../auth/account-session.service.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { STAGING_PROJECT } from '../payments/sandbox-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CharityFundController } from './tutor-rewards.controller.js';
import { TutorRewardsService } from './tutor-rewards.service.js';

describe('Authenticated charity-fund balance in an isolated Ledger', () => {
  const route = '/api/charity-fund/balance';
  const accountId = '00000000-0000-4000-8000-000000000001';
  const context = '00000000-0000-4000-8000-000000000002';
  const env = {
    NODE_ENV: 'test', SUPABASE_URL: `https://${STAGING_PROJECT}.supabase.co`,
    DATABASE_URL: `postgresql://tnm_backend.${STAGING_PROJECT}@test.pooler.supabase.com/postgres`,
  };
  const config = new ConfigService();
  let db: PGlite;
  let app: INestApplication;
  const read = vi.fn(async (sql: TemplateStringsArray) => (await db.query(sql.join(''))).rows);
  const getBalance = (path = route) => http(app.getHttpServer()).get(path)
    .set('Authorization', 'Bearer business-session')
    .set('X-Account-Id', accountId).set('X-Account-Context', context);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE financial_accounts(id int PRIMARY KEY, owner_user_id int, account_type text, currency text);
      CREATE TABLE ledger_transactions(id int PRIMARY KEY, status text);
      CREATE TABLE ledger_entries(financial_account_id int, transaction_id int, amount_exact numeric(21,2));
      INSERT INTO financial_accounts VALUES
        (1, NULL, 'tutor_reward_sandbox_donation', 'VND'), (2, NULL, 'platform_revenue', 'VND'),
        (3, 123, 'user_available', 'VND'), (4, NULL, 'tutor_reward_sandbox_donation', 'USD');
      INSERT INTO ledger_transactions VALUES (1, 'posted'), (2, 'pending');`);
    const migration = readFileSync(new URL('../../../../supabase/migrations/20261127092623_exact_vnd_ledger.sql', import.meta.url), 'utf8');
    await db.exec(migration.slice(migration.indexOf('CREATE OR REPLACE VIEW public.financial_account_balances'),
      migration.indexOf('GRANT SELECT (fraction_hundredths, amount_exact)')));
    const module = await Test.createTestingModule({
      controllers: [CharityFundController],
      providers: [TutorRewardsService, { provide: ConfigService, useValue: config },
        { provide: PrismaService, useValue: { $queryRaw: read } }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    const sessions = {
      async authenticate(token: string, expected?: { accountId: string; context: string }) {
        if (!['business-session', 'limited-session'].includes(token) || expected?.accountId !== accountId || expected.context !== context)
          throw new UnauthorizedException();
        return { accountId, context, role: 'learner', accessScope: token === 'limited-session' ? 'limited' : 'business' };
      },
    };
    app.useGlobalGuards(new SupabaseAuthGuard(new Reflector(), config, sessions as AccountSessionService));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    read.mockClear();
    vi.spyOn(config, 'get').mockImplementation(key => env[key as keyof typeof env]);
    await db.exec('DELETE FROM ledger_entries');
  });

  afterAll(async () => { await app?.close(); await db?.close(); });

  it('rejects guest, stale context and limited sessions before querying the balance', async () => {
    await http(app.getHttpServer()).get(route).expect(401);
    await getBalance().set('X-Account-Context', accountId).expect(401);
    await getBalance().set('Authorization', 'Bearer limited-session').expect(403);
    await http(app.getHttpServer()).get('/api/public/charity-fund/balance').expect(404);
    expect(read).not.toHaveBeenCalled();
  });

  it('returns the exact net posted VND balance to a business session without other account data', async () => {
    await db.exec(`INSERT INTO ledger_entries VALUES
      (1, 1, 9007199254740993.75), (1, 1, -15.25), (1, 2, 100), (2, 1, 50), (3, 1, 25), (4, 1, 5)`);
    await getBalance().expect('Cache-Control', 'private, no-store')
      .expect(200, { currency: 'VND', balanceExact: '9007199254740978.50' });
    await getBalance(`${route}?accountId=123`).expect(400);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('returns a true zero for an empty staging Ledger and 503 if the read fails', async () => {
    await getBalance().expect(200, { currency: 'VND', balanceExact: '0.00' });
    read.mockRejectedValueOnce(new Error('test connection failure'));
    await getBalance().expect(503);
  });

  it('never reads the sandbox bucket outside the staging project', async () => {
    vi.spyOn(config, 'get').mockImplementation(key => key === 'NODE_ENV' ? 'production' : env[key as keyof typeof env]);
    await getBalance().expect(503);
    expect(read).not.toHaveBeenCalled();
  });
});
