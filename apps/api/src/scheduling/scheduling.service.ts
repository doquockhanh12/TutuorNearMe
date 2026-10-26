import { Injectable, Logger, NotFoundException, type OnModuleDestroy } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { databaseErrorCode } from '../common/database-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingError, solveSchedulingBatch, type SchedulingBatchInput } from './scheduling.js';

export interface SchedulingReceipt {
  requestId: string;
  batchId: string;
  openedAt: string;
  closesAt: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  winnerIds?: string[] | null;
  errorCode?: string | null;
}
export interface SchedulingBatch {
  id: string;
  tutorId: string;
  leaseToken: string;
  attempt: number;
  members: Array<{ requestId: string; actorId: string; operationId: string }>;
}
export type SchedulingSolution = ReturnType<typeof solveSchedulingBatch>;
export interface SchedulingProcessor {
  /** Load authoritative money/schedules and trusted routes outside any transaction. */
  prepare(batch: SchedulingBatch): Promise<{ input: SchedulingBatchInput; snapshotToken: string; excludedRequestIds?: string[] }>;
  /** Lock and revalidate snapshotToken, bind each member's actor, then atomically confirm winners. */
  commit(tx: Prisma.TransactionClient, batch: SchedulingBatch, solution: SchedulingSolution, snapshotToken: string): Promise<void>;
}

@Injectable()
export class SchedulingService implements OnModuleDestroy {
  private readonly logger = new Logger(SchedulingService.name);
  private timer?: ReturnType<typeof setInterval>;
  private draining = false;
  private stopped = false;

  constructor(private readonly prisma: PrismaService) {}

  async enqueueInTransaction(tx: Prisma.TransactionClient, actorId: string, requestId: string, operationId: string): Promise<SchedulingReceipt> {
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actorId},true)`;
    const rows = await tx.$queryRaw<Array<{ result: SchedulingReceipt }>>`
      SELECT tnm_private.enqueue_scheduling_candidate(${actorId}::uuid,${requestId}::uuid,${operationId}::uuid) AS result`;
    if (!rows[0]?.result) throw new Error('Scheduling admission returned no receipt');
    return rows[0].result;
  }

  async status(actorId: string, requestId: string): Promise<SchedulingReceipt> {
    try { return await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actorId},true)`;
      const rows = await tx.$queryRaw<Array<{ result: SchedulingReceipt }>>`
        SELECT tnm_private.scheduling_candidate_status(${actorId}::uuid,${requestId}::uuid) AS result`;
      if (!rows[0]?.result) throw new Error('Scheduling receipt not found');
      return rows[0].result;
    }); } catch (error) {
      if (databaseErrorCode(error) === 'TS001') throw new NotFoundException('Scheduling candidate not found');
      throw error;
    }
  }

  startWorker(processor: SchedulingProcessor): void {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => { void this.drainOne(processor).catch(() => this.logger.error('Scheduling worker database operation failed')); }, 250);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One durable claim; process restarts recover it only after its lease expires. */
  async drainOne(processor: SchedulingProcessor): Promise<boolean> {
    if (this.draining || this.stopped) return false;
    this.draining = true;
    let batch: SchedulingBatch | undefined;
    try {
      const rows = await this.prisma.$queryRaw<Array<{ result: SchedulingBatch | null }>>`
        SELECT tnm_private.claim_scheduling_batch() AS result`;
      batch = rows[0]?.result ?? undefined;
      if (!batch) return false;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let prepared: Awaited<ReturnType<SchedulingProcessor['prepare']>>;
      try {
        prepared = await Promise.race([
          processor.prepare(batch),
          new Promise<never>((_, reject) => {
            deadline = setTimeout(() => reject(new SchedulingError('SCHEDULING_TIMEOUT', 'Authoritative preparation exceeded its deadline')), 20_000);
            deadline.unref();
          }),
        ]);
      } finally { if (deadline) clearTimeout(deadline); }
      if (this.stopped) throw new SchedulingError('SCHEDULING_TIMEOUT', 'Worker stopped before finalization');
      const expectedIds = batch.members.map(item => item.requestId).sort();
      const actualIds = [...prepared.input.candidates.map(item => item.id), ...(prepared.excludedRequestIds ?? [])].sort();
      if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) throw new SchedulingError('INVALID_SCHEDULE', 'Prepared candidates differ from immutable batch membership');
      const solution = prepared.input.candidates.length ? solveSchedulingBatch(prepared.input) : { winnerIds: [], totalExpectedTutorNetIncome: 0n, provenOptimal: true as const, nodesVisited: 0 };
      const claimed = batch;
      await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT tnm_private.assert_scheduling_lease(${claimed.id}::uuid,${claimed.leaseToken}::uuid)`;
        await processor.commit(tx, claimed, solution, prepared.snapshotToken);
        const result = JSON.stringify({ ...solution, totalExpectedTutorNetIncome: solution.totalExpectedTutorNetIncome.toString() });
        await tx.$executeRaw`SELECT tnm_private.complete_scheduling_batch(${claimed.id}::uuid,${claimed.leaseToken}::uuid,${result}::jsonb)`;
      }, { isolationLevel: 'Serializable', timeout: 5000, maxWait: 2000 });
      return true;
    } catch (error) {
      if (!batch) throw error;
      const code = error instanceof SchedulingError ? error.code : 'SCHEDULING_RETRY_REQUIRED';
      await this.prisma.$executeRaw`SELECT tnm_private.retry_scheduling_batch(${batch.id}::uuid,${batch.leaseToken}::uuid,${code})`;
      return true;
    } finally { this.draining = false; }
  }
}
