import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../prisma/prisma.service.js';
import { assertSessionNotRevoked } from './session-revocation.service.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

export interface SessionIdentity {
  authUserId: string;
  sessionId: string;
}

export interface AccountSessionIdentity extends SessionIdentity {
  accountId: string;
}

interface AuthSessionSnapshot {
  auth_user_id: string;
  not_after: Date | null;
}

@Injectable()
export class SessionValidityService {
  readonly registryEnforced: boolean;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const mode = config.get<string>('AUTH_SESSION_REGISTRY_MODE') ?? 'staged';
    if (!['staged', 'enforced'].includes(mode)) throw new Error('Invalid AUTH_SESSION_REGISTRY_MODE');
    this.registryEnforced = mode === 'enforced';
    if (config.get<string>('NODE_ENV') === 'production' && !this.registryEnforced) {
      throw new Error('Production requires enforced session registry');
    }
    if (this.registryEnforced && config.get<string>('AUTH_SESSION_ADMISSION_READY') !== 'true') {
      throw new Error('Registry enforcement requires verified trusted admission deployment');
    }
  }

  /** Business access always requires the exact V5 account binding, never a raw Auth UID. */
  async assertSession(identity: AccountSessionIdentity): Promise<void> {
    if (!identity.accountId) throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Account session required' });
    let sessions: Array<{ account_id: string; auth_user_id: string }>;
    try {
      sessions = await this.prisma.$queryRaw<typeof sessions>`
        SELECT account_id, auth_user_id
        FROM tnm_private.auth_v5_session_lookup(${identity.sessionId}::uuid)
      `;
    } catch (error) {
      throw new ServiceUnavailableException({ code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE',
        stage: 'account_session_lookup', message: 'Session validation unavailable' }, { cause: error });
    }
    if (!sessions[0] || sessions[0].account_id !== identity.accountId || sessions[0].auth_user_id !== identity.authUserId) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Session is no longer active' });
    }
  }

  /** Reconstruct only the canonical V5 binding for a verified, short-lived internal upload grant. */
  async resolveAccountPrincipal(identity: AccountSessionIdentity, grantExpiresAt: number): Promise<AuthPrincipal> {
    if (!Number.isSafeInteger(grantExpiresAt) || grantExpiresAt <= Date.now() / 1000
      || grantExpiresAt > Date.now() / 1000 + 600) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Upload authorization expired' });
    }
    let rows: Array<{
      account_id: string; auth_user_id: string; role: AuthPrincipal['role']; grant_id: string;
      method: AuthPrincipal['loginMethod']; context_id: string; credential_revision: string;
      grant_revision: string; expires_at: Date;
    }>;
    try {
      rows = await this.prisma.$queryRaw<typeof rows>`SELECT account_id,auth_user_id,role,grant_id,method,context_id,
        credential_revision,grant_revision,expires_at FROM tnm_private.auth_v5_session_lookup(${identity.sessionId}::uuid)`;
    } catch (error) {
      throw new ServiceUnavailableException({ code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE', stage: 'account_session_lookup',
        message: 'Session validation unavailable' }, { cause: error });
    }
    const row = rows[0];
    if (!row || row.account_id !== identity.accountId || row.auth_user_id !== identity.authUserId
      || !['learner','tutor'].includes(row.role) || !row.context_id || !row.grant_id || !row.method
      || !row.credential_revision || !row.grant_revision || !(row.expires_at instanceof Date)
      || !Number.isFinite(row.expires_at.getTime()) || row.expires_at.getTime() <= Date.now()) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Session is no longer active' });
    }
    return { userId: row.account_id, authUserId: row.auth_user_id, sessionId: identity.sessionId, role: row.role,
      context: row.context_id, grantId: row.grant_id, loginMethod: row.method,
      credentialRevision: row.credential_revision, grantRevision: row.grant_revision,
      expiresAt: Math.min(grantExpiresAt, Math.floor(row.expires_at.getTime() / 1000)) };
  }

  /** Upstream identity-proof sessions only. Never grants business access or enrolls a session. */
  async assertRegisteredSession(identity: SessionIdentity): Promise<void> {
    await this.assertActiveSession(identity);
    await assertSessionNotRevoked(this.prisma, identity);
  }

  /**
   * JWT signature and claims MUST already have been verified by the caller.
   * Reads the authoritative auth.sessions row through a restricted, read-only
   * SECURITY DEFINER accessor. Never caches revocation state.
   */
  async assertActiveSession(identity: SessionIdentity): Promise<void> {
    let sessions: AuthSessionSnapshot[];
    try {
      sessions = await this.prisma.$queryRaw<AuthSessionSnapshot[]>`
        SELECT auth_user_id, not_after
        FROM public.auth02_session_lookup(${identity.sessionId}::uuid)
      `;
    } catch (error) {
      throw new ServiceUnavailableException({ code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE',
        stage: 'session_lookup', message: 'Session validation unavailable' }, { cause: error });
    }

    const session = sessions[0];
    if (!session) throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Session is no longer active' });
    if (session.auth_user_id !== identity.authUserId) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Invalid session ownership' });
    }
    if (session.not_after !== null && session.not_after.getTime() <= Date.now()) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Session has expired' });
    }
  }
}
