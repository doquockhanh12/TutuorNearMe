import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { EkycDbService } from './ekyc-db.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
async function fixture() {
  const tx = { $executeRaw: vi.fn().mockResolvedValue(1) };
  const transaction = vi.fn(async (work: (client: typeof tx) => Promise<unknown>, _options?: { maxWait: number; timeout: number }) => work(tx));
  const module = await Test.createTestingModule({ providers: [EkycDbService,
    { provide: PrismaService, useValue: { $transaction: transaction } }] }).compile();
  return { service: module.get(EkycDbService), transaction, tx };
}
describe('eKYC restricted RPC transaction/error adapter (offline Prisma double)', () => {
  it('sets the authenticated transaction-local actor before executing bounded work', async () => {
    const h = await fixture(); const work = vi.fn().mockResolvedValue('done');
    expect(await h.service.run('owner-fixture', work)).toBe('done');
    expect(h.tx.$executeRaw.mock.calls[0].slice(1)).toEqual(['owner-fixture']);
    expect(h.tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(work.mock.invocationCallOrder[0]);
    expect(h.transaction.mock.calls[0][1]).toEqual({ maxWait: 3000, timeout: 15000 });
  });
  it.each([['22023',400,'KYC_INPUT_INVALID'],['TF002',403,'KYC_ACCESS_DENIED'],['TF003',404,'KYC_SESSION_NOT_FOUND'],
    ['TF004',409,'KYC_STATE_CONFLICT'],['23505',409,'KYC_STATE_CONFLICT'],['40001',409,'KYC_STATE_CONFLICT'],
    ['TF009',429,'KYC_RETRY_LIMIT'],['42501',503,'KYC_DATABASE_UNAVAILABLE']])('maps Prisma 7 SQLSTATE %s safely', async (originalCode, status, code) => {
    const h = await fixture(); h.transaction.mockRejectedValueOnce({ code: 'P2010', message: 'private SQL',
      meta: { driverAdapterError: { cause: { originalCode } } } });
    await expect(h.service.run('owner-fixture', async () => undefined)).rejects.toMatchObject({ status, response: { code } });
  });
  it('preserves the original application error instead of hiding it in cleanup/mapping', async () => {
    const h = await fixture(); const error = new ConflictException({ code: 'EXPLICIT_STATE_CONFLICT', message: 'Reload state' });
    await expect(h.service.run('owner-fixture', async () => { throw error; })).rejects.toBe(error);
  });
});
