import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';

interface Session {
  id: string;
  provider: string;
  status: 'in_progress' | 'submitted' | 'expired' | 'cancelled';
  current_step: 'front' | 'back' | 'nfc' | 'face' | 'finish';
  expires_at: Date;
}

@Injectable()
export class IdentityService {
  constructor(private readonly prisma: PrismaService) {}

  async startVerification(userId: string, operationId: string) {
    if (!isUUID(operationId, '4')) throw new BadRequestException('operationId must be a UUID v4');
    const result = await this.prisma.$transaction(async (tx) => {
      // Account lock serializes starts and future evidence ingestion for one owner.
      const owners = await tx.$queryRaw<{ id: string; role: string; status: string }[]>`
        SELECT id, role, status FROM public.users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (!owners.length) throw new NotFoundException('Account not found');
      if (owners[0].status !== 'active' || !['learner', 'tutor'].includes(owners[0].role)) {
        throw new ForbiddenException('Account is not eligible for identity verification');
      }
      const account = await tx.public_users.findUnique({
        where: { id: userId },
        select: { identity_verification_status: true, identity_verified_at: true },
      });
      if (!account) throw new NotFoundException('Account not found');
      if (account.identity_verification_status === 'verified') return {
        status: 'verified', verificationId: null, currentStep: null,
        verifiedAt: account.identity_verified_at, resumed: false,
      };

      await tx.$executeRaw`
        UPDATE public.identity_verification_sessions
        SET status = 'expired', updated_at = clock_timestamp()
        WHERE user_id = ${userId}::uuid AND status = 'in_progress'
          AND expires_at <= clock_timestamp()
      `;
      const replay = await tx.$queryRaw<Session[]>`
        SELECT s.id, s.provider, s.status, s.current_step, s.expires_at
        FROM public.identity_verification_start_operations o
        JOIN public.identity_verification_sessions s ON s.id = o.session_id AND s.user_id = o.user_id
        WHERE o.user_id = ${userId}::uuid AND o.operation_id = ${operationId}::uuid
      `;
      if (replay.length) {
        if (replay[0].status !== 'in_progress') return { error: 'KYC_OPERATION_CLOSED' };
        return this.response(replay[0], true);
      }
      // The account is already locked; FOR UPDATE here would hide active rows under expire-only RLS.
      const active = await tx.$queryRaw<Session[]>`
        SELECT id, provider, status, current_step, expires_at
        FROM public.identity_verification_sessions
        WHERE user_id = ${userId}::uuid AND status IN ('in_progress', 'submitted')
      `;
      if (active[0]?.status === 'submitted') return { error: 'KYC_REVIEW_PENDING' };
      let session = active[0];
      if (!session) {
        const rows = await tx.$queryRaw<Session[]>`
          INSERT INTO public.identity_verification_sessions
            (id, user_id, provider, status, current_step, expires_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, 'regula', 'in_progress', 'front',
            clock_timestamp() + interval '24 hours')
          RETURNING id, provider, status, current_step, expires_at
        `;
        session = rows[0];
      }
      // Persist aliases: replaying a resumed start must never create a later session.
      await tx.$executeRaw`
        INSERT INTO public.identity_verification_start_operations (user_id, operation_id, session_id)
        VALUES (${userId}::uuid, ${operationId}::uuid, ${session.id}::uuid)
      `;
      return this.response(session, active.length > 0);
    });
    // Commit expiry bookkeeping even when the caller replays a closed operation.
    if ('error' in result) throw new ConflictException({ code: result.error });
    return result;
  }

  async getVerificationStatus(userId: string) {
    const account = await this.prisma.public_users.findUnique({
      where: { id: userId },
      select: { identity_verification_status: true, identity_verified_at: true },
    });
    if (!account) throw new NotFoundException('Account not found');
    const sessions = await this.prisma.$queryRaw<Session[]>`
      SELECT id, provider, CASE WHEN status = 'in_progress' AND expires_at <= clock_timestamp()
        THEN 'expired' ELSE status END AS status, current_step, expires_at
      FROM public.identity_verification_sessions
      WHERE user_id = ${userId}::uuid ORDER BY created_at DESC, id DESC LIMIT 1
    `;
    return { status: account.identity_verification_status, verifiedAt: account.identity_verified_at,
      session: sessions[0] ? this.response(sessions[0]) : null };
  }

  private response(session: Session, resumed?: boolean) {
    return { verificationId: session.id, provider: session.provider, status: session.status,
      currentStep: session.current_step, expiresAt: session.expires_at,
      ...(resumed === undefined ? {} : { resumed }) };
  }
}
