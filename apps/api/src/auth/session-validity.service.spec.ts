import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';

import type { PrismaService } from '../prisma/prisma.service.js';
import { SessionValidityService } from './session-validity.service.js';

const identity = {
  authUserId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
};
const authoritative = { auth_user_id: identity.authUserId, not_after: null };
const admitted = {
  auth_user_id: identity.authUserId, revoked_at: null, admission_generation: 0n,
  min_generation: 0n, generation: 0n,
};

function setup(config: Record<string, string> = {}) {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValueOnce([authoritative]).mockResolvedValueOnce([admitted]),
  };
  return { prisma, service: new SessionValidityService(prisma as unknown as PrismaService, new ConfigService(config)) };
}

describe('SessionValidityService restricted authoritative session access', () => {
  it('business sessions require an exact Account ID even when the UID has another role', async () => {
    const { service, prisma } = setup();
    const accountId = '44444444-4444-4444-8444-444444444444';
    prisma.$queryRaw.mockReset().mockResolvedValue([{ account_id: accountId, auth_user_id: identity.authUserId }]);
    await expect(service.assertSession({ ...identity, accountId })).resolves.toBeUndefined();
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('auth_v5_session_lookup');
    await expect(service.assertSession({ ...identity, accountId: 'another-account' })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.assertSession({ ...identity, accountId: '' })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('business session lookup never falls back to upstream identity sessions on outage', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw.mockReset().mockRejectedValue(new Error('database offline'));
    await expect(service.assertSession({ ...identity, accountId: identity.authUserId })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('resolves an internal upload principal only from the exact V5 binding, capped by the signed grant', async () => {
    const { service, prisma } = setup();
    const accountId='44444444-4444-4444-8444-444444444444',deadline=Math.floor(Date.now()/1000)+300;
    const row={account_id:accountId,auth_user_id:identity.authUserId,role:'tutor',grant_id:accountId,
      method:'google',context_id:accountId,credential_revision:'2',grant_revision:'3',expires_at:new Date(Date.now()+3600000)};
    prisma.$queryRaw.mockReset().mockResolvedValue([row]);
    expect(await service.resolveAccountPrincipal({...identity,accountId},deadline)).toEqual({
      userId:accountId,authUserId:identity.authUserId,sessionId:identity.sessionId,role:'tutor',grantId:accountId,
      loginMethod:'google',context:accountId,credentialRevision:'2',grantRevision:'3',expiresAt:deadline,
    });
    await expect(service.resolveAccountPrincipal({...identity,accountId:'other'},deadline)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.resolveAccountPrincipal({...identity,accountId},deadline+601)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.$queryRaw.mockResolvedValue([{...row,role:'admin'}]);
    await expect(service.resolveAccountPrincipal({...identity,accountId},deadline)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.$queryRaw.mockResolvedValue([{...row,expires_at:new Date(0)}]);
    await expect(service.resolveAccountPrincipal({...identity,accountId},deadline)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.$queryRaw.mockRejectedValue(new Error('offline'));
    await expect(service.resolveAccountPrincipal({...identity,accountId},deadline)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('stays staged until admission is explicitly ready', async () => {
    const { service, prisma } = setup();
    expect(service.registryEnforced).toBe(false);
    await service.assertActiveSession(identity);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('auth02_session_lookup');
  });

  it('rejects unknown modes and premature enforcement at startup', () => {
    expect(() => setup({ NODE_ENV: 'production' })).toThrow('Production requires enforced session registry');
    expect(() => setup({ NODE_ENV: 'production', AUTH_SESSION_REGISTRY_MODE: 'staged' })).toThrow();
    expect(() => setup({ AUTH_SESSION_REGISTRY_MODE: 'typo' })).toThrow();
    expect(() => setup({ AUTH_SESSION_REGISTRY_MODE: 'enforced' })).toThrow();
    expect(() => setup({ AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'false' })).toThrow();
  });

  it('enforced path requires registry validation without admitting a session', async () => {
    const { service, prisma } = setup({ AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true' });
    prisma.$queryRaw.mockReset().mockResolvedValueOnce([authoritative]).mockResolvedValueOnce([]);
    await expect(service.assertRegisteredSession(identity)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('registered check verifies authoritative session and registry', async () => {
    const { service, prisma } = setup();
    await expect(service.assertRegisteredSession(identity)).resolves.toBeUndefined();
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it.each([null, { auth_user_id: 'foreign-user', not_after: null },
    { auth_user_id: identity.authUserId, not_after: new Date(0) }])(
    'rejects missing, foreign, or expired authoritative sessions', async (session) => {
      const { service, prisma } = setup();
      prisma.$queryRaw.mockReset().mockResolvedValueOnce(session ? [session] : []);
      await expect(service.assertRegisteredSession(identity)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    },
  );

  it('denies a valid upstream session absent from the registry', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw.mockReset().mockResolvedValueOnce([authoritative]).mockResolvedValueOnce([]);
    await expect(service.assertRegisteredSession(identity)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails closed on authoritative SQL accessor outage', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw.mockReset().mockRejectedValueOnce(new Error('database offline'));
    await expect(service.assertRegisteredSession(identity)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('fails closed on registry outage', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw.mockReset().mockResolvedValueOnce([authoritative]).mockRejectedValueOnce(new Error('database offline'));
    await expect(service.assertRegisteredSession(identity)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
