import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { LearnerClassCancellationService } from './learner-class-cancellation.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const CLASS_ID = '33333333-3333-4333-8333-333333333333';

function harness() {
  const listing = {
    id: CLASS_ID,
    learner_id: USER_ID,
    status: 'open',
    selected_application_id: null as string | null,
  };
  const actor = { role: 'learner', status: 'active', identity_verification_status: 'verified' };
  const tx = {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray, ..._values: unknown[]) => sql.join('').includes('public.users') ? [{ ...actor }] : [{ ...listing }]),
    class_applications: {
      findFirst: vi.fn(async (): Promise<{ id: string } | null> => null),
      updateMany: vi.fn(async () => ({ count: 2 })),
    },
    tutoring_requests: { findFirst: vi.fn(async (): Promise<{ id: string } | null> => null) },
    commercial_offers: { findFirst: vi.fn(async (): Promise<{ id: string } | null> => null) },
    escrows: { findFirst: vi.fn(async (): Promise<{ id: string } | null> => null) },
    class_posts: {
      update: vi.fn(async () => {
        listing.status = 'cancelled';
        return { id: CLASS_ID, status: 'cancelled' };
      }),
    },
  };
  const db = {
    $transaction: vi.fn(
      async (work: (client: typeof tx) => Promise<unknown>) => {
        return work(tx);
      }
    ),
  };
  const service = new LearnerClassCancellationService(db as unknown as PrismaService);
  return { service, listing, actor, tx, db };
}

describe('Learner class listing cancellation', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => { h = harness(); });

  it('soft-cancels open owned class and expires pending applications', async () => {
    const result = await h.service.cancelOwnClass(USER_ID, CLASS_ID);
    expect(result).toEqual({ id: CLASS_ID, status: 'cancelled' });
    expect(h.tx.class_applications.updateMany).toHaveBeenCalledWith({
      where: { class_post_id: CLASS_ID, status: 'submitted' },
      data: { status: 'expired' },
    });
    expect(h.tx.class_posts.update).toHaveBeenCalledWith({
      where: { id: CLASS_ID },
      data: { status: 'cancelled' },
      select: { id: true, status: true },
    });
    expect(h.db.$transaction).toHaveBeenCalledTimes(1);
    expect(h.tx.$queryRaw.mock.calls[1][0].join('')).toContain('public.class_posts');
    expect(h.tx.$queryRaw.mock.calls[1][0].join('')).toContain('FOR UPDATE');
  });

  it('returns 404 when the class is missing or owned by someone else', async () => {
    h.tx.$queryRaw.mockResolvedValueOnce([h.actor]).mockResolvedValueOnce([]);
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 404 });
    h.listing.learner_id = OTHER_ID;
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 404 });
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
  });

  it('is idempotent for an already cancelled listing', async () => {
    h.listing.status = 'cancelled';
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).resolves.toEqual({ id: CLASS_ID, status: 'cancelled' });
    expect(h.tx.class_applications.updateMany).not.toHaveBeenCalled();
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
  });

  it('does not repeat the terminal transition when cancellation is replayed', async () => {
    const result = { id: CLASS_ID, status: 'cancelled' };
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).resolves.toEqual(result);
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).resolves.toEqual(result);

    expect(h.tx.class_posts.update).toHaveBeenCalledTimes(1);
    expect(h.tx.class_applications.updateMany).toHaveBeenCalledTimes(1);
    expect(h.tx.tutoring_requests.findFirst).toHaveBeenCalledTimes(1);
    expect(h.tx.escrows.findFirst).toHaveBeenCalledTimes(1);
  });

  it.each(['matched', 'closed', 'expired', 'awaiting_deposit'])('rejects status %s', async (status) => {
    h.listing.status = status;
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 409 });
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
  });

  it('rejects a selected_application_id', async () => {
    h.listing.selected_application_id = OTHER_ID;
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 409 });
    expect(h.tx.class_applications.updateMany).not.toHaveBeenCalled();
  });

  it('rejects selected application even without linked ID', async () => {
    h.tx.class_applications.findFirst.mockResolvedValue({ id: OTHER_ID });
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 409 });
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
  });

  it.each(['tutoring_requests', 'commercial_offers', 'escrows'] as const)(
    'rejects an outstanding commitment in %s', async (kind) => {
      h.tx[kind].findFirst.mockResolvedValue({ id: OTHER_ID });
      await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 409 });
      expect(h.tx.class_applications.updateMany).not.toHaveBeenCalled();
      expect(h.tx.class_posts.update).not.toHaveBeenCalled();
    },
  );

  it('does not change class status if expiring applications fails', async () => {
    h.tx.class_applications.updateMany.mockRejectedValueOnce({ code: '40001' });
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 409 });
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
  });

  it('fails closed on an unexpected database error', async () => {
    h.tx.class_posts.update.mockRejectedValueOnce(new Error('connection lost'));
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 503 });
  });
  it.each(['23505', '23P01', '40001', '40P01'])('maps Prisma 7 adapter SQLSTATE %s to a safe conflict', async originalCode => {
    h.tx.class_posts.update.mockRejectedValueOnce({ code: 'P2010', meta: { driverAdapterError: { cause: { originalCode } } } });
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 409 });
  });

  it.each([{ status: 'suspended' }, { role: 'tutor' }, { identity_verification_status: 'rejected' }])('rechecks authority under user lock before touching listing %j', async change => {
    Object.assign(h.actor, change);
    await expect(h.service.cancelOwnClass(USER_ID, CLASS_ID)).rejects.toMatchObject({ status: 403 });
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
