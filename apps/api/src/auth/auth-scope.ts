import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, type NestMiddleware, UnauthorizedException } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

export const authRequestScope = new AsyncLocalStorage<{ principal?: AuthPrincipal }>();

@Injectable()
export class AuthScopeMiddleware implements NestMiddleware {
  use(_request: Request, _response: Response, next: NextFunction) {
    authRequestScope.run({}, next);
  }
}

export function bindRequestPrincipal(principal: AuthPrincipal) {
  const scope = authRequestScope.getStore();
  if (scope) scope.principal = principal;
}

const invalid = () => new UnauthorizedException({
  code: 'AUTH_SESSION_INVALID', message: 'Session is no longer authorized',
});

/** Caller already holds this actor's public.users row lock, as do V5 credential mutations. */
export async function assertTransactionSession(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  principal: AuthPrincipal,
) {
  if (!principal.context || !principal.grantId || !principal.loginMethod
    || !principal.credentialRevision || !principal.grantRevision
    || principal.expiresAt <= Date.now() / 1000) throw invalid();
  const rows = await tx.$queryRaw<Array<{
    account_id: string; auth_user_id: string; grant_id: string; method: string;
    context_id: string; credential_revision: string; grant_revision: string;
  }>>`
    SELECT account_id, auth_user_id, grant_id, method, context_id, credential_revision, grant_revision
    FROM tnm_private.auth_v5_session_lookup(${principal.sessionId}::uuid)`;
  const row = rows[0];
  if (!row || row.account_id !== principal.userId || row.auth_user_id !== principal.authUserId
    || row.grant_id !== principal.grantId || row.method !== principal.loginMethod
    || row.context_id !== principal.context || row.credential_revision !== principal.credentialRevision
    || row.grant_revision !== principal.grantRevision) throw invalid();
}

export async function assertScopedSession(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  lockedUserId: string,
) {
  const scope = authRequestScope.getStore();
  // Non-HTTP workers keep their explicit domain authorization; they never inherit a browser principal.
  if (!scope) return;
  if (!scope.principal) throw invalid();
  // These helpers also lock counterparties. Validate the actor when its own row is locked.
  if (scope.principal.userId === lockedUserId) await assertTransactionSession(tx, scope.principal);
}

/** Mirrors the actor-first lock order of media/eKYC RPCs; never use before sorted participant locks. */
export async function lockScopedSession(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  actorId: string,
) {
  const scope = authRequestScope.getStore();
  if (!scope) return;
  const principal = scope.principal;
  if (!principal || (actorId && principal.userId !== actorId)) throw invalid();
  await tx.$queryRaw`SELECT id FROM public.users WHERE id=${principal.userId}::uuid FOR UPDATE`;
  await assertTransactionSession(tx, principal);
}
