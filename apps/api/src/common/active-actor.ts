import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { Prisma } from '../generated/prisma/client.js';
import { assertScopedSession } from '../auth/auth-scope.js';

export async function lockActiveActor(tx: Prisma.TransactionClient, actor: Pick<AuthPrincipal, 'userId' | 'role'>) {
  const rows = await tx.$queryRaw<Array<{ role: string; status: string }>>`
    SELECT role, status FROM public.users WHERE id=${actor.userId}::uuid FOR UPDATE`;
  if (!rows[0]) throw new UnauthorizedException('Account not found');
  if (rows[0].role !== actor.role || rows[0].status !== 'active') {
    throw new ForbiddenException('Account is not active in this role');
  }
  await assertScopedSession(tx, actor.userId);
  await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
}
