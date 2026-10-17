import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { afterEach } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { SuperAdminService } from './super-admin.service.js';

describe('SuperAdminService', () => {
  const actor = {
    userId: '00000000-0000-4000-8000-000000000001',
    authUserId: '00000000-0000-4000-8000-000000000003',
    sessionId: '00000000-0000-4000-8000-000000000004',
    role: 'super_admin' as const,
    expiresAt: 2000000000,
  };
  const target = '00000000-0000-4000-8000-000000000002';
  const queryRaw = vi.fn();
  const executeRaw = vi.fn();
  const findUnique = vi.fn();
  const prisma = {
    public_users: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: Function) => fn({
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      public_users: { findUnique },
    })),
  };
  const config = { get: vi.fn(), getOrThrow: vi.fn() };
  const service = new SuperAdminService(prisma as unknown as PrismaService, config as never);

  beforeEach(() => {
    vi.clearAllMocks();
    executeRaw.mockResolvedValue(1);
  });

  it('only lists Admin accounts with server-side pagination', async () => {
    prisma.public_users.findMany.mockResolvedValue([{ id: target, role: 'admin' }]);
    prisma.public_users.count.mockResolvedValue(1);
    const result = await service.listAdmins({ page: 1, limit: 10, order: 'desc', status: 'active' });
    expect(result.meta.total).toBe(1);
    expect(prisma.public_users.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ role: 'admin', status: 'active' }),
      skip: 0, take: 11,
    }));
  });

  it('rejects a non-Super Admin without accessing the database', async () => {
    await expect(service.changeStatus({ ...actor, role: 'admin' }, target, 'suspended', { reason: 'Policy violation' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not lock accounts that do not have the Admin role', async () => {
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }]);
    findUnique.mockResolvedValueOnce({ role: 'learner', status: 'active' });
    await expect(service.changeStatus(actor, target, 'suspended', { reason: 'Policy violation' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a duplicate status transition', async () => {
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }]);
    findUnique.mockResolvedValueOnce({ role: 'admin', status: 'suspended' });
    await expect(service.changeStatus(actor, target, 'suspended', { reason: 'Policy violation' }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('calls the restricted DB function for a valid status change', async () => {
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockResolvedValueOnce([{ updated_id: target, updated_status: 'suspended' }]);
    findUnique.mockResolvedValueOnce({ role: 'admin', status: 'active' });
    await expect(service.changeStatus(actor, target, 'suspended', { reason: 'Policy violation' }))
      .resolves.toEqual({ id: target, status: 'suspended' });
    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });

  const credentials = {
    email: 'admin@example.com',
    fullName: 'Example Admin',
    password: 'StrongTemporary123!',
  };

  afterEach(() => vi.unstubAllGlobals());

  it('rejects weak initial passwords without querying Auth', async () => {
    await expect(service.createAdmin(actor, { ...credentials, password: 'weak' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a non-Super Admin before account creation', async () => {
    await expect(service.createAdmin({ ...actor, role: 'learner' }, credentials))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.public_users.findFirst).not.toHaveBeenCalled();
  });

  it('refuses account creation without the server-side Auth Admin secret', async () => {
    config.get.mockReturnValue(undefined);
    prisma.public_users.findFirst.mockResolvedValue(null);
    await expect(service.createAdmin(actor, credentials))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('creates an Auth user and registers only the Admin profile in the private database function', async () => {
    prisma.public_users.findFirst.mockResolvedValue(null);
    config.get.mockReturnValue('test-server-key');
    config.getOrThrow.mockReturnValue('https://example.supabase.co');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: target }));
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockResolvedValueOnce([{ created_id: target, created_email: credentials.email, created_name: credentials.fullName }]);

    await expect(service.createAdmin(actor, credentials)).resolves.toEqual({
      id: target, email: credentials.email, full_name: credentials.fullName,
      role: 'admin', status: 'active',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/auth/v1/admin/users',
      expect.objectContaining({ method: 'POST', redirect: 'error' }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: credentials.email, password: credentials.password, email_confirm: true,
    });
    expect(queryRaw).toHaveBeenCalledTimes(2);
    const rawSql = String(queryRaw.mock.calls[1][0][0]);
    expect(rawSql).toContain('tnm_private.super_admin_create_registered');
    const sqlArgs = queryRaw.mock.calls[1].slice(1);
    expect(sqlArgs).not.toContain(credentials.password);
  });

  it('does not silently retry on a database registration failure', async () => {
    prisma.public_users.findFirst.mockResolvedValue(null);
    config.get.mockReturnValue('test-server-key');
    config.getOrThrow.mockReturnValue('https://example.supabase.co');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: target }));
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockRejectedValueOnce(new Error('DB transaction rejected'));

    await expect(service.createAdmin(actor, credentials))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
