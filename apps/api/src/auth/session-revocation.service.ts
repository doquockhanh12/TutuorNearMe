import {
  BadRequestException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import type { SessionIdentity } from './session-validity.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type QueryClient = Pick<PrismaService, '$queryRaw'>;

function validatedIdentity(identity: SessionIdentity): SessionIdentity {
  if (!UUID.test(identity.authUserId) || !UUID.test(identity.sessionId)) {
    throw new UnauthorizedException('Invalid session identity');
  }
  return {
    authUserId: identity.authUserId.toLowerCase(),
    sessionId: identity.sessionId.toLowerCase(),
  };
}

/** Registry-only check. The caller must also verify JWT and Supabase session validity. */
export async function assertSessionNotRevoked(
  prisma: QueryClient,
  input: SessionIdentity,
): Promise<void> {
  const identity = validatedIdentity(input);
  try {
    const rows = await prisma.$queryRaw<Array<{
      auth_user_id: string;
      admission_generation: bigint | null;
      revoked_at: Date | null;
      min_generation: bigint | null;
      generation: bigint | null;
    }>>`
      SELECT b.auth_user_id, b.admission_generation, b.revoked_at,
             u.min_generation,
             (SELECT generation FROM public.app_session_generation WHERE id = 1) AS generation
      FROM public.app_session_bindings b
      LEFT JOIN public.app_session_user_barriers u ON u.auth_user_id = b.auth_user_id
      WHERE b.session_id = ${identity.sessionId}::uuid
    `;
    const binding = rows[0];
    if (!binding || binding.auth_user_id !== identity.authUserId) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Session is not admitted' });
    }
    if (
      typeof binding.min_generation !== 'bigint' || binding.min_generation < 0n ||
      typeof binding.generation !== 'bigint' || binding.generation < binding.min_generation ||
      (binding.admission_generation !== null &&
        (typeof binding.admission_generation !== 'bigint' || binding.admission_generation < 0n)) ||
      binding.revoked_at === undefined
    ) {
      throw new ServiceUnavailableException({ code: 'AUTH_REGISTRY_UNAVAILABLE', stage: 'registry_read', message: 'Session registry unavailable' });
    }
    if (
      binding.revoked_at !== null || binding.admission_generation === null ||
      binding.admission_generation < binding.min_generation ||
      binding.admission_generation > binding.generation
    ) {
      throw new UnauthorizedException({ code: 'AUTH_SESSION_INVALID', message: 'Session has been revoked' });
    }
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw new ServiceUnavailableException({ code: 'AUTH_REGISTRY_UNAVAILABLE', stage: 'registry_read',
      message: 'Session revocation verification unavailable' }, { cause: error });
  }
}

@Injectable()
export class SessionRevocationService {
  constructor(private readonly prisma: PrismaService) {}

  // Admission belongs to the trusted Supabase hook, never an ordinary Bearer request.
  assertNotRevoked(identity: SessionIdentity): Promise<void> {
    return assertSessionNotRevoked(this.prisma, identity);
  }

  /** Owner must come from the verified JWT principal; the target session must belong to it. */
  async revokeSession(input: SessionIdentity) {
    const identity = validatedIdentity(input);
    return this.transact(async (tx) => {
      await this.assertOwnership(tx, identity);
      await this.lockOwner(tx, identity.authUserId);
      const rows = await tx.$queryRaw<Array<{ revoked_at: Date }>>`
        INSERT INTO public.app_session_bindings
          (session_id, auth_user_id, admission_generation, revoked_at)
        VALUES (${identity.sessionId}::uuid, ${identity.authUserId}::uuid, NULL, clock_timestamp())
        ON CONFLICT (session_id) DO UPDATE
          SET revoked_at = COALESCE(app_session_bindings.revoked_at, EXCLUDED.revoked_at)
          WHERE app_session_bindings.auth_user_id = EXCLUDED.auth_user_id
        RETURNING revoked_at
      `;
      if (!rows[0]?.revoked_at) throw new UnauthorizedException('Invalid session ownership');
      return { sessionId: identity.sessionId, revokedAt: rows[0].revoked_at };
    });
  }

  /** Stable operation IDs make retries safe even after newer sessions are admitted. */
  async revokeAllSessions(input: SessionIdentity, operationId: string) {
    const identity = validatedIdentity(input);
    if (!UUID.test(operationId)) throw new BadRequestException('Invalid revocation operation ID');
    const operation = operationId.toLowerCase();
    return this.transact(async (tx) => {
      await this.assertOwnership(tx, identity);
      const global = await tx.$queryRaw<Array<{ generation: bigint }>>`
        SELECT generation FROM public.app_session_generation WHERE id = 1 FOR UPDATE
      `;
      if (typeof global[0]?.generation !== 'bigint' || global[0].generation < 0n) {
        throw new ServiceUnavailableException('Session registry unavailable');
      }
      await this.lockOwner(tx, identity.authUserId);
      const receipts = await tx.$queryRaw<Array<{ resulting_generation: bigint }>>`
        SELECT resulting_generation FROM public.app_session_revoke_all_operations
        WHERE auth_user_id = ${identity.authUserId}::uuid AND operation_id = ${operation}::uuid
      `;
      if (receipts[0]) {
        if (typeof receipts[0].resulting_generation !== 'bigint' ||
          receipts[0].resulting_generation <= 0n ||
          receipts[0].resulting_generation > global[0].generation) {
          throw new ServiceUnavailableException('Session registry unavailable');
        }
        return { authUserId: identity.authUserId, operationId: operation, generation: receipts[0].resulting_generation };
      }
      const next = await tx.$queryRaw<Array<{ generation: bigint }>>`
        UPDATE public.app_session_generation
        SET generation = generation + 1, updated_at = clock_timestamp()
        WHERE id = 1 RETURNING generation
      `;
      if (next[0]?.generation !== global[0].generation + 1n) {
        throw new ServiceUnavailableException('Session registry unavailable');
      }
      const generation = next[0].generation;
      const barriers = await tx.$queryRaw<Array<{ auth_user_id: string }>>`
        UPDATE public.app_session_user_barriers
        SET min_generation = ${generation}::bigint, updated_at = clock_timestamp()
        WHERE auth_user_id = ${identity.authUserId}::uuid
        RETURNING auth_user_id
      `;
      if (barriers[0]?.auth_user_id !== identity.authUserId) {
        throw new ServiceUnavailableException('Session registry unavailable');
      }
      // Keep proof of ownership after upstream cleanup, including pre-registry sessions.
      const sources = await tx.$queryRaw<Array<{ revoked_at: Date }>>`
        INSERT INTO public.app_session_bindings
          (session_id, auth_user_id, admission_generation, revoked_at)
        VALUES (${identity.sessionId}::uuid, ${identity.authUserId}::uuid, NULL, clock_timestamp())
        ON CONFLICT (session_id) DO UPDATE
          SET revoked_at = COALESCE(app_session_bindings.revoked_at, EXCLUDED.revoked_at)
          WHERE app_session_bindings.auth_user_id = EXCLUDED.auth_user_id
        RETURNING revoked_at
      `;
      if (!sources[0]?.revoked_at) throw new UnauthorizedException('Invalid session ownership');
      const stored = await tx.$queryRaw<Array<{ operation_id: string }>>`
        INSERT INTO public.app_session_revoke_all_operations
          (auth_user_id, operation_id, resulting_generation)
        VALUES (${identity.authUserId}::uuid, ${operation}::uuid, ${generation}::bigint)
        RETURNING operation_id
      `;
      if (stored[0]?.operation_id !== operation) {
        throw new ServiceUnavailableException('Session revocation receipt unavailable');
      }
      return { authUserId: identity.authUserId, operationId: operation, generation };
    });
  }

  private async assertOwnership(tx: QueryClient, identity: SessionIdentity) {
    const owners = await tx.$queryRaw<Array<{ auth_user_id: string }>>`
      SELECT auth_user_id FROM public.auth02_session_lookup(${identity.sessionId}::uuid)
      UNION
      SELECT auth_user_id FROM public.app_session_bindings WHERE session_id = ${identity.sessionId}::uuid
    `;
    if (!owners.length || owners.some((owner) => owner.auth_user_id !== identity.authUserId)) {
      throw new UnauthorizedException('Invalid session ownership');
    }
  }

  private async lockOwner(tx: QueryClient, authUserId: string) {
    await tx.$queryRaw`
      INSERT INTO public.app_session_user_barriers (auth_user_id, min_generation)
      VALUES (${authUserId}::uuid, 0) ON CONFLICT (auth_user_id) DO NOTHING
      RETURNING auth_user_id
    `;
    const owners = await tx.$queryRaw<Array<{ min_generation: bigint }>>`
      SELECT min_generation FROM public.app_session_user_barriers
      WHERE auth_user_id = ${authUserId}::uuid FOR UPDATE
    `;
    if (typeof owners[0]?.min_generation !== 'bigint' || owners[0].min_generation < 0n) {
      throw new ServiceUnavailableException('Session registry unavailable');
    }
  }

  private async transact<T>(operation: (tx: QueryClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, {
        isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({ code: 'AUTH_LOCAL_REVOCATION_UNAVAILABLE', stage: 'local_revocation',
        message: 'Session revocation unavailable' }, { cause: error });
    }
  }
}
