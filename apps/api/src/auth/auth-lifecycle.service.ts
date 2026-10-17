import { BadRequestException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../users/users.service.js';
import { AuthSessionService } from './auth-session.service.js';
import { SessionRevocationService } from './session-revocation.service.js';
import { SessionValidityService } from './session-validity.service.js';
import { SupabaseJwtVerifier, type VerifiedSupabaseToken } from './supabase-jwt.verifier.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

type PasswordUpdate = 'not_started' | 'rejected' | 'confirmed' | 'unknown';

@Injectable()
export class AuthLifecycleService {
  constructor(private readonly sessions: AuthSessionService, private readonly verifier: SupabaseJwtVerifier,
    private readonly validity: SessionValidityService, private readonly revocations: SessionRevocationService,
    private readonly users: UsersService, private readonly config: ConfigService) {}

  async forgotPassword(email: string): Promise<void> {
    const production = this.config.get<string>('NODE_ENV') === 'production';
    const origin = this.config.get<string>(production ? 'APP_ORIGIN' : 'FRONTEND_URL');
    const configuredDestination = this.config.get<string>('AUTH_RECOVERY_REDIRECT_URL');
    let destination: string;
    try {
      if (!origin) throw new Error();
      const frontend = new URL(origin);
      if (!['http:', 'https:'].includes(frontend.protocol) || frontend.username || frontend.password ||
        frontend.search || frontend.hash || frontend.pathname !== '/' ||
        (production && frontend.protocol !== 'https:')) throw new Error();
      // Local development may omit the callback setting; always pin it to the trusted frontend.
      // Production requires an explicit callback configured by the deployment.
      if (production && !configuredDestination) throw new Error();
      const url = new URL(configuredDestination || '/reset-password', frontend);
      if (url.origin !== frontend.origin || url.username || url.password || url.search || url.hash ||
        url.pathname !== '/reset-password' ||
        (production && url.protocol !== 'https:')) throw new Error();
      destination = url.toString();
    } catch { throw new ServiceUnavailableException({ code: 'AUTH_RECOVERY_CONFIG_INVALID', message: 'Password recovery callback is not configured' }); }
    await this.sessions.sendRecovery(email, destination);
  }

  async resetPassword(tokenHash: string | undefined, password: string, recoveryAccessToken?: string): Promise<void> {
    if (Boolean(tokenHash) === Boolean(recoveryAccessToken)) throw new BadRequestException('Provide exactly one recovery credential');
    // Reject ordinary login tokens before doing anything to their sessions.
    let identity = recoveryAccessToken ? await this.verifier.verifyAccessToken(recoveryAccessToken, true) : undefined;
    let tokens: { accessToken: string };
    try { tokens = tokenHash ? await this.sessions.verifyEmailToken(tokenHash, 'recovery') : { accessToken: recoveryAccessToken || '' }; }
    catch (error) {
      if (error instanceof HttpException && error.getStatus() < 500) throw error;
      throw new ServiceUnavailableException({ code: 'AUTH_RECOVERY_VERIFICATION_UNCONFIRMED', stage: 'recovery_verification',
        passwordUpdate: 'not_started', message: 'Recovery verification could not be confirmed' }, { cause: error });
    }
    let failure: { error: unknown } | undefined;
    let passwordUpdate: PasswordUpdate = 'not_started';
    try {
      identity ??= await this.verifier.verifyAccessToken(tokens.accessToken);
      await this.assertActiveIdentity(identity);
      passwordUpdate = 'unknown';
      let user;
      try { user = await this.sessions.updatePassword(tokens.accessToken, password); }
      catch (error) {
        if (error instanceof HttpException && [400, 401, 403, 429].includes(error.getStatus())) passwordUpdate = 'rejected';
        throw error;
      }
      if (user.id !== identity.authUserId.toLowerCase()) throw new UnauthorizedException('Invalid authentication identity');
      passwordUpdate = 'confirmed';
    } catch (error) { failure = { error }; }
    await this.finishTemporarySession(tokens.accessToken, identity, failure, passwordUpdate);
  }

  async verifyEmail(tokenHash: string): Promise<void> {
    const tokens = await this.sessions.verifyEmailToken(tokenHash, 'email');
    let identity: VerifiedSupabaseToken | undefined;
    let failure: { error: unknown } | undefined;
    try {
      identity = await this.verifier.verifyAccessToken(tokens.accessToken);
      await this.assertActiveIdentity(identity);
      const user = await this.sessions.getUser(tokens.accessToken);
      if (user.id !== identity.authUserId.toLowerCase() || !user.email || !user.emailConfirmedAt) {
        throw new UnauthorizedException('Email verification not confirmed');
      }
    } catch (error) { failure = { error }; }
    await this.finishTemporarySession(tokens.accessToken, identity, failure);
  }

  async changePassword(principal: AuthPrincipal, accessToken: string, currentPassword: string, password: string): Promise<void> {
    const user = await this.sessions.getUser(accessToken);
    if (user.id !== principal.authUserId.toLowerCase() || !user.email || !user.emailConfirmedAt) {
      throw new UnauthorizedException('Password authentication required');
    }
    // Reauthentication is independently verified even on older GoTrue versions that ignore current_password.
    const tokens = await this.sessions.signInWithPassword(user.email, currentPassword);
    let identity: VerifiedSupabaseToken | undefined;
    let failure: { error: unknown } | undefined;
    let passwordUpdate: PasswordUpdate = 'not_started';
    try {
      identity = await this.verifier.verifyAccessToken(tokens.accessToken);
      if (identity.authUserId !== principal.authUserId) throw new UnauthorizedException('Invalid authentication identity');
      await this.assertActiveIdentity(identity);
      await this.assertActiveIdentity(principal);
      passwordUpdate = 'unknown';
      let changed;
      try { changed = await this.sessions.updatePassword(tokens.accessToken, password, currentPassword); }
      catch (error) {
        if (error instanceof HttpException && [400, 401, 403, 429].includes(error.getStatus())) passwordUpdate = 'rejected';
        throw error;
      }
      if (changed.id !== user.id) throw new UnauthorizedException('Invalid authentication identity');
      passwordUpdate = 'confirmed';
    } catch (error) { failure = { error }; }
    await this.finishTemporarySession(tokens.accessToken, identity, failure, passwordUpdate);
  }

  private async assertActiveIdentity(identity: VerifiedSupabaseToken) {
    await this.validity.assertSession(identity);
    let user;
    try { user = await this.users.findByAuthUserId(identity.authUserId); }
    catch (error) { throw new ServiceUnavailableException({ code: 'AUTH_ACCOUNT_LOOKUP_UNAVAILABLE',
      stage: 'account_lookup', message: 'Account verification unavailable' }, { cause: error }); }
    // Auth accounts awaiting app provisioning may recover; blocked app accounts never become active.
    if (user && (user.status !== 'active' || !['learner', 'tutor', 'admin', 'super_admin'].includes(user.role))) {
      throw new ForbiddenException({ code: 'AUTH_ACCOUNT_UNAVAILABLE', message: 'Account is not active' });
    }
  }

  private async finishTemporarySession(access: string, identity: VerifiedSupabaseToken | undefined,
    failure?: { error: unknown }, passwordUpdate?: PasswordUpdate) {
    let local: 'confirmed' | 'not_enabled' | 'not_confirmed' = this.validity.registryEnforced ? 'not_confirmed' : 'not_enabled';
    let localError: unknown;
    if (identity && this.validity.registryEnforced) {
      try { await this.revocations.revokeSession(identity); local = 'confirmed'; } catch (error) { localError = error; }
    }
    let upstreamConfirmed = false;
    let upstreamError: unknown;
    try { upstreamConfirmed = (await this.sessions.revokeSessionWithOutcome(access)).status === 'confirmed'; }
    catch (error) { upstreamError = error; }
    const sessionCleanup = { local, upstream: upstreamConfirmed ? 'confirmed' : 'not_confirmed' };
    const original = failure?.error;
    const detail = original instanceof HttpException ? original.getResponse() : undefined;
    const operationErrorCode = detail && typeof detail === 'object' && 'code' in detail && typeof detail.code === 'string'
      ? detail.code : original instanceof HttpException ? `HTTP_${original.getStatus()}` : 'AUTH_OPERATION_FAILED';
    if (local === 'not_confirmed' || !upstreamConfirmed) {
      throw new ServiceUnavailableException({ code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED',
        stage: 'temporary_cleanup', passwordUpdate, sessionCleanup, ...(failure ? { operationErrorCode } : {}),
        message: 'Temporary session revocation was not confirmed' },
        { cause: new AggregateError([original, localError, upstreamError].filter(error => error !== undefined), 'Auth cleanup incomplete') });
    }
    if (failure) {
      if (original instanceof HttpException) throw new HttpException({ code: operationErrorCode,
        message: 'Authentication operation failed', passwordUpdate, sessionCleanup }, original.getStatus(), { cause: original });
      throw new ServiceUnavailableException({ code: 'AUTH_OPERATION_UNAVAILABLE', stage: 'temporary_operation',
        message: 'Authentication operation failed', passwordUpdate, sessionCleanup }, { cause: original });
    }
  }
}
