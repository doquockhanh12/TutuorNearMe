import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { assertScopedSession } from '../auth/auth-scope.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { databaseErrorCode } from '../common/database-error.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type NoticeMutation = 'report' | 'respond' | 'withdraw';

const conflicts: Record<string, { code: string; message: string }> = {
  DA005: { code: 'ABSENCE_REPORT_WINDOW_CLOSED', message: 'The reporting window has ended. Submit evidence through the existing appeal workflow if eligible.' },
  DA006: { code: 'ABSENCE_RESPONSE_WINDOW_CLOSED', message: 'The response window has ended' },
  DA007: { code: 'ABSENCE_WITHDRAWAL_WINDOW_CLOSED', message: 'The withdrawal window has ended' },
  DA008: { code: 'ABSENCE_NOTICE_CONFLICT', message: 'The absence notice state or revision changed' },
  DA009: { code: 'LESSON_CANCELLED', message: 'A cancelled lesson does not accept absence operations' },
  DA010: { code: 'LESSON_NOT_PENDING_CANCELLATION', message: 'An absence notice can only be withdrawn while the lesson is pending cancellation' },
  TA003: { code: 'ABSENCE_WITHDRAWAL_LIMIT_REACHED', message: 'The account has reached its absence withdrawal limit for the current window' },
  '40001': { code: 'ABSENCE_NOTICE_CONFLICT', message: 'The absence notice state or revision changed' },
  '40P01': { code: 'ABSENCE_NOTICE_CONFLICT', message: 'The absence notice state or revision changed' },
};

@Injectable()
export class AbsenceNoticesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AbsenceNoticesService.name);
  private expiryTimer?: () => void;
  private expiryRun?: Promise<void>;
  private stopping = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.expiryTimer = scheduleBackgroundWorker(() => {
      if (!this.expiryRun) {
        this.expiryRun = this.expireDueNotices().finally(() => { this.expiryRun = undefined; });
      }
    }, 1_000, 500);
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.expiryTimer?.();
    await this.expiryRun;
  }

  private async expireDueNotices() {
    try {
      for (let processed = 0; processed < 20 && !this.stopping; processed++) {
        // Use one transaction per lesson so locks from one account pair never affect the next.
        const [next] = await this.prisma.$queryRaw<Array<{ processed: boolean }>>`
          SELECT tnm_private.expire_next_lesson_absence() AS processed`;
        if (!next?.processed) return;
      }
    } catch (error) {
      this.logger.error(`Absence cancellation worker failed (${databaseErrorCode(error) ?? 'unknown'})`);
    }
  }

  private async run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.prisma.$transaction(work, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'DA001' || code === '22023') throw new BadRequestException('Invalid absence notice input');
      if (code === 'DA002' || code === '42501') throw new ForbiddenException('Absence notice access denied');
      if (code === 'DA004') throw new NotFoundException('Lesson or absence notice not found');
      if (code && conflicts[code]) throw new ConflictException(conflicts[code]);
      if (code === '42883') throw new ServiceUnavailableException({ code: 'ABSENCE_NOTICES_UNAVAILABLE', message: 'Absence notices are unavailable' });
      throw error;
    }
  }

  private async call(tx: Prisma.TransactionClient, actor: AuthPrincipal, lessonId: string,
    action: NoticeMutation | 'read', noticeId: string | null, input: object) {
    const body = noticeId ? { ...input, noticeId } : input;
    const [row] = await tx.$queryRaw<Array<{ data: unknown }>>`
      SELECT tnm_private.lesson_absence_notice_command(
        ${actor.userId}::uuid,${lessonId}::uuid,${action}::text,${actor.sessionId}::uuid,${JSON.stringify(body)}::jsonb) AS data`;
    if (!row?.data) throw new ServiceUnavailableException('Absence notice result is unavailable');
    return row.data;
  }

  list(actor: AuthPrincipal, lessonId: string) {
    return this.run(async tx => {
      await assertScopedSession(tx, actor.userId);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      return this.call(tx, actor, lessonId, 'read', null, {});
    });
  }

  mutate<T extends { operationId: string }>(actor: AuthPrincipal, lessonId: string, action: NoticeMutation, noticeId: string | null, input: T) {
    return this.run(async tx => {
      await tx.$queryRaw`SELECT u.id FROM public.users u WHERE u.id=${actor.userId}::uuid OR u.id IN (
        SELECT l.learner_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
        WHERE l.id=${lessonId}::uuid AND ${actor.userId}::uuid IN (l.learner_id,t.user_id)
        UNION
        SELECT t.user_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
        WHERE l.id=${lessonId}::uuid AND ${actor.userId}::uuid IN (l.learner_id,t.user_id)
      ) ORDER BY u.id FOR UPDATE OF u`;
      await lockActiveActor(tx, actor);
      const receipt = { userId: actor.userId, kind: 'lesson.workflow',
        input: { ...input, lessonId, noticeId, action: 'absence.notice.' + action } };
      return withMutationReceipt(tx, receipt, async () => {
        await this.call(tx, actor, lessonId, 'read', null, {});
      }, () => this.call(tx, actor, lessonId, action, noticeId, input));
    });
  }
}
