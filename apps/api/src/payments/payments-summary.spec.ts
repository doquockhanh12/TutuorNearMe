import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from './payments.service.js';

const userId = '10000000-0000-4000-8000-000000000001';
const totals = { held: '9007199254740993', payoutPending: '1200', incoming: '3400' };
function fixture(enabled = true, role = 'learner') {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn(),
  };
  tx.$queryRaw.mockResolvedValueOnce([totals]).mockResolvedValueOnce([{ held: '0' }])
    .mockResolvedValueOnce([{ role }]).mockResolvedValueOnce([{ data: { available: '42' } }]);
  const prisma = { $transaction: vi.fn(async (read: (client: typeof tx) => Promise<unknown>) => read(tx)) };
  // Synthetic test configuration: no connection is constructed or opened.
  const service = new PaymentsService(prisma as never, new ConfigService({
    NODE_ENV: enabled ? 'test' : 'production',
    SUPABASE_URL: 'https://axluynjbepziayabjlnv.supabase.co',
    DATABASE_URL: 'postgresql://tnm_backend.axluynjbepziayabjlnv:unused@aws-1.pooler.supabase.com/postgres',
    CSRF_HMAC_KEY: Buffer.alloc(32).toString('base64url'),
  }));
  return { service, prisma, tx };
}

describe('PaymentsService summary ownership and read snapshot', () => {
  it('reports a closed or expired transaction as temporarily unavailable without replaying work', async () => {
    const { service } = fixture();
    const failure = Object.assign(new Error('private transaction diagnostic'), { code: 'P2028' });
    const work = vi.fn().mockRejectedValue(failure);
    await expect(service.run(work)).rejects.toMatchObject({ status: 503,
      response: { code: 'PAYMENT_TRANSACTION_UNAVAILABLE' }, cause: failure });
    expect(work).toHaveBeenCalledTimes(1);
  });
  it('scopes pending payouts to their owner, not every RLS-visible beneficiary row', async () => {
    const { service, tx } = fixture();
    const result = await service.summary(userId);
    const [strings, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...string[]];
    const sql = strings.join('?').replace(/\s+/g, ' ');
    expect(sql).toContain("FILTER(WHERE kind='payout' AND status='pending' AND owner_user_id=?::uuid)");
    expect(sql).toContain("WHERE owner_user_id=?::uuid OR (kind='escrow' AND beneficiary_user_id=?::uuid)");
    expect(values).toEqual([userId, userId, userId, userId, userId]);
    expect(result).toMatchObject({ ...totals, earnings: null, enabled: true, provider: 'staging_sandbox' });
  });

  it('keeps held escrow owner-scoped and incoming escrow beneficiary-scoped, including disputes only', async () => {
    const { service, tx } = fixture();
    await service.summary(userId);
    const [strings] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray];
    const sql = strings.join('?').replace(/\s+/g, ' ');
    expect(sql).toContain("FILTER(WHERE kind='escrow' AND status IN ('held','disputed') AND owner_user_id=?::uuid),0)::text AS held");
    expect(sql).toContain("FILTER(WHERE kind='escrow' AND status IN ('held','disputed') AND beneficiary_user_id=?::uuid),0)::text AS incoming");
    expect(sql.match(/COALESCE\(sum\(amount_minor\)/g)).toHaveLength(3);
  });

  it('binds the actor locally before reads and requests a standalone repeatable-read snapshot', async () => {
    const { service, prisma, tx } = fixture();
    await service.summary(userId);
    const [strings, value] = tx.$executeRaw.mock.calls[0] as unknown as [TemplateStringsArray, string];
    expect(strings.join('?')).toBe("SELECT set_config('tnm.actor_user_id',?,true)");
    expect(value).toBe(userId);
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0]);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  });

  it('reuses a supplied wallet transaction for totals, role and tutor earnings without nesting', async () => {
    const { service, prisma, tx } = fixture(true, 'tutor');
    const result = await service.summary(userId, tx as never);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    expect(result?.earnings).toEqual({ available: '42' });
    const [strings, value] = tx.$queryRaw.mock.calls[3] as unknown as [TemplateStringsArray, string];
    expect(strings.join('?')).toContain('tnm_private.tutor_earnings(?::uuid)');
    expect(value).toBe(userId);
  });

  it('does no reads when the sandbox is disabled, even with a supplied transaction', async () => {
    const { service, prisma, tx } = fixture(false);
    expect(await service.summary(userId, tx as never)).toBeNull();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('does not return a partial summary after a read fails', async () => {
    const { service, tx } = fixture();
    const failure = new Error('summary read failed');
    tx.$queryRaw.mockReset().mockRejectedValue(failure);
    await expect(service.summary(userId)).rejects.toBe(failure);
  });

  it('adds only unbound request reservations to held escrow using exact decimal arithmetic', async () => {
    const { service, tx } = fixture();
    tx.$queryRaw.mockReset().mockResolvedValueOnce([totals]).mockResolvedValueOnce([{ held: '9007199254740993' }])
      .mockResolvedValueOnce([{ role: 'learner' }]);
    expect(await service.summary(userId)).toMatchObject({ held: '18014398509481986', reservationHeld: '9007199254740993' });
    const [strings, value] = tx.$queryRaw.mock.calls[1] as unknown as [TemplateStringsArray, string];
    expect(strings.join('?')).toContain('request_tuition_balance(?::uuid)');
    expect(value).toBe(userId);
  });
});
