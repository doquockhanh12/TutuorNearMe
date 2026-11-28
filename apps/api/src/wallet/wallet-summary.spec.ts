import { describe, expect, it, vi } from 'vitest';
import { WalletService } from './wallet.service.js';

const userId = '10000000-0000-4000-8000-000000000001';
const data = [{ financial_account_id: 'account', account_type: 'user_available', currency: 'VND',
  status: 'active', balance_minor: '9007199254740993', balance_exact: '9007199254740993.25' }];
const sandbox = { held: '100', payoutPending: '200', incoming: '300', enabled: true };

function fixture(rows = data) {
  const tx = { $executeRaw: vi.fn().mockResolvedValue(1), $queryRaw: vi.fn().mockResolvedValue(rows) };
  const prisma = {
    $transaction: vi.fn(async (read: (client: typeof tx) => Promise<unknown>) => read(tx)),
    $queryRaw: vi.fn(),
  };
  const payments = { summary: vi.fn().mockResolvedValue(sandbox) };
  const service = new WalletService(prisma as never, payments as never);
  return { service, prisma, tx, payments };
}

describe('WalletService consistent wallet reads', () => {
  it('reads posted ledger and sandbox summary through the same repeatable-read transaction', async () => {
    const { service, prisma, tx, payments } = fixture();
    const result = await service.getOwnWallet(userId);
    expect(prisma.$transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(payments.summary).toHaveBeenCalledExactlyOnceWith(userId, tx);
    expect(result).toEqual({ data, held_balance_minor: '100', pending_balance_minor: '200',
      balance_source: 'posted_ledger', other_balances: 'staging_sandbox_only', sandbox });
  });

  it('binds the actor before the security-invoker ledger read and retains explicit owner scope', async () => {
    const { service, tx } = fixture();
    await service.getOwnWallet(userId);
    const [binding, actor] = tx.$executeRaw.mock.calls[0] as unknown as [TemplateStringsArray, string];
    expect(binding.join('?')).toBe("SELECT set_config('tnm.actor_user_id',?,true)");
    expect(actor).toBe(userId);
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0]);
    const [strings, owner] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, string];
    const sql = strings.join('?').replace(/\s+/g, ' ');
    expect(sql).toContain("WHERE b.owner_user_id = ?::uuid AND b.account_type = 'user_available'");
    expect(sql).toContain('b.balance_minor::text AS balance_minor');
    expect(sql).toContain('b.balance_exact::text AS balance_exact');
    expect(owner).toBe(userId);
  });

  it.each([null, undefined])('keeps empty accounts and unattributable balances when summary is %s', async value => {
    const { service, payments } = fixture([]);
    payments.summary.mockResolvedValue(value);
    expect(await service.getOwnWallet(userId)).toEqual({ data: [], held_balance_minor: null, pending_balance_minor: null,
      balance_source: 'posted_ledger', other_balances: 'not_attributable_from_current_ledger', sandbox: null });
  });

  it('supports installations without the optional payments provider', async () => {
    const { prisma } = fixture([]);
    const service = new WalletService(prisma as never);
    expect(await service.getOwnWallet(userId)).toMatchObject({ data: [], sandbox: null, held_balance_minor: null, pending_balance_minor: null });
  });

  it('fails the whole wallet response rather than mixing ledger data with a failed summary', async () => {
    const { service, payments } = fixture();
    const failure = new Error('summary read failed');
    payments.summary.mockRejectedValue(failure);
    await expect(service.getOwnWallet(userId)).rejects.toBe(failure);
  });
});
