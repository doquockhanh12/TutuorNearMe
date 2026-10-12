import 'reflect-metadata';
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { IdentityVerificationGuard } from './identity-verification.guard.js';

vi.mock('../prisma/prisma.service.js', () => ({ PrismaService: class {} }));

const userId = '00000000-0000-4000-8000-000000000001';
function context(request: object, type = 'http'): ExecutionContext {
  const authenticated = request as { auth?: object };
  return {
    getType: () => type,
    switchToHttp: () => ({ getRequest: () => ({ ...request,
      ...(authenticated.auth ? { auth: { role: 'learner', ...authenticated.auth } } : {}),
    }) }),
  } as unknown as ExecutionContext;
}
function harness(
  user: { identity_verification_status: string | null; status: string } | null,
) {
  const findUnique = vi.fn().mockResolvedValue(user ? { role: 'learner', ...user } : null);
  const prisma = { public_users: { findUnique } } as unknown as PrismaService;
  return { guard: new IdentityVerificationGuard(prisma), findUnique };
}

describe('IdentityVerificationGuard', () => {
  it('reads authoritative status using the principal id, ignoring request body and cached identity claims', async () => {
    const { guard, findUnique } = harness({
      identity_verification_status: 'verified',
      status: 'active',
    });
    await expect(
      guard.canActivate(
        context({
          auth: { userId, identity_verification_status: 'unverified' },
          body: {
            userId: 'someone-else',
            identity_verification_status: 'verified',
          },
        }),
      ),
    ).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: userId },
      select: { identity_verification_status: true, status: true, role: true },
    });
  });

  it.each(['unverified', 'pending', 'rejected', 'unknown', null])(
    'denies authoritative %s status',
    async (status) => {
      const { guard } = harness({
        identity_verification_status: status,
        status: 'active',
      });
      await expect(
        guard.canActivate(
          context({
            auth: { userId, identity_verification_status: 'verified' },
          }),
        ),
      ).rejects.toMatchObject({
        status: 403,
        response: {
          code: 'IDENTITY_VERIFICATION_REQUIRED',
          message: 'Identity verification is required',
        },
      });
    },
  );

  it.each([{}, { auth: {} }, { auth: { userId: '' } }])(
    'rejects missing principal before querying: %j',
    async (request) => {
      const { guard, findUnique } = harness(null);
      await expect(guard.canActivate(context(request))).rejects.toThrow(
        UnauthorizedException,
      );
      expect(findUnique).not.toHaveBeenCalled();
    },
  );

  it('rejects unsupported contexts before querying', async () => {
    const { guard, findUnique } = harness(null);
    await expect(
      guard.canActivate(context({ auth: { userId } }, 'rpc')),
    ).rejects.toThrow(UnauthorizedException);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('returns 401 when the authoritative user is missing', async () => {
    const { guard } = harness(null);
    await expect(
      guard.canActivate(context({ auth: { userId } })),
    ).rejects.toThrow(new UnauthorizedException('Account not found'));
  });

  it('denies an inactive verified account', async () => {
    const { guard } = harness({
      identity_verification_status: 'verified',
      status: 'suspended',
    });
    await expect(
      guard.canActivate(context({ auth: { userId } })),
    ).rejects.toThrow(new ForbiddenException('Account is not active'));
  });

  it('sanitizes database failures to 503', async () => {
    const { guard, findUnique } = harness(null);
    findUnique.mockRejectedValue(new Error('Database private details'));
    await expect(
      guard.canActivate(context({ auth: { userId } })),
    ).rejects.toThrow(
      new ServiceUnavailableException('Identity verification unavailable'),
    );
  });
  it('rejects an authoritative role changed after authentication', async () => {
    const { guard, findUnique } = harness({ identity_verification_status: 'verified', status: 'active' });
    findUnique.mockResolvedValue({ identity_verification_status: 'verified', status: 'active', role: 'tutor' });
    await expect(guard.canActivate(context({ auth: { userId, role: 'learner' } }))).rejects.toThrow('Account role changed');
  });
});
