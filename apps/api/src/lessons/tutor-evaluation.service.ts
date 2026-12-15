import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { assertScopedSession } from '../auth/auth-scope.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { databaseErrorCode } from '../common/database-error.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { dateRange, pagination, pageResult, type PageQueryDto } from '../common/read-api.js';
import { PaymentsService } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class TutorEvaluationService {
  constructor(private readonly prisma: PrismaService, private readonly payments: PaymentsService) {}

  async noShowSummary(actor: AuthPrincipal, lessonId: string) {
    this.payments.assertEnabled();
    return this.payments.run(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      const [row] = await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.lesson_no_show_summary(${actor.userId}::uuid,${lessonId}::uuid) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('No-show case unavailable');
      return row.data;
    }, { maxWait: 5000, timeout: 10000 }));
  }

  async attendanceCase(actor: AuthPrincipal, lessonId: string) {
    if (actor.role !== 'admin') throw new ForbiddenException('Administrator required');
    this.payments.assertEnabled();
    return this.payments.run(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      const [row] = await tx.$queryRaw<Array<{ data: { events: Array<{ id: string; evidenceId: string }>; noShowEvidence?: Array<{ id: string; status: string }> } }>>`SELECT tnm_private.lesson_attendance_case(${actor.userId}::uuid,${lessonId}::uuid) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Attendance case unavailable');
      return row.data;
    }));
  }

  async attendanceReviewQueue(actor: AuthPrincipal, query: PageQueryDto) {
    if (actor.role !== 'admin') throw new ForbiddenException('Administrator required');
    const range = dateRange(query);
    const { skip, take } = pagination(query);
    try {
      const rows = await this.prisma.$transaction(async tx => {
        await assertScopedSession(tx, actor.userId);
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        return tx.$queryRaw<Array<{ lessonId: string; eventId: string; eventType: 'check_in' | 'check_out'; recordedAt: Date; title: string }>>`
          SELECT lesson_id AS "lessonId", event_id AS "eventId", event_type AS "eventType", recorded_at AS "recordedAt", title
          FROM tnm_private.admin_attendance_review_queue(${actor.userId}::uuid,${range?.gte ?? null}::timestamptz,
            ${range?.lte ?? null}::timestamptz,${query.order === 'asc'},${take}::integer,${skip}::integer)`;
      });
      return pageResult(rows, query);
    } catch (error) {
      if (databaseErrorCode(error) === 'TF002') throw new ForbiddenException('Administrator required');
      throw error;
    }
  }

  async command(actor: AuthPrincipal, lessonId: string, action: 'attendance-decision' | 'attendance-appeal' | 'no-show-decision' | 'no-show-appeal', eventId: string, input: { operationId: string }) {
    if (action.endsWith('-decision') && actor.role !== 'admin') throw new ForbiddenException('Administrator required');
    this.payments.assertEnabled();
    return this.payments.run(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      const authorize = async () => {
        await tx.$queryRaw`SELECT tnm_private.lesson_adjudication_access(${actor.userId}::uuid,${lessonId}::uuid,${action})::text`;
      };
      const receiptInput = { ...input, lessonId, eventId };
      return withMutationReceipt(tx, { userId: actor.userId, kind: `lesson.${action}`, input: receiptInput }, authorize, async () => {
        await authorize();
        const [row] = action.startsWith('no-show-')
          ? await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.lesson_no_show_adjudicate(${actor.userId}::uuid,${lessonId}::uuid,${action},${JSON.stringify(input)}::jsonb) AS data`
          : await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.lesson_attendance_adjudicate(${actor.userId}::uuid,${lessonId}::uuid,${eventId}::uuid,${action},${JSON.stringify(input)}::jsonb) AS data`;
        if (!row?.data) throw new ServiceUnavailableException('Attendance decision unavailable');
        return row.data;
      });
    }, { maxWait: 5000, timeout: 15000 }));
  }

  async evaluation(actor: AuthPrincipal, requestId: string, input?: { operationId: string }): Promise<Record<string, unknown>> {
    if (input && actor.role !== 'admin') throw new ForbiddenException('Administrator required');
    this.payments.assertEnabled();
    return this.payments.run(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      const read = async (persist: boolean) => {
        const [row] = await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.tutor_class_evaluate(${actor.userId}::uuid,${requestId}::uuid,${persist}) AS data`;
        if (!row?.data) throw new ServiceUnavailableException('Class evaluation unavailable');
        const [rank] = await tx.$queryRaw<Array<{ data: object }>>`SELECT tnm_private.tutor_rank_projection(${actor.userId}::uuid,${requestId}::uuid,${persist}) AS data`;
        if (!rank?.data) throw new ServiceUnavailableException('Tutor rank projection unavailable');
        return { ...row.data, rankProjection: rank.data };
      };
      const receiptInput = input ? { ...input, requestId } : null;
      return receiptInput ? withMutationReceipt(tx, { userId: actor.userId, kind: 'tutor.class.evaluate', input: receiptInput }, async () => { await read(false); }, () => read(true)) : read(false);
    }, { maxWait: 5000, timeout: 15000 }));
  }
}
