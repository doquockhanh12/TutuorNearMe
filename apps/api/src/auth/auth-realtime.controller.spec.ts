import 'reflect-metadata';
import type { MessageEvent } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthRealtimeController } from './auth-realtime.controller.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

const actor: AuthPrincipal = {
  userId: '11111111-1111-4111-8111-111111111111',
  authUserId: '22222222-2222-4222-8222-222222222222',
  sessionId: '33333333-3333-4333-8333-333333333333',
  context: '44444444-4444-4444-8444-444444444444',
  grantId: '55555555-5555-4555-8555-555555555555',
  role: 'learner',
  loginMethod: 'email_password',
  credentialRevision: '1',
  grantRevision: '2',
  accessScope: 'business',
  expiresAt: Date.now() / 1000 + 120,
};

describe('account notification stream', () => {
  it('denies onboarding and discipline-limited sessions before opening a DB transaction', () => {
    const $transaction = vi.fn();
    const controller = new AuthRealtimeController({ $transaction } as never);
    expect(() => controller.stream({ ...actor, accessScope: 'onboarding' }, {})).toThrow('Business session required');
    expect(() => controller.stream({ ...actor, accessScope: 'limited' }, {})).toThrow('Business session required');
    expect($transaction).not.toHaveBeenCalled();
  });

  it('emits only own notification invalidation and closes when the pinned session is revoked', async () => {
    vi.useFakeTimers();
    const current = {
      account_id: actor.userId, auth_user_id: actor.authUserId, context_id: actor.context,
      grant_id: actor.grantId, method: actor.loginMethod,
      credential_revision: actor.credentialRevision, grant_revision: actor.grantRevision,
    };
    let valid = true;
    const tx = {
      $queryRaw: vi.fn((strings: TemplateStringsArray) => Promise.resolve(
        strings[0].includes('FROM public.users') ? [{ id: actor.userId }] : valid ? [current] : [],
      )),
      $executeRaw: vi.fn().mockResolvedValue(1),
      notifications: { findFirst: vi.fn()
        .mockResolvedValueOnce({ id: 'first' })
        .mockResolvedValueOnce({ id: 'first' })
        .mockResolvedValueOnce({ id: 'second' }) },
    };
    const controller = new AuthRealtimeController({
      $transaction: (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
    } as never);
    const events: MessageEvent[] = [];
    const complete = vi.fn();
    const subscription = controller.stream(actor, {}).subscribe({ next: value => events.push(value), complete });
    try {
      await vi.advanceTimersByTimeAsync(10_000);
      expect(events).toEqual([{ type: 'ready', data: {} }, { type: 'notifications.changed', data: {} }]);
      expect(tx.notifications.findFirst).toHaveBeenCalledTimes(3);
      expect(tx.notifications.findFirst).toHaveBeenLastCalledWith({
        where: { recipient_id: actor.userId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        select: { id: true },
      });
      valid = false;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(complete).toHaveBeenCalledOnce();
      expect(tx.notifications.findFirst).toHaveBeenCalledTimes(3);
    } finally {
      subscription.unsubscribe();
      vi.useRealTimers();
    }
  });
});
