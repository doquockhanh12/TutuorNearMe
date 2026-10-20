
import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { databaseErrorCode } from '../common/database-error.js';

interface LockedClass {
  id: string;
  learner_id: string;
  status: string;
  selected_application_id: string | null;
}

@Injectable()
export class LearnerClassCancellationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Soft-cancel an unassigned listing. Never delete class/application history.
   * A bare listing has no tuition reservation: funding starts with its pending
   * tutoring request. Linked requests/escrows must use their dedicated terminal
   * flow so the database can release only an unaccepted request's reservation.
   * Class-row lock serializes against apply/accept, which also lock class_posts.
   */
  async cancelOwnClass(userId: string, classId: string) {
    try {
      return await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await lockVerifiedUser(tx, userId, 'learner');
        const rows = await tx.$queryRaw<LockedClass[]>`
          SELECT id, learner_id, status, selected_application_id
          FROM public.class_posts
          WHERE id = ${classId}::uuid
          FOR UPDATE
        `;
        const listing = rows[0];

        // Do not reveal the existence or state of another learner's class.
        if (!listing || listing.learner_id !== userId) {
          throw new NotFoundException('Class not found');
        }
        if (listing.status === 'cancelled') {
          return { id: listing.id, status: 'cancelled' as const };
        }
        if (listing.status !== 'open' || listing.selected_application_id !== null) {
          throw new ConflictException('Only an unmatched open class can be cancelled');
        }

        // Defensive checks for linked history, even if a legacy flow left
        // selected_application_id unset or changed the listing status late.
        const [selected, request, invitation, escrow] = await Promise.all([
          tx.class_applications.findFirst({
            where: { class_post_id: classId, status: 'selected' },
            select: { id: true },
          }),
          tx.tutoring_requests.findFirst({
            where: { class_post_id: classId },
            select: { id: true },
          }),
          tx.commercial_offers.findFirst({
            where: { class_post_id: classId, status: { in: ['pending', 'accepted'] } },
            select: { id: true },
          }),
          tx.escrows.findFirst({
            where: { class_post_id: classId },
            select: { id: true },
          }),
        ]);

        if (selected || request || invitation || escrow) {
          throw new ConflictException('Class has a selected tutor or a linked commitment; use its dedicated cancellation flow');
        }

        // Submitted applications no longer remain actionable on a cancelled listing.
        await tx.class_applications.updateMany({
          where: { class_post_id: classId, status: 'submitted' },
          data: { status: 'expired' },
        });

        return tx.class_posts.update({
          where: { id: classId },
          data: { status: 'cancelled' },
          select: { id: true, status: true },
        });
      }, { maxWait: 5000, timeout: 10000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (typeof code === 'string' && ['23505', '23P01', '40001', '40P01', 'P2002', 'P2034'].includes(code)) {
        throw new ConflictException('Class state changed; reload and try again');
      }
      throw new ServiceUnavailableException('Class cancellation unavailable');
    }
  }
}
