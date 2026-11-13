import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { assertScopedSession } from '../auth/auth-scope.js';

export function assertIdentityVerified(
  status: string | null | undefined,
): void {
  if (status !== 'verified') {
    throw new ForbiddenException({
      code: 'IDENTITY_VERIFICATION_REQUIRED',
      message: 'Identity verification is required',
    });
  }
}

export async function lockVerifiedUser(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  userId: string,
  expectedRole?: 'learner' | 'tutor',
): Promise<void> {
  let rows: Array<{
    identity_verification_status: string | null;
    status: string;
    role: string;
  }>;
  try {
    rows = await tx.$queryRaw<typeof rows>`
      SELECT identity_verification_status, status, role FROM public.users
      WHERE id = ${userId}::uuid FOR UPDATE`;
  } catch {
    throw new ServiceUnavailableException('Identity verification unavailable');
  }

  const user = rows[0];
  if (!user) throw new UnauthorizedException('Account not found');
  if (user.status !== 'active')
    throw new ForbiddenException('Account is not active');
  if (expectedRole && user.role !== expectedRole) throw new ForbiddenException('Account role changed');
  await assertScopedSession(tx, userId);
  assertIdentityVerified(user.identity_verification_status);
}
