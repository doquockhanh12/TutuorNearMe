import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException,
  HttpException, Injectable, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { assertSessionNotRevoked } from '../session-revocation.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

import { PrismaService } from '../../prisma/prisma.service.js';
import type { RegisterDto } from './register.dto.js';
import type { ProvisioningPrincipal, ProvisioningResult, ProvisioningRole } from './provisioning.types.js';

interface ApplicationUser {
  id: string;
  role: string;
  status: string;
  identity_verification_status: string;
}

interface ConfirmedContacts {
  email?: string;
  email_verified_at?: string;
  phone_e164?: string;
  phone_verified_at?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFIRMED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

@Injectable()
export class ProvisioningService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async register(role: ProvisioningRole, input: RegisterDto, principal: ProvisioningPrincipal): Promise<ProvisioningResult> {
    // Keep the service boundary safe even when called outside the controller's ValidationPipe.
    if (!input || Object.keys(input).some((key) => key !== 'displayName') ||
      typeof input.displayName !== 'string' || input.displayName.trim().length < 2 ||
      input.displayName.trim().length > 150 || !['learner', 'tutor'].includes(role)) {
      throw new BadRequestException('Invalid registration input');
    }
    if (!principal || !UUID.test(principal.authUserId) || !UUID.test(principal.sessionId) ||
      !principal.accessToken || !Number.isSafeInteger(principal.expiresAt) ||
      principal.expiresAt <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Authentication required');
    }
    const contacts = await this.getConfirmedContacts(principal);
    try {
      return await this.prisma.$transaction(async (tx) => {
        // AUTH-02 uses this owner lock too, so revocation cannot interleave with provisioning.
        const barriers = await tx.$queryRaw<Array<{ min_generation: bigint }>>`
          SELECT min_generation FROM public.app_session_user_barriers
          WHERE auth_user_id = ${principal.authUserId}::uuid FOR UPDATE
        `;
        if (!barriers[0]) throw new UnauthorizedException('Session is not admitted');
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtextextended(${'provisioning:' + principal.authUserId.toLowerCase()}, 0))
        `;
        await this.assertSession(tx, principal);
        const rows = await tx.$queryRaw<ApplicationUser[]>`
          SELECT id, role, status, identity_verification_status
          FROM public.users WHERE auth_user_id = ${principal.authUserId}::uuid FOR UPDATE
        `;
        let user = rows[0];
        if (user) {
          if (user.status !== 'active') throw new ForbiddenException('Account is not active');
          if (user.role !== role) {
            throw new ConflictException({
              statusCode: 409, code: 'REGISTRATION_ROLE_CONFLICT', message: 'Account already has a different role',
            });
          }
        } else {
          const created = await tx.$queryRaw<ApplicationUser[]>`
            INSERT INTO public.users (auth_user_id, role, full_name, display_name,
              email, email_verified_at, phone_e164, phone_verified_at)
            VALUES (${principal.authUserId}::uuid, ${role}, ${input.displayName.trim()}, ${input.displayName.trim()},
              ${contacts.email ?? null}, ${contacts.email_verified_at ?? null}::timestamptz,
              ${contacts.phone_e164 ?? null}, ${contacts.phone_verified_at ?? null}::timestamptz)
            RETURNING id, role, status, identity_verification_status
          `;
          user = created[0];
          if (!user) throw new ServiceUnavailableException('Registration unavailable');
        }
        // Retries repair missing profiles without overwriting newer account or contact data.
        const learner = await tx.learner_profiles.findUnique({ where: { user_id: user.id }, select: { user_id: true } });
        const tutor = await tx.tutor_profiles.findUnique({ where: { user_id: user.id }, select: { id: true } });
        if ((role === 'learner' && tutor) || (role === 'tutor' && learner)) {
          throw new ConflictException({ code: 'REGISTRATION_PROFILE_CONFLICT' });
        }
        if (role === 'learner') {
          if (!learner) await tx.$executeRaw`INSERT INTO public.learner_profiles (user_id) VALUES (${user.id}::uuid)`;
        } else {
          if (!tutor) await tx.$executeRaw`INSERT INTO public.tutor_profiles (user_id) VALUES (${user.id}::uuid)`;
        }
        await this.assertSession(tx, principal);
        return {
          user: { id: user.id, role },
          identityVerificationRequired: user.identity_verification_status !== 'verified',
        };
      }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const failure = error as { code?: string; meta?: { code?: string } };
      const code = failure.meta?.code ?? failure.code;
      if (['23505', '23514', 'P2002', 'P2034', '40001', '40P01'].includes(code ?? '')) {
        throw new ConflictException({ code: 'REGISTRATION_ACCOUNT_CONFLICT', message: 'Account changed; retry registration' });
      }
      throw new ServiceUnavailableException('Registration unavailable');
    }
  }

  private async assertSession(tx: Prisma.TransactionClient, principal: ProvisioningPrincipal) {
    if (principal.expiresAt <= Date.now() / 1000) throw new UnauthorizedException('Session has expired');
    const rows = await tx.$queryRaw<Array<{ auth_user_id: string; not_after: Date | null }>>`
      SELECT auth_user_id, not_after FROM public.auth02_session_lookup(${principal.sessionId}::uuid)
    `;
    const session = rows[0];
    if (!session || session.auth_user_id.toLowerCase() !== principal.authUserId.toLowerCase() ||
      (session.not_after !== null && session.not_after.getTime() <= Date.now())) {
      throw new UnauthorizedException('Session is no longer active');
    }
    await assertSessionNotRevoked(tx, principal);
  }

  private async getConfirmedContacts(principal: ProvisioningPrincipal): Promise<ConfirmedContacts> {
    let response: Response;
    let payload: unknown;
    try {
      const url = new URL(this.config.getOrThrow<string>('SUPABASE_URL'));
      if (url.protocol !== 'https:' || url.href !== `${url.origin}/`) {
        throw new Error('Invalid SUPABASE_URL');
      }
      const apiKey = this.config.getOrThrow<string>('SUPABASE_PUBLISHABLE_KEY');
      response = await fetch(`${url.origin}/auth/v1/user`, {
        method: 'GET',
        headers: { apikey: apiKey, Authorization: `Bearer ${principal.accessToken}` },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException('Authentication service unavailable');
    }
    if ([400, 401, 403, 422].includes(response.status)) throw new UnauthorizedException('Authentication failed');
    if (response.status === 429) throw new HttpException('Too many authentication requests', 429);
    if (!response.ok) throw new ServiceUnavailableException('Authentication service unavailable');
    try {
      payload = await response.json();
    } catch {
      throw new BadGatewayException('Invalid authentication response');
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadGatewayException('Invalid authentication response');
    }
    const user = payload as Record<string, unknown>;
    if (typeof user.id !== 'string' || user.id.toLowerCase() !== principal.authUserId.toLowerCase()) {
      throw new UnauthorizedException('Invalid authentication identity');
    }
    if (user.is_anonymous === true) throw new ForbiddenException('Anonymous registration is not allowed');
    if (user.is_anonymous !== false || user.aud !== 'authenticated') {
      throw new BadGatewayException('Invalid authentication response');
    }
    const contacts: ConfirmedContacts = {};
    const emailConfirmed = this.confirmedTimestamp(user.email_confirmed_at);
    const phoneConfirmed = this.confirmedTimestamp(user.phone_confirmed_at);
    if (user.email !== undefined && user.email !== null &&
      (typeof user.email !== 'string' || (user.email !== '' && (!isEmail(user.email) || user.email.length > 254)))) {
      throw new BadGatewayException('Invalid authentication response');
    }
    if (user.phone !== undefined && user.phone !== null &&
      (typeof user.phone !== 'string' || (user.phone !== '' && !/^\+?[1-9]\d{7,14}$/.test(user.phone)))) {
      throw new BadGatewayException('Invalid authentication response');
    }
    if (emailConfirmed) {
      if (typeof user.email !== 'string' || !user.email) throw new BadGatewayException('Invalid authentication response');
      contacts.email = user.email;
      contacts.email_verified_at = emailConfirmed;
    }
    if (phoneConfirmed) {
      if (typeof user.phone !== 'string' || !user.phone) throw new BadGatewayException('Invalid authentication response');
      contacts.phone_e164 = user.phone.startsWith('+') ? user.phone : '+' + user.phone;
      contacts.phone_verified_at = phoneConfirmed;
    }
    return contacts;
  }

  private confirmedTimestamp(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string' || !CONFIRMED_AT.test(value) || !Number.isFinite(Date.parse(value))) {
      throw new BadGatewayException('Invalid authentication response');
    }
    return value;
  }
}
