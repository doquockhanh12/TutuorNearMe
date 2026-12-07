import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger,
  NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { assertScopedSession, lockScopedSession } from '../auth/auth-scope.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { databaseErrorCode } from '../common/database-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import { sandboxEnvironment } from '../payments/sandbox-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';

type RewardData = Record<string, unknown>;
type CourseDecision = {
  operationId: string;
  state: 'hold' | 'cleared' | 'ineligible';
  reason: string;
  evidence: string;
};

@Injectable()
export class TutorRewardsService {
  private readonly logger = new Logger(TutorRewardsService.name);

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async fundBalance() {
    const unavailable = () => new ServiceUnavailableException({
      code: 'CHARITY_FUND_BALANCE_UNAVAILABLE', message: 'Charity fund balance is unavailable',
    });
    if (!sandboxEnvironment(this.config.get('NODE_ENV'), this.config.get('SUPABASE_URL'), this.config.get('DATABASE_URL'))) {
      throw unavailable();
    }

    try {
      const [row] = await this.prisma.$queryRaw<Array<{ balanceExact: string }>>`
        SELECT round(coalesce(sum(balance_exact), 0), 2)::text AS "balanceExact"
        FROM public.financial_account_balances
        WHERE account_type = 'tutor_reward_sandbox_donation' AND owner_user_id IS NULL AND currency = 'VND'`;
      return { currency: 'VND', balanceExact: row.balanceExact };
    } catch (error) {
      this.logger.warn(`Charity fund balance query failed (${databaseErrorCode(error) ?? 'database error'})`);
      throw unavailable();
    }
  }

  status(actor: AuthPrincipal) {
    return this.asActor(actor, 'tutor', null, tx => this.readStatus(tx, actor, actor.userId));
  }

  cycle(actor: AuthPrincipal, cycleId: string) {
    return this.asActor(actor, 'tutor', null, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: RewardData | null }>>`
        SELECT tnm_private.tutor_rewards_cycle_read(${actor.userId}::uuid,${actor.sessionId}::uuid,${cycleId}::uuid) AS data`;
      if (!row?.data) throw new NotFoundException('Tutor Rewards cycle not found');
      return row.data;
    });
  }

  adminStatus(actor: AuthPrincipal, tutorId: string) {
    return this.asActor(actor, 'admin', tutorId, tx => this.readStatus(tx, actor, tutorId));
  }

  reviewQueue(actor: AuthPrincipal, limit: number, offset: number) {
    return this.asActor(actor, 'admin', null, async tx => {
      const rows = await tx.$queryRaw<Array<{ data: RewardData }>>`
        SELECT data FROM tnm_private.tutor_rewards_finance_queue(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${limit}::integer,${offset}::integer)`;
      return rows.map(row => row.data);
    });
  }

  decideCourse(actor: AuthPrincipal, tutorId: string, courseId: string, input: CourseDecision) {
    return this.asActor(actor, 'admin', tutorId, async tx => {
      // The database decision itself persists its operation ID and compares all
      // fields on replay, including the administrator and evidence reference.
      const [row] = await tx.$queryRaw<Array<{ data: RewardData }>>`
        SELECT tnm_private.tutor_rewards_finance_decide_course(${actor.userId}::uuid,${actor.sessionId}::uuid,
          ${tutorId}::uuid,${courseId}::uuid,${input.operationId}::uuid,${input.state}::text,
          ${input.reason}::text,${input.evidence}::text) AS data`;
      return row.data;
    });
  }

  async runDue() {
    const candidates = await this.prisma.$queryRaw<Array<{ tutor_account_id: string }>>`
      SELECT tutor_account_id FROM tnm_private.tutor_rewards_review_queue_internal(20)`;
    let succeeded = 0;
    for (const candidate of candidates) {
      try {
        await this.prisma.$transaction(tx => tx.$queryRaw`
          SELECT tnm_private.tutor_rewards_tick(${candidate.tutor_account_id}::uuid)`, { timeout: 15000 });
        succeeded++;
      } catch (error) {
        this.logger.error(`Rewards sweep failed for account ${candidate.tutor_account_id} (${databaseErrorCode(error) ?? 'database error'})`);
        try {
          await this.prisma.$transaction(tx => tx.$queryRaw`
            SELECT tnm_private.tutor_rewards_defer_failed_sweep(${candidate.tutor_account_id}::uuid)`, { maxWait: 2000, timeout: 5000 });
        } catch (deferError) {
          this.logger.warn(`Could not defer failed Rewards sweep for account ${candidate.tutor_account_id} (${databaseErrorCode(deferError) ?? 'database error'})`);
        }
      }
    }
    return { checked: candidates.length, succeeded, failed: candidates.length - succeeded };
  }

  private async readStatus(tx: Prisma.TransactionClient, actor: AuthPrincipal, tutorId: string): Promise<RewardData> {
    const [row] = await tx.$queryRaw<Array<{ data: RewardData }>>`
      SELECT tnm_private.tutor_rewards_status(${actor.userId}::uuid,${actor.sessionId}::uuid,${tutorId}::uuid) AS data`;
    return row.data;
  }

  private async asActor<T>(actor: AuthPrincipal, role: 'tutor' | 'admin', tutorId: string | null,
    work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    if (actor.role !== role) throw new ForbiddenException('Tutor Rewards authorization required');
    try {
      return await this.prisma.$transaction(async tx => {
        if (tutorId && tutorId !== actor.userId) {
          await tx.$queryRaw`SELECT id FROM public.users WHERE id IN (${actor.userId}::uuid,${tutorId}::uuid) ORDER BY id FOR UPDATE`;
          await assertScopedSession(tx, actor.userId);
        } else {
          await lockScopedSession(tx, actor.userId);
        }
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        return work(tx);
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      switch (databaseErrorCode(error)) {
        case 'TF002': throw new ForbiddenException('Tutor Rewards authorization required');
        case 'TF003': throw new NotFoundException('Tutor Rewards record not found');
        case 'TF004': throw new ConflictException('Tutor Rewards operation conflicts with existing records');
        case '22023': throw new BadRequestException('Invalid Tutor Rewards operation');
        case '42501':
        case '42883': throw new ServiceUnavailableException('Tutor Rewards database capabilities are unavailable');
        default: throw error;
      }
    }
  }
}
