import { describe, expect, it, vi } from 'vitest';
import { IdentityService } from './identity.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const owner = '11111111-1111-4111-8111-111111111111';
const operation = '22222222-2222-4222-8222-222222222222';
const session = { id: '33333333-3333-4333-8333-333333333333', provider: 'regula',
  status: 'in_progress', current_step: 'front', expires_at: new Date('2030-01-01T00:00:00Z') };
function fixture(responses: unknown[][]) {
  const tx = { $queryRaw: vi.fn(), $executeRaw: vi.fn().mockResolvedValue(1),
    public_users: { findUnique: vi.fn().mockResolvedValue({ identity_verification_status: 'unverified', identity_verified_at: null }) } };
  for (const rows of responses) tx.$queryRaw.mockResolvedValueOnce(rows);
  const prisma = { ...tx, $transaction: vi.fn(async (run: (db: typeof tx) => unknown) => run(tx)) };
  return { tx, prisma, service: new IdentityService(prisma as unknown as PrismaService) };
}

describe('Identity session service (database adapter mocked)', () => {
  it('rejects malformed operation IDs before accessing the database', async () => {
    const f = fixture([]);
    await expect(f.service.startVerification(owner, 'bad')).rejects.toMatchObject({ status: 400 });
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects an absent owner', async () => {
    const f = fixture([[]]);
    await expect(f.service.startVerification(owner, operation)).rejects.toMatchObject({ status: 404 });
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it.each([{ role: 'admin', status: 'active' }, { role: 'learner', status: 'suspended' },
    { role: 'tutor', status: 'deactivated' }])('rechecks account eligibility after acquiring the owner lock: %j', async account => {
    const f = fixture([[{ id: owner, ...account }]]);
    await expect(f.service.startVerification(owner, operation)).rejects.toMatchObject({ status: 403 });
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('creates metadata only, binds the operation, and locks the authenticated account first', async () => {
    const f = fixture([[{ id: owner, role: 'learner', status: 'active' }], [], [], [session]]);
    expect(await f.service.startVerification(owner, operation)).toEqual({ verificationId: session.id,
      provider: 'regula', status: 'in_progress', currentStep: 'front', expiresAt: session.expires_at, resumed: false });
    const [parts, boundOwner] = f.tx.$queryRaw.mock.calls[0];
    expect(parts.join('')).toContain('FOR UPDATE');
    expect(boundOwner).toBe(owner);
    expect(f.tx.$executeRaw.mock.calls[1].slice(1)).toEqual([owner, operation, session.id]);
    expect(f.tx.$queryRaw.mock.calls[3][0].join('')).toContain("clock_timestamp() + interval '24 hours'");
  });
  it('records new operation aliases when resuming an existing session', async () => {
    const f = fixture([[{ id: owner, role: 'learner', status: 'active' }], [], [session]]);
    expect(await f.service.startVerification(owner, operation)).toMatchObject({ verificationId: session.id, resumed: true });
    expect(f.tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(f.tx.$executeRaw.mock.calls[1].slice(1)).toEqual([owner, operation, session.id]);
  });
  it('retries the same operation without inserting or extending the session', async () => {
    const f = fixture([[{ id: owner, role: 'learner', status: 'active' }], [session]]);
    expect(await f.service.startVerification(owner, operation)).toMatchObject({ expiresAt: session.expires_at, resumed: true });
    expect(f.tx.$executeRaw).toHaveBeenCalledOnce();
  });
  it.each(['expired', 'cancelled', 'submitted'])('rejects replay against a %s session', async status => {
    const f = fixture([[{ id: owner, role: 'learner', status: 'active' }], [{ ...session, status }]]);
    await expect(f.service.startVerification(owner, operation)).rejects.toMatchObject({ response: { code: 'KYC_OPERATION_CLOSED' } });
    expect(f.tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it('blocks a new operation while review is pending', async () => {
    const f = fixture([[{ id: owner, role: 'learner', status: 'active' }], [], [{ ...session, status: 'submitted' }]]);
    await expect(f.service.startVerification(owner, operation)).rejects.toMatchObject({ response: { code: 'KYC_REVIEW_PENDING' } });
  });
  it('status remains owner scoped and exposes no internal challenge or document data', async () => {
    const f = fixture([[{ ...session, status: 'expired', challenge_nonce: operation }]]);
    const response = await f.service.getVerificationStatus(owner);
    expect(response.session).toMatchObject({ status: 'expired' });
    expect(response.session).not.toHaveProperty('challenge_nonce');
    expect(f.prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([owner]);
    expect(f.prisma.$queryRaw.mock.calls[0][0].join('')).toContain('clock_timestamp()');
    expect(f.prisma.$executeRaw).not.toHaveBeenCalled();
  });
  it('returns null when no session exists and 404 when the account is missing', async () => {
    const f = fixture([[]]);
    expect(await f.service.getVerificationStatus(owner)).toMatchObject({ session: null });
    f.tx.public_users.findUnique.mockResolvedValueOnce(null);
    await expect(f.service.getVerificationStatus(owner)).rejects.toMatchObject({ status: 404 });
  });
});
