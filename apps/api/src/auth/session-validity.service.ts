import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../prisma/prisma.service.js';
import { assertSessionNotRevoked } from './session-revocation.service.js';

export interface SessionIdentity {
  authUserId: string;
  sessionId: string;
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

  async assertSession(identity: SessionIdentity): Promise<void> {
    if (this.registryEnforced) return this.assertRegisteredSession(identity);
    return this.assertActiveSession(identity);
  }

  /** Never enroll an unknown session here, including after refresh. */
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
