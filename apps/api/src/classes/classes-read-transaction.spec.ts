import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto } from '../common/read-api.js';
import type { MarketplaceDistanceService } from '../common/marketplace-distance.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ClassesReadService } from './classes-read.service.js';

describe('class listing read transaction', () => {
  it.each(['learner', 'tutor'] as const)('keeps %s actor scope and data inside the bounded read', async role => {
    const actor: AuthPrincipal = { userId: 'actor', authUserId: 'auth', sessionId: 'session', role, expiresAt: 1 };
    const row = { id: 'class', status: 'matched', format: 'online', class_listing_prices: { fee_per_session_minor: 150000n, currency: 'VND' }, tutoring_requests: [{ id: 'request', learner_id: 'actor' }] };
    const order: string[] = [];
    const tx = {
      $executeRaw: vi.fn(async (..._args: unknown[]) => { order.push('actor'); return 1; }),
      class_posts: { findMany: vi.fn(async () => { order.push('classes'); return [row]; }) },
      $queryRaw: vi.fn(async () => { order.push('schedule'); return [{ id: 'class', schedule: { timezone: 'UTC' } }]; }),
      class_applications: { findMany: vi.fn(async () => { order.push('applications'); return [{ class_post_id: 'class' }]; }) },
    };
    const transaction = vi.fn(async (work: (client: typeof tx) => unknown, _options: unknown) => work(tx));
    const distances = { anchor: vi.fn(async () => null), classes: vi.fn(async () => new Map()), missing: vi.fn(() => ({})) };
    const service = new ClassesReadService({ $transaction: transaction } as unknown as PrismaService, distances as unknown as MarketplaceDistanceService);
    const result = await service.list(actor, new PageQueryDto());

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { maxWait: 5000, timeout: 15000 });
    expect(order[0]).toBe('actor');
    expect(tx.$executeRaw.mock.calls[0][1]).toBe(actor.userId);
    expect(result.data[0]).toMatchObject({ id: 'class', schedule: { timezone: 'UTC' }, request_id: role === 'learner' ? 'request' : null });
    if (role === 'tutor') {
      expect(result.data[0]).toMatchObject({ viewerHasActiveApplication: true });
      expect(tx.class_applications.findMany).toHaveBeenCalledOnce();
    } else {
      expect(tx.class_applications.findMany).not.toHaveBeenCalled();
    }
  });

  it('propagates transaction failure without returning a partial result', async () => {
    const failure = new Error('transaction failed');
    const transaction = vi.fn().mockRejectedValue(failure);
    const service = new ClassesReadService({ $transaction: transaction } as unknown as PrismaService, {} as MarketplaceDistanceService);
    const actor: AuthPrincipal = { userId: 'actor', authUserId: 'auth', sessionId: 'session', role: 'learner', expiresAt: 1 };
    await expect(service.list(actor, new PageQueryDto())).rejects.toBe(failure);
  });
});
