import { describe, expect, it, vi } from 'vitest';
import { authRequestScope, assertScopedSession, bindRequestPrincipal, lockScopedSession } from './auth-scope.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

const principal: AuthPrincipal = {
  userId: '11111111-1111-4111-8111-111111111111',
  authUserId: '22222222-2222-4222-8222-222222222222',
  sessionId: '33333333-3333-4333-8333-333333333333',
  role: 'learner', expiresAt: Math.floor(Date.now() / 1000) + 600,
  context: '44444444-4444-4444-8444-444444444444',
  grantId: '55555555-5555-4555-8555-555555555555',
  loginMethod: 'email_password', credentialRevision: '3', grantRevision: '2',
};
const row = {
  account_id: principal.userId, auth_user_id: principal.authUserId, grant_id: principal.grantId,
  method: principal.loginMethod, context_id: principal.context,
  credential_revision: principal.credentialRevision, grant_revision: principal.grantRevision,
};

describe('V5 transaction session boundary under existing actor row locks', () => {
  it('isolates concurrent HTTP scopes', async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([row]) };
    const accepted = authRequestScope.run({}, async () => {
      bindRequestPrincipal(principal);
      await Promise.resolve();
      await assertScopedSession(tx as never, principal.userId);
    });
    const anonymous = authRequestScope.run({}, () => assertScopedSession(tx as never, principal.userId));
    await expect(accepted).resolves.toBeUndefined();
    await expect(anonymous).rejects.toMatchObject({ status: 401 });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.calls[0][0].join('?')).not.toContain('advisory');
  });

  it.each(['account_id', 'auth_user_id', 'grant_id', 'method', 'context_id', 'credential_revision', 'grant_revision'])(
    'rejects stale or changed %s before the domain mutation', async (key) => {
      const tx = { $queryRaw: vi.fn().mockResolvedValue([{ ...row, [key]: 'changed' }]) };
      await expect(authRequestScope.run({ principal }, () => assertScopedSession(tx as never, principal.userId)))
        .rejects.toMatchObject({ status: 401 });
    },
  );

  it('checks only the acting account when ordered domain locks also include counterparties', async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([row]) };
    await authRequestScope.run({ principal }, () => assertScopedSession(tx as never, principal.authUserId));
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    await assertScopedSession(tx as never, principal.userId);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('rejects expired access claims even if a database refresh context is still live', async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([row]) };
    await expect(authRequestScope.run({ principal: { ...principal, expiresAt: 1 } },
      () => assertScopedSession(tx as never, principal.userId))).rejects.toMatchObject({ status: 401 });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
  it('locks the actor before revalidating its live session in actor-first RPC wrappers', async () => {
    const tx={$queryRaw:vi.fn().mockResolvedValueOnce([{id:principal.userId}]).mockResolvedValueOnce([row])};
    await authRequestScope.run({principal},()=>lockScopedSession(tx as never,principal.userId));
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect(tx.$queryRaw.mock.calls[0][1]).toBe(principal.userId);
    expect(tx.$queryRaw.mock.calls[1][0].join('?')).toContain('auth_v5_session_lookup');
  });
  it('does not let an anonymous HTTP scope or another actor use an actor-first wrapper', async () => {
    const tx={$queryRaw:vi.fn()};
    await expect(authRequestScope.run({},()=>lockScopedSession(tx as never,principal.userId))).rejects.toMatchObject({status:401});
    await expect(authRequestScope.run({principal},()=>lockScopedSession(tx as never,principal.authUserId))).rejects.toMatchObject({status:401});
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
  it('rejects revoked actor-first sessions and keeps internal workers on their explicit domain authorization', async () => {
    const tx={$queryRaw:vi.fn().mockResolvedValue([])};
    await expect(authRequestScope.run({principal},()=>lockScopedSession(tx as never,principal.userId))).rejects.toMatchObject({status:401});
    tx.$queryRaw.mockClear();
    await lockScopedSession(tx as never,principal.userId);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
