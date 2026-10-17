import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthLifecycleService } from './auth-lifecycle.service.js';
import { AuthSessionService } from './auth-session.service.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';
import { SessionValidityService } from './session-validity.service.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { UsersService } from '../users/users.service.js';

const identity = { authUserId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222', expiresAt: Math.floor(Date.now() / 1000) + 300 };
const principal = { ...identity, userId: '33333333-3333-4333-8333-333333333333', role: 'learner' as const };
const confirmed = { id: identity.authUserId, email: 'owner@example.test', emailConfirmedAt: '2026-10-01T00:00:00Z' };

async function fixture(config: Record<string, string> = {}) {
  const sessions = { sendRecovery: vi.fn(), verifyEmailToken: vi.fn().mockResolvedValue({ accessToken: 'temporary' }),
    getUser: vi.fn().mockResolvedValue(confirmed), updatePassword: vi.fn().mockResolvedValue(confirmed),
    signInWithPassword: vi.fn().mockResolvedValue({ accessToken: 'reauth' }),
    revokeSessionWithOutcome: vi.fn().mockResolvedValue({ status: 'confirmed' }) };
  const verifier = { verifyAccessToken: vi.fn().mockResolvedValue(identity) };
  const validity = { registryEnforced: true, assertSession: vi.fn() };
  const revocations = { revokeSession: vi.fn() };
  const users = { findByAuthUserId: vi.fn().mockResolvedValue({ status: 'active', role: 'learner' }) };
  const module = await Test.createTestingModule({ providers: [AuthLifecycleService,
    { provide: AuthSessionService, useValue: sessions }, { provide: SupabaseJwtVerifier, useValue: verifier },
    { provide: SessionValidityService, useValue: validity }, { provide: SessionRevocationService, useValue: revocations },
    { provide: UsersService, useValue: users }, { provide: ConfigService, useValue: new ConfigService({
      FRONTEND_URL: 'http://localhost:5173', AUTH_RECOVERY_REDIRECT_URL: 'http://localhost:5173/reset-password', ...config }) },
  ] }).compile();
  return { service: module.get(AuthLifecycleService), sessions, verifier, validity, revocations, users };
}

describe('Auth lifecycle (upstream adapter isolated; not live evidence)', () => {
  it.each(['https://attacker.test/reset', 'http://localhost:5173/reset?token=leak',
    'http://user:password@localhost:5173/reset', 'javascript:alert(1)'])('rejects unsafe recovery callback %s', async url => {
    const f = await fixture({ AUTH_RECOVERY_REDIRECT_URL: url });
    await expect(f.service.forgotPassword('owner@example.test')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.sessions.sendRecovery).not.toHaveBeenCalled();
  });
  it('requests provider recovery only with a fixed same-origin destination', async () => {
    const f = await fixture();
    await f.service.forgotPassword('owner@example.test');
    expect(f.sessions.sendRecovery).toHaveBeenCalledWith('owner@example.test', 'http://localhost:5173/reset-password');
  });
  it('uses the trusted frontend callback in development when the optional setting is empty', async () => {
    const f = await fixture({ AUTH_RECOVERY_REDIRECT_URL: '' });
    await f.service.forgotPassword('owner@example.test');
    expect(f.sessions.sendRecovery).toHaveBeenCalledWith('owner@example.test', 'http://localhost:5173/reset-password');
  });
  it('rejects missing or ambiguous recovery credentials before any upstream mutation', async () => {
    const f = await fixture();
    await expect(f.service.resetPassword(undefined, 'new')).rejects.toBeInstanceOf(BadRequestException);
    await expect(f.service.resetPassword('hash', 'new', 'session')).rejects.toBeInstanceOf(BadRequestException);
    expect(f.sessions.verifyEmailToken).not.toHaveBeenCalled();
    expect(f.sessions.updatePassword).not.toHaveBeenCalled();
  });
  it('verifies only recovery capability before password update and always revokes its session', async () => {
    const f = await fixture();
    await f.service.resetPassword('hash', 'new-secret');
    expect(f.sessions.verifyEmailToken).toHaveBeenCalledWith('hash', 'recovery');
    expect(f.sessions.updatePassword).toHaveBeenCalledWith('temporary', 'new-secret');
    expect(f.revocations.revokeSession).toHaveBeenCalledWith(identity);
    expect(f.sessions.revokeSessionWithOutcome).toHaveBeenCalledWith('temporary');
  });
  it('supports a verified recovery session from the default email link and revokes it', async () => {
    const f = await fixture();
    await f.service.resetPassword(undefined, 'new-secret', 'recovery-session');
    expect(f.verifier.verifyAccessToken).toHaveBeenCalledWith('recovery-session', true);
    expect(f.sessions.verifyEmailToken).not.toHaveBeenCalled();
    expect(f.sessions.updatePassword).toHaveBeenCalledWith('recovery-session', 'new-secret');
    expect(f.sessions.revokeSessionWithOutcome).toHaveBeenCalledWith('recovery-session');
  });
  it('rejects a non-recovery session without changing or revoking it', async () => {
    const f = await fixture(); f.verifier.verifyAccessToken.mockRejectedValue(new UnauthorizedException());
    await expect(f.service.resetPassword(undefined, 'new-secret', 'login-session')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.sessions.updatePassword).not.toHaveBeenCalled();
    expect(f.sessions.revokeSessionWithOutcome).not.toHaveBeenCalled();
  });
  it('does not revive a deactivated account through recovery', async () => {
    const f = await fixture(); f.users.findByAuthUserId.mockResolvedValue({ status: 'deactivated', role: 'learner' });
    await expect(f.service.resetPassword('hash', 'new-secret')).rejects.toMatchObject({ status: 403,
      response: { code: 'AUTH_ACCOUNT_UNAVAILABLE', passwordUpdate: 'not_started' } });
    expect(f.sessions.updatePassword).not.toHaveBeenCalled();
    expect(f.sessions.revokeSessionWithOutcome).toHaveBeenCalledOnce();
  });
  it('requires provider-confirmed email and never grants an application role', async () => {
    const f = await fixture(); f.sessions.getUser.mockResolvedValue({ ...confirmed, emailConfirmedAt: null });
    await expect(f.service.verifyEmail('hash')).rejects.toMatchObject({ status: 401 });
    expect(f.sessions.verifyEmailToken).toHaveBeenCalledWith('hash', 'email');
    expect(f.revocations.revokeSession).toHaveBeenCalledOnce();
  });
  it('authenticates current password before changing only the same subject', async () => {
    const f = await fixture(); await f.service.changePassword(principal, 'current', 'old', 'new');
    expect(f.sessions.signInWithPassword).toHaveBeenCalledWith(confirmed.email, 'old');
    expect(f.sessions.updatePassword).toHaveBeenCalledWith('reauth', 'new', 'old');
    expect(f.sessions.revokeSessionWithOutcome).toHaveBeenCalledWith('reauth');
  });
  it('rejects reauthentication for another subject and cleans up without updating a password', async () => {
    const f = await fixture(); f.verifier.verifyAccessToken.mockResolvedValue({ ...identity, authUserId: 'foreign' });
    await expect(f.service.changePassword(principal, 'current', 'old', 'new')).rejects.toMatchObject({ status: 401,
      response: { passwordUpdate: 'not_started' } });
    expect(f.sessions.updatePassword).not.toHaveBeenCalled();
    expect(f.sessions.revokeSessionWithOutcome).toHaveBeenCalledOnce();
  });
  it('denies success when temporary session cleanup cannot be confirmed', async () => {
    const f = await fixture(); f.sessions.revokeSessionWithOutcome.mockResolvedValue({ status: 'not_confirmed' });
    await expect(f.service.resetPassword('hash', 'new')).rejects.toMatchObject({
      response: { code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED', passwordUpdate: 'confirmed',
        sessionCleanup: { local: 'confirmed', upstream: 'not_confirmed' } } });
  });
  it('retains the primary database failure when local cleanup also fails and provider logout succeeds', async () => {
    const f = await fixture();
    const primary = new ServiceUnavailableException({ code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE', message: 'private-canary' });
    f.validity.assertSession.mockRejectedValue(primary);
    f.revocations.revokeSession.mockRejectedValue(new Error('private-database-canary'));
    const error = await f.service.resetPassword('hash', 'new').catch(error => error);
    expect(error.getResponse()).toMatchObject({ code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED',
      passwordUpdate: 'not_started', operationErrorCode: 'AUTH_SESSION_VALIDATION_UNAVAILABLE',
      sessionCleanup: { local: 'not_confirmed', upstream: 'confirmed' } });
    expect(error.cause.errors).toContain(primary);
    expect(f.sessions.updatePassword).not.toHaveBeenCalled();
    expect(f.sessions.revokeSessionWithOutcome).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.getResponse())).not.toContain('canary');
  });
  it.each([['timeout', 'unknown'], ['password rejected', 'rejected']])('reports password update outcome for %s', async (kind, expected) => {
    const f = await fixture();
    f.sessions.updatePassword.mockRejectedValue(kind === 'timeout'
      ? new ServiceUnavailableException({ code: 'AUTH_UPSTREAM_TIMEOUT', message: 'timeout' })
      : new BadRequestException({ code: 'INVALID_NEW_PASSWORD', message: 'weak' }));
    await expect(f.service.resetPassword('hash', 'new')).rejects.toMatchObject({ response: {
      passwordUpdate: expected, sessionCleanup: { local: 'confirmed', upstream: 'confirmed' } } });
  });
  it('never retries a verification whose outcome is unknown', async () => {
    const f = await fixture(); f.sessions.verifyEmailToken.mockRejectedValue(new ServiceUnavailableException());
    await expect(f.service.resetPassword('hash', 'new')).rejects.toMatchObject({ response: {
      code: 'AUTH_RECOVERY_VERIFICATION_UNCONFIRMED', passwordUpdate: 'not_started' } });
    expect(f.sessions.verifyEmailToken).toHaveBeenCalledTimes(1);
    expect(f.sessions.updatePassword).not.toHaveBeenCalled();
  });
});
