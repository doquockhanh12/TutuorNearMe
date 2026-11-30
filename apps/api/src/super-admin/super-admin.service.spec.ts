import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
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
  let transactionOpen = false;
  const findFirst = vi.fn();
  const prisma = {
    public_users: { findMany: vi.fn(), count: vi.fn(), findFirst },
    $transaction: vi.fn(async (fn: Function) => fn({
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      public_users: { ...prisma.public_users, findUnique },
    })),
  };
  const config = { get: vi.fn(), getOrThrow: vi.fn() };
  const service = new SuperAdminService(prisma as unknown as PrismaService, config as never);

  beforeEach(() => {
    vi.resetAllMocks();
    transactionOpen = false;
    prisma.$transaction.mockImplementation(async (fn: Function) => {
      transactionOpen = true;
      try {
        return await fn({
          $queryRaw: queryRaw,
          $executeRaw: executeRaw,
          public_users: { ...prisma.public_users, findUnique },
        });
      } finally {
        transactionOpen = false;
      }
    });
    executeRaw.mockResolvedValue(1);
    queryRaw.mockResolvedValue([{ role: 'super_admin', status: 'active' }]);
    findFirst.mockResolvedValue(null);
    config.get.mockReturnValue('test-server-key');
    config.getOrThrow.mockReturnValue('https://example.supabase.co');
  });

  it('only lists Admin accounts with server-side pagination', async () => {
    prisma.public_users.findMany.mockResolvedValue([{ id: target, role: 'admin' }]);
    prisma.public_users.count.mockResolvedValue(1);
    const result = await service.listAdmins(actor, { page: 1, limit: 10, order: 'desc', status: 'active' });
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
    const fetchMock = vi.fn().mockImplementation(async () => {
      expect(transactionOpen).toBe(false);
      expect(queryRaw).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledTimes(1);
      return Response.json({ id: target });
    });
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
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
    expect(queryRaw).toHaveBeenCalledTimes(3);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    const rawSql = String(queryRaw.mock.calls[2][0][0]);
    expect(rawSql).toContain('tnm_private.super_admin_create_registered');
    const sqlArgs = queryRaw.mock.calls[2].slice(1);
    expect(sqlArgs).not.toContain(credentials.password);
  });

  it('does not silently retry on a database registration failure', async () => {
    prisma.public_users.findFirst.mockResolvedValue(null);
    config.get.mockReturnValue('test-server-key');
    config.getOrThrow.mockReturnValue('https://example.supabase.co');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: target }));
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockRejectedValueOnce(new Error('DB transaction rejected'));

    await expect(service.createAdmin(actor, credentials))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it.each([
    { label: 'missing', rows: [], error: UnauthorizedException },
    { label: 'suspended', rows: [{ role: 'super_admin', status: 'suspended' }], error: ForbiddenException },
    { label: 'demoted', rows: [{ role: 'admin', status: 'active' }], error: ForbiddenException },
  ])('rejects a $label DB actor before calling Auth', async ({ rows, error }) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockResolvedValueOnce(rows);
    await expect(service.createAdmin(actor, credentials)).rejects.toBeInstanceOf(error);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('checks for an existing email while the preflight actor lock is held', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    findFirst.mockImplementationOnce(async () => {
      expect(transactionOpen).toBe(true);
      expect(queryRaw).toHaveBeenCalledTimes(1);
      return { id: target };
    });
    await expect(service.createAdmin(actor, { ...credentials, email: ' Admin@Example.com ' }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(findFirst).toHaveBeenCalledWith({
      where: { email: { equals: credentials.email, mode: 'insensitive' } },
      select: { id: true },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not call Auth when the preflight transaction fails', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockRejectedValueOnce(new Error('DB unavailable'));
    await expect(service.createAdmin(actor, credentials)).rejects.toThrow('DB unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'transport failure', response: () => Promise.reject(new Error('connection lost')) },
    { label: 'timeout', response: () => Promise.reject(new DOMException('timed out', 'TimeoutError')) },
    { label: 'upstream 5xx', response: () => Promise.resolve(new Response(null, { status: 500 })) },
    { label: 'missing Auth ID', response: () => Promise.resolve(Response.json({})) },
    { label: 'invalid Auth ID', response: () => Promise.resolve(Response.json({ id: 'invalid' })) },
    { label: 'invalid JSON', response: () => Promise.resolve(new Response('{')) },
  ])('requires reconciliation after $label without retry or deletion', async ({ response }) => {
    const fetchMock = vi.fn().mockImplementation(response);
    vi.stubGlobal('fetch', fetchMock);
    const error = await service.createAdmin(actor, credentials).catch(error => error);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getResponse()).toMatchObject({
      code: 'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED',
      retryable: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it.each([400, 409, 422])('does not register or retry an explicit Auth rejection (%s)', async status => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(service.createAdmin(actor, credentials))
      .rejects.toBeInstanceOf(status === 409 ? ConflictException : BadRequestException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('revalidates an actor revoked during HTTP and leaves the Auth account for reconciliation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: target }));
    vi.stubGlobal('fetch', fetchMock);
    queryRaw.mockResolvedValueOnce([{ role: 'super_admin', status: 'active' }])
      .mockResolvedValueOnce([{ role: 'super_admin', status: 'suspended' }]);
    const error = await service.createAdmin(actor, credentials).catch(error => error);
    expect(error.getResponse()).toMatchObject({
      code: 'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED',
      retryable: false,
    });
    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });
});
