import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../generated/prisma/client.js';
import {
  assertIdentityVerified,
  lockVerifiedUser,
} from './identity-verification.policy.js';

const required = {
  code: 'IDENTITY_VERIFICATION_REQUIRED',
  message: 'Identity verification is required',
};
const userId = '00000000-0000-4000-8000-000000000001';

function transaction(
  rows: Array<{ identity_verification_status: string | null; status: string }>,
) {
  const query = vi.fn().mockResolvedValue(rows);
  return {
    query,
    tx: { $queryRaw: query } as unknown as Pick<
      Prisma.TransactionClient,
      '$queryRaw'
    >,
  };
}

describe('assertIdentityVerified', () => {
  it('allows only verified identity', () => {
    expect(assertIdentityVerified('verified')).toBeUndefined();
  });

  it.each([
    'unverified',
    'pending',
    'rejected',
    'unknown',
    'VERIFIED',
    '',
    null,
    undefined,
  ])('fails closed for %s without exposing the stored status', (status) => {
    try {
      assertIdentityVerified(status);
      expect.fail('Expected verification denial');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getStatus()).toBe(403);
      expect((error as ForbiddenException).getResponse()).toEqual(required);
    }
  });
});

describe('lockVerifiedUser', () => {
  it('locks the parameterized authoritative user row before allowing an active verified user', async () => {
    const { tx, query } = transaction([
      { identity_verification_status: 'verified', status: 'active' },
    ]);
    await expect(lockVerifiedUser(tx, userId)).resolves.toBeUndefined();
    const [strings, parameter] = query.mock.calls[0] as [
      TemplateStringsArray,
      string,
    ];
    expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(
      'SELECT identity_verification_status, status, role FROM public.users WHERE id = ?::uuid FOR UPDATE',
    );
    expect(parameter).toBe(userId);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each(['unverified', 'pending', 'rejected', 'unknown', null])(
    'denies active %s accounts',
    async (status) => {
      const { tx } = transaction([
        { identity_verification_status: status, status: 'active' },
      ]);
      await expect(lockVerifiedUser(tx, userId)).rejects.toMatchObject({
        response: required,
        status: 403,
      });
    },
  );

  it.each(['inactive', 'suspended', 'deleted', 'unknown', ''])(
    'denies verified %s accounts',
    async (status) => {
      const { tx } = transaction([
        { identity_verification_status: 'verified', status },
      ]);
      await expect(lockVerifiedUser(tx, userId)).rejects.toThrow(
        new ForbiddenException('Account is not active'),
      );
    },
  );

  it('returns 401 for a missing user', async () => {
    const { tx } = transaction([]);
    await expect(lockVerifiedUser(tx, userId)).rejects.toThrow(
      new UnauthorizedException('Account not found'),
    );
  });

  it('sanitizes database failures to 503', async () => {
    const { tx, query } = transaction([]);
    query.mockRejectedValue(new Error('SQL detail with private identity data'));
    await expect(lockVerifiedUser(tx, userId)).rejects.toThrow(
      new ServiceUnavailableException('Identity verification unavailable'),
    );
  });
});
