import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { IdentityService } from './identity.service.js';
import { EkycDbService } from './ekyc-db.service.js';
const owner = '11111111-1111-4111-8111-111111111111', operation = '22222222-2222-4222-8222-222222222222';
const verificationId = '33333333-3333-4333-8333-333333333333';
async function fixture(data: object | null = { verificationId, status: 'in_progress' }) {
  const query = vi.fn().mockResolvedValue([{ data }]);
  const run = vi.fn(async (_actor: string, work: (tx: { $queryRaw: typeof query }) => Promise<unknown>) => work({ $queryRaw: query }));
  const module = await Test.createTestingModule({ providers: [IdentityService, { provide: EkycDbService, useValue: { run } }] }).compile();
  return { service: module.get(IdentityService), query, run };
}
describe('Identity session RPC adapter (offline; SQL policy tested separately)', () => {
  it('rejects malformed operation IDs before database access', async () => {
    const f = await fixture(); await expect(f.service.startVerification(owner, 'bad')).rejects.toMatchObject({ status: 400 });
    expect(f.run).not.toHaveBeenCalled();
  });
  it('passes authenticated owner and stable operation to the atomic start RPC', async () => {
    const f = await fixture();
    expect(await f.service.startVerification(owner, operation)).toMatchObject({ verificationId });
    expect(f.run.mock.calls[0][0]).toBe(owner);
    expect(f.query.mock.calls[0].slice(1)).toEqual([owner, operation, false, null]);
    expect(f.query.mock.calls[0][0].join('')).toContain('tnm_private.ekyc_start');
  });
  it('passes explicit restart without reusing a mobile challenge or deadline', async () => {
    const f = await fixture();
    await f.service.startVerification(owner, operation, true, operation);
    expect(f.query.mock.calls[0].slice(1)).toEqual([owner, operation, true, operation]);
  });
  it('returns database resume and verified results without creating application-side evidence', async () => {
    for (const result of [{ verificationId, resumed: true, expiresAt: '2030-01-01' }, { status: 'verified', verificationId: null }]) {
      const f = await fixture(result); expect(await f.service.startVerification(owner, operation)).toEqual(result);
      expect(f.query).toHaveBeenCalledTimes(1);
    }
  });
  it.each([new NotFoundException(), new ForbiddenException(), new ConflictException()])('preserves database ownership/state failures %s', async error => {
    const f = await fixture(); f.run.mockRejectedValueOnce(error);
    await expect(f.service.startVerification(owner, operation)).rejects.toBe(error);
  });
  it('status and challenge reads use the authenticated owner only', async () => {
    const f = await fixture();
    await f.service.getVerificationStatus(owner); await f.service.getVerificationChallenge(owner);
    expect(f.query.mock.calls.map(call => call.slice(1))).toEqual([[owner], [owner]]);
    expect(f.query.mock.calls[0][0].join('')).toContain('ekyc_status');
    expect(f.query.mock.calls[1][0].join('')).toContain('ekyc_challenge');
  });
  it('fails closed when the database returns no authoritative state', async () => {
    const f = await fixture(null); await expect(f.service.getVerificationStatus(owner)).rejects.toMatchObject({ status: 503 });
  });
  it('keeps legacy submit blocked without provider evidence and rejects a changed session', async () => {
    const f = await fixture({ verificationId });
    await expect(f.service.submitVerification(owner, verificationId)).rejects.toMatchObject({ status: 409, response: { code: 'KYC_PROVIDER_EVIDENCE_REQUIRED' } });
    await expect(f.service.submitVerification(owner, operation)).rejects.toMatchObject({ status: 409, response: { code: 'KYC_STATE_CONFLICT' } });
  });
});
