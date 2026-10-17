import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AdminUsersService } from './admin-users.service.js';

describe('AdminUsersService', () => {
  const admin = {
    userId: '10000000-0000-4000-8000-000000000001',
    authUserId: '10000000-0000-4000-8000-000000000002',
    sessionId: '10000000-0000-4000-8000-000000000003',
    role: 'admin' as const,
    expiresAt: 2_000_000_000,
  };
  const learnerId = '10000000-0000-4000-8000-000000000004';

  const raw = vi.fn();
  const exec = vi.fn();
  const txUser = vi.fn();
  const prisma = {
    public_users: {
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
      $queryRaw: raw,
      $executeRaw: exec,
      public_users: { findUnique: txUser },
    })),
  };
  const service = new AdminUsersService(prisma as unknown as PrismaService);

  beforeEach(() => {
    vi.clearAllMocks();
    exec.mockResolvedValue(1);
    raw.mockResolvedValueOnce([{ role: 'admin', status: 'active' }]);
    txUser.mockResolvedValue({ role: 'learner', status: 'active' });
  });

  it('returns filtered, paginated Learner/Tutor accounts with filtered total', async () => {
    prisma.public_users.findMany.mockResolvedValue([{ id: 'one' }]);
    prisma.public_users.count.mockResolvedValue(1);
    const result = await service.getUsers({
      page: 1, limit: 20, order: 'desc', role: 'tutor',
    });
    expect(result.data).toEqual([{ id: 'one' }]);
    expect(result.meta.total).toBe(1);
    expect(prisma.public_users.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ role: 'tutor' }),
      skip: 0, take: 21,
    }));
    expect(prisma.public_users.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ role: 'tutor' }),
    });
  });

  it('never includes Admin or Super Admin in an unfiltered list', async () => {
    prisma.public_users.findMany.mockResolvedValue([]);
    prisma.public_users.count.mockResolvedValue(0);
    await service.getUsers({ page: 1, limit: 20, order: 'desc' });
    expect(prisma.public_users.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ role: { in: ['learner', 'tutor'] } }),
    }));
  });

  it('restricts detail lookup to Learner/Tutor and rejects missing users', async () => {
    prisma.public_users.findFirst.mockResolvedValue(null);
    await expect(service.getUserDetails(learnerId)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.public_users.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: learnerId, role: { in: ['learner', 'tutor'] } },
    }));
  });

  it('rejects non-Admin actors before entering a transaction', async () => {
    await expect(service.updateUserStatus({ ...admin, role: 'super_admin' }, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects self-suspension', async () => {
    await expect(service.updateUserStatus(admin, admin.userId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects malformed reason and status even if DTO validation is bypassed', async () => {
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'short',
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'invalid' as never, reason: 'Policy violation',
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateUserStatus(admin, learnerId, {} as never))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('revalidates the Admin actor under a transaction lock', async () => {
    raw.mockReset();
    raw.mockResolvedValueOnce([{ role: 'admin', status: 'suspended' }]);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(txUser).not.toHaveBeenCalled();
  });

  it('rejects an actor that no longer exists', async () => {
    raw.mockReset();
    raw.mockResolvedValueOnce([]);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(txUser).not.toHaveBeenCalled();
  });

  it('rejects a missing user', async () => {
    txUser.mockResolvedValue(null);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['admin', 'super_admin'])('never changes a %s account', async role => {
    txUser.mockResolvedValue({ role, status: 'active' });
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(raw).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate status changes and disabled accounts', async () => {
    txUser.mockResolvedValue({ role: 'learner', status: 'suspended' });
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(ConflictException);
    // The second call performs a fresh actor-lock query.
    raw.mockResolvedValueOnce([{ role: 'admin', status: 'active' }]);
    txUser.mockResolvedValue({ role: 'learner', status: 'deactivated' });
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'active', reason: 'Account reinstatement',
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it('suspends Learner through the audited database function', async () => {
    raw.mockResolvedValueOnce([{ updated_id: learnerId, updated_status: 'suspended' }]);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).resolves.toEqual({ id: learnerId, status: 'suspended' });
    expect(raw).toHaveBeenCalledTimes(2);
    expect(String(raw.mock.calls[1][0][0])).toContain('tnm_private.admin_set_user_status');
    expect(raw.mock.calls[1].slice(1)).toEqual([
      admin.userId, learnerId, 'suspended', 'Policy violation',
    ]);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('reactivates a suspended Tutor through the same function', async () => {
    txUser.mockResolvedValue({ role: 'tutor', status: 'suspended' });
    raw.mockResolvedValueOnce([{ updated_id: learnerId, updated_status: 'active' }]);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'active', reason: 'Appeal was approved',
    })).resolves.toEqual({ id: learnerId, status: 'active' });
  });

  it('rejects an update that lost a race to another Admin', async () => {
    raw.mockResolvedValueOnce([]);
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not swallow a transaction or Audit Log failure', async () => {
    raw.mockRejectedValueOnce(new Error('database transaction aborted'));
    await expect(service.updateUserStatus(admin, learnerId, {
      status: 'suspended', reason: 'Policy violation',
    })).rejects.toThrow('database transaction aborted');
  });
});