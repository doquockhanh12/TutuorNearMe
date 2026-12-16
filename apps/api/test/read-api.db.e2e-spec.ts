import { offlineHere } from './location-fixture.js';
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UsersService } from '../src/users/users.service.js';
import { TutorsService } from '../src/tutors/tutors.service.js';
import { RequestsService } from '../src/requests/requests.service.js';
import { RequestsQueryDto } from '../src/requests/requests-query.dto.js';
import { LessonsService } from '../src/lessons/lessons.service.js';
import { LessonsQueryDto } from '../src/lessons/lessons-query.dto.js';
import { WalletService } from '../src/wallet/wallet.service.js';
import { WalletTransactionsQueryDto } from '../src/wallet/wallet-query.dto.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { NotificationsQueryDto } from '../src/notifications/notifications-query.dto.js';
import type { AuthPrincipal } from '../src/auth/supabase-auth.guard.js';

// No inserts/seeds/deletes. Every probe runs in an explicitly READ ONLY transaction.
// Synthetic nonexistent UUIDs isolate query compilation/ownership without PII.
const absentId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
let prisma: PrismaService;
const principal = (role: 'learner' | 'tutor'): AuthPrincipal => ({
  role, userId: absentId, authUserId: absentId, sessionId: absentId, expiresAt: 2000000000,
});

describe('Read APIs against configured DB (read-only integration)', () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required for DB integration; no mock fallback');
    prisma = new PrismaService(new ConfigService({ DATABASE_URL: process.env.DATABASE_URL }));
    await prisma.$connect();
  }, 20000);
  afterAll(async () => { if (prisma) await prisma.$disconnect(); });

  it('executes real profile projections and participant queries under READ ONLY', async () => {
    // Keep the profile and role checks independent so network latency does not
    // use up one transaction budget across all ten service calls.
    const readOptions = { maxWait: 8000, timeout: 20000 };
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const adapter = tx as unknown as PrismaService;
      await expect(new UsersService(adapter).getOwnProfile(absentId)).rejects.toMatchObject({ status: 404 });
      await expect(new TutorsService(adapter, offlineHere()).getOwnProfile(absentId)).rejects.toMatchObject({ status: 404 });
    }, readOptions);

    for (const role of ['learner', 'tutor'] as const) {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const adapter = tx as unknown as PrismaService;
        expect((await new RequestsService(adapter).list(principal(role), new RequestsQueryDto())).data).toEqual([]);
        expect((await new LessonsService(adapter).list(principal(role), new LessonsQueryDto())).data).toEqual([]);
        await expect(new RequestsService(adapter).detail(principal(role), absentId)).rejects.toMatchObject({ status: 404 });
        await expect(new LessonsService(adapter).detail(principal(role), absentId)).rejects.toMatchObject({ status: 404 });
      }, readOptions);
    }
  }, 90000);

  it('executes wallet and notification queries under READ ONLY without creating accounts or marking read', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const adapter = tx as unknown as PrismaService;
      expect(await new WalletService(adapter).getOwnWallet(absentId)).toEqual({
        data: [], held_balance_minor: null, pending_balance_minor: null,
        balance_source: 'posted_ledger', other_balances: 'not_attributable_from_current_ledger', sandbox: null,
      });
      expect((await new WalletService(adapter).listOwnTransactions(absentId, new WalletTransactionsQueryDto())).data).toEqual([]);
      expect((await new NotificationsService(adapter).listOwn(absentId, new NotificationsQueryDto())).data).toEqual([]);
    }, { timeout: 20000 });
  }, 30000);

  it('verifies live view/security and exact posted-only balances for existing accounts without exposing data', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [view] = await tx.$queryRaw<{ definition: string; reloptions: string[] }[]>`
        SELECT pg_get_viewdef(c.oid, true) AS definition, c.reloptions
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'financial_account_balances'
      `;
      expect(view.reloptions).toContain('security_invoker=true');
      expect(view.definition).toMatch(/FILTER.*status.*posted/);
      const [result] = await tx.$queryRaw<{ mismatches: bigint }[]>`
        SELECT count(*) AS mismatches FROM public.financial_account_balances b
        WHERE b.balance_minor::numeric <> (
          SELECT coalesce(sum(le.amount_minor), 0) FROM public.ledger_entries le
          JOIN public.ledger_transactions lt ON lt.id = le.transaction_id
          WHERE le.financial_account_id = b.financial_account_id AND lt.status = 'posted'
        )
      `;
      expect(result.mismatches).toBe(0n);
    }, { timeout: 20000 });
  }, 30000);
});
