import { BadGatewayException, BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../prisma/prisma.service.js', () => ({ PrismaService: class {} }));
import type { PrismaService } from '../../prisma/prisma.service.js';
import { ProvisioningService } from './provisioning.service.js';
import { RegisterDto } from './register.dto.js';
import type { ProvisioningPrincipal } from './provisioning.types.js';

const principal: ProvisioningPrincipal = {
  authUserId: '10000000-0000-0000-0000-000000000001',
  sessionId: '20000000-0000-0000-0000-000000000001',
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  authTransport: 'bearer', accessToken: 'test-access-token',
};
const user = { id: '30000000-0000-0000-0000-000000000001', role: 'learner', status: 'active', identity_verification_status: 'unverified' };
const upstreamUser = { id: principal.authUserId, aud: 'authenticated', is_anonymous: false };
const confirmedAt = '2026-01-01T00:00:00.123456Z';

function setup(existing?: typeof user, payload: unknown = upstreamUser) {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1), $queryRaw: vi.fn(async (sql: TemplateStringsArray, ...values: unknown[]) => {
      const text = sql.join('?');
      if (text.includes('app_session_bindings')) return [{ auth_user_id: principal.authUserId, admission_generation: 0n, revoked_at: null, min_generation: 0n, generation: 0n }];
      if (text.includes('app_session_user_barriers')) return [{ min_generation: 0n }];
      if (text.includes('auth02_session_lookup')) return [{ auth_user_id: principal.authUserId, not_after: null }];
      if (text.includes('INSERT INTO public.users')) return [{ ...user, role: values[1] }];
      return existing ? [{ ...existing }] : [];
    }),
    public_users: {
      create: vi.fn().mockImplementation(({ data }: { data: { role: string } }) => ({ ...user, role: data.role })),
      update: vi.fn().mockResolvedValue({ id: user.id }),
    },
    learner_profiles: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ user_id: user.id }) },
    tutor_profiles: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ id: 'profile' }) },
  };
  const prisma = { $transaction: vi.fn().mockImplementation((operation: (client: typeof tx) => unknown) => operation(tx)) };
  const config = { getOrThrow: (key: string) => key === 'SUPABASE_URL' ? 'https://example.supabase.co' : 'test-publishable-key' } as ConfigService;
  const fetcher = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(payload), { status: 200 })));
  vi.stubGlobal('fetch', fetcher);
  return { service: new ProvisioningService(prisma as unknown as PrismaService, config), tx, prisma, fetcher };
}

afterEach(() => vi.unstubAllGlobals());

describe('registration boundary', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  it('trims displayName without accepting client identity or role', async () => {
    expect(await pipe.transform({ displayName: '  Learner Name  ' }, { type: 'body', metatype: RegisterDto })).toEqual({ displayName: 'Learner Name' });
    for (const key of ['role', 'authId', 'password', 'email', 'phone', 'identityVerificationStatus']) {
      await expect(pipe.transform({ displayName: 'Name', [key]: 'injected' }, { type: 'body', metatype: RegisterDto })).rejects.toBeInstanceOf(BadRequestException);
    }
  });
  it.each([undefined, null, 12, '', ' a ', 'x'.repeat(151)])('rejects invalid displayName %s', async (displayName) => {
    await expect(pipe.transform({ displayName }, { type: 'body', metatype: RegisterDto })).rejects.toBeInstanceOf(BadRequestException);
    const { service, prisma, fetcher } = setup();
    await expect(service.register('learner', { displayName } as RegisterDto, principal)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('rejects extra properties or expired principal even outside ValidationPipe', async () => {
    const { service, fetcher } = setup();
    await expect(service.register('learner', { displayName: 'Name', role: 'admin' } as RegisterDto, principal)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.register('learner', { displayName: 'Name' }, { ...principal, expiresAt: 1 })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('transactional provisioning', () => {
  it.each(['23505', '23514', '40001', '40P01'])('maps Prisma 7 adapter SQLSTATE %s to a sanitized conflict', async code => {
    const { service, prisma } = setup();
    prisma.$transaction.mockRejectedValue({ code: 'P2010', meta: {
      driverAdapterError: { cause: { originalCode: code, originalMessage: 'private SQL canary' } },
    } });
    const error = await service.register('learner', { displayName: 'Name' }, principal).catch(error => error);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ code: 'REGISTRATION_ACCOUNT_CONFLICT' });
    expect(JSON.stringify(error.getResponse())).not.toContain('canary');
  });

  it.each(['learner', 'tutor'] as const)('creates %s with defaults and no identity/status/password setters', async (role) => {
    const { service, tx, fetcher } = setup();
    expect(await service.register(role, { displayName: '  Display Name  ' }, principal)).toEqual({ user: { id: user.id, role }, identityVerificationRequired: true });
    const inserted = tx.$queryRaw.mock.calls.find(([sql]) => sql.join('').includes('INSERT INTO public.users'))!;
    expect(inserted.slice(1)).toEqual([principal.authUserId, role, 'Display Name', 'Display Name', null, null, null, null]);
    expect(tx.$executeRaw.mock.calls.some(([sql]) => sql.join('').includes('INSERT INTO public.' + (role === 'learner' ? 'learner_profiles' : 'tutor_profiles')))).toBe(true);
    expect(tx.$executeRaw.mock.calls[0][0].join('')).toContain('pg_advisory_xact_lock');
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
    expect(String(fetcher.mock.calls[0][0])).toBe('https://example.supabase.co/auth/v1/user');
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'GET', redirect: 'error', headers: { apikey: 'test-publishable-key', Authorization: 'Bearer test-access-token' } });
    expect(fetcher.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
  it('same-role retries preserve displayName and verified identity and do not duplicate profile', async () => {
    const { service, tx } = setup({ ...user, identity_verification_status: 'verified' });
    tx.learner_profiles.findUnique.mockResolvedValue({ user_id: user.id });
    for (const displayName of ['Original', 'Replacement']) {
      expect(await service.register('learner', { displayName }, principal)).toEqual({ user: { id: user.id, role: 'learner' }, identityVerificationRequired: false });
    }
    expect(tx.public_users.create).not.toHaveBeenCalled();
    expect(tx.public_users.update).not.toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.learner_profiles.create).not.toHaveBeenCalled();
  });
  it.each(['learner', 'tutor'] as const)('repairs a missing %s profile without recreating user', async (role) => {
    const { service, tx } = setup({ ...user, role });
    await service.register(role, { displayName: 'Name' }, principal);
    expect(tx.public_users.create).not.toHaveBeenCalled();
    expect(tx.$executeRaw.mock.calls.filter(([sql]) => sql.join('').includes('INSERT INTO public.' + (role === 'learner' ? 'learner_profiles' : 'tutor_profiles')))).toHaveLength(1);
  });
  it('returns stable role-conflict code and no writes', async () => {
    const { service, tx } = setup({ ...user, role: 'admin' });
    const error = await service.register('learner', { displayName: 'Name' }, principal).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({ code: 'REGISTRATION_ROLE_CONFLICT' });
    expect(tx.public_users.update).not.toHaveBeenCalled();
    expect(tx.learner_profiles.create).not.toHaveBeenCalled();
  });
  it.each(['suspended', 'deactivated', 'banned'])('never reactivates %s account', async (status) => {
    const { service, tx } = setup({ ...user, status });
    await expect(service.register('learner', { displayName: 'Name' }, principal)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.public_users.update).not.toHaveBeenCalled();
    expect(tx.learner_profiles.create).not.toHaveBeenCalled();
  });
  it('rolls back creation when the role profile fails and sanitizes database errors', async () => {
    const { service, tx, prisma } = setup();
    let committed = false;
    prisma.$transaction.mockImplementation(async (operation: (client: typeof tx) => unknown) => {
      const result = await operation(tx);
      committed = true;
      return result;
    });
    tx.$executeRaw.mockImplementation(async (sql: TemplateStringsArray) => {
      if (sql.join('').includes('INSERT INTO public.learner_profiles')) throw new Error('secret database details');
      return 1;
    });
    const error = await service.register('learner', { displayName: 'Name' }, principal).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).toBe('Registration unavailable');
    expect(committed).toBe(false);
  });
});

describe('authenticated contact synchronization', () => {
  it('copies only explicit confirmed contacts and ignores metadata authorization/identity claims', async () => {
    const { service, tx } = setup(undefined, { ...upstreamUser, email: 'real@example.com', email_confirmed_at: confirmedAt, phone: '84912345678', phone_confirmed_at: confirmedAt,
      user_metadata: { role: 'admin', legal_name: 'Injected', identity_verification_status: 'verified' }, app_metadata: { role: 'admin' } });
    await service.register('learner', { displayName: 'Name' }, principal);
    const inserted = tx.$queryRaw.mock.calls.find(([sql]) => sql.join('').includes('INSERT INTO public.users'))!;
    expect(inserted.slice(5)).toEqual(['real@example.com', confirmedAt, '+84912345678', confirmedAt]);
    expect(inserted[0].join('')).toContain('::timestamptz');
    expect(tx.public_users.update).not.toHaveBeenCalled();
  });
  it('does not invent absent contacts or synchronize unconfirmed contacts', async () => {
    const { service, tx } = setup(user, { ...upstreamUser, email: 'unconfirmed@example.com', email_confirmed_at: null, phone: '+84912345678', phone_confirmed_at: null,
      user_metadata: { email: 'invented@example.com', phone: '+84999999999' } });
    await service.register('learner', { displayName: 'Name' }, principal);
    expect(tx.public_users.update).not.toHaveBeenCalled();
  });
  it('preserves existing contacts on stale retries instead of downgrading confirmation', async () => {
    const { service, tx } = setup(user, { ...upstreamUser, email: 'old@example.com', email_confirmed_at: confirmedAt });
    await service.register('learner', { displayName: 'Name' }, principal);
    expect(tx.$executeRaw.mock.calls.some(([sql]) => sql.join('').includes('UPDATE public.users'))).toBe(false);
  });
  it('rejects a revoked or absent registered session before account writes', async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockImplementation(async (sql: TemplateStringsArray) => {
      if (sql.join('').includes('app_session_user_barriers')) return [{ min_generation: 0n }];
      if (sql.join('').includes('auth02_session_lookup')) return [{ auth_user_id: principal.authUserId, not_after: null }];
      return [];
    });
    await expect(service.register('learner', { displayName: 'Name' }, principal)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.$queryRaw.mock.calls.some(([sql]) => sql.join('').includes('INSERT INTO public.users'))).toBe(false);
  });
  it('rejects expiry while fetching contacts before writing the account', async () => {
    const { service, tx, fetcher } = setup();
    const delayed = { ...principal };
    fetcher.mockImplementation(async () => {
      delayed.expiresAt = 1;
      return new Response(JSON.stringify(upstreamUser), { status: 200 });
    });
    await expect(service.register('learner', { displayName: 'Name' }, delayed)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.$queryRaw.mock.calls.some(([sql]) => sql.join('').includes('INSERT INTO public.users'))).toBe(false);
  });
  it.each([
    null, [], { ...upstreamUser, is_anonymous: undefined }, { ...upstreamUser, aud: 'anon' },
    { ...upstreamUser, email: 42 }, { ...upstreamUser, email: 'bad' },
    { ...upstreamUser, phone: '123' }, { ...upstreamUser, phone: {} },
    { ...upstreamUser, email_confirmed_at: 'not-a-date' },
    { ...upstreamUser, phone_confirmed_at: 1 }, { ...upstreamUser, email_confirmed_at: confirmedAt },
  ])('rejects malformed upstream payload without provisioning', async (payload) => {
    const { service, prisma } = setup(undefined, payload);
    await expect(service.register('learner', { displayName: 'Name' }, principal)).rejects.toBeInstanceOf(BadGatewayException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects wrong user id and anonymous user without provisioning', async () => {
    for (const [payload, expected] of [
      [{ ...upstreamUser, id: 'other' }, UnauthorizedException],
      [{ ...upstreamUser, is_anonymous: true }, ForbiddenException],
    ] as const) {
      const { service, prisma } = setup(undefined, payload);
      await expect(service.register('learner', { displayName: 'Name' }, principal)).rejects.toBeInstanceOf(expected);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });
  it.each([401, 429, 500])('sanitizes upstream status %s and returns no upstream body', async (status) => {
    const { service, fetcher, prisma } = setup();
    fetcher.mockResolvedValue(new Response('private upstream details', { status }));
    const error = await service.register('learner', { displayName: 'Name' }, principal).catch((error: unknown) => error);
    expect((error as { getStatus(): number }).getStatus()).toBe(status === 500 ? 503 : status);
    expect((error as Error).message).not.toContain('private');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects malformed JSON from a successful upstream response', async () => {
    const { service, fetcher, prisma } = setup();
    fetcher.mockResolvedValue(new Response('{invalid-json', { status: 200 }));
    await expect(service.register('learner', { displayName: 'Name' }, principal)).rejects.toBeInstanceOf(BadGatewayException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('sanitizes timeout/network failure before writing', async () => {
    const { service, fetcher, prisma } = setup();
    fetcher.mockRejectedValue(new Error('access token secret'));
    await expect(service.register('learner', { displayName: 'Name' }, principal)).rejects.toThrow('Authentication service unavailable');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
