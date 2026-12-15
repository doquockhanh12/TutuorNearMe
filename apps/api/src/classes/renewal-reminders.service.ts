import { scheduleBackgroundWorker, workerRetryDiagnostic } from '../prisma/background-worker.js';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class RenewalRemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RenewalRemindersService.name);
  private timer?: () => void;
  private running?: Promise<void>;
  private stopping = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.timer = scheduleBackgroundWorker(() => {
      if (!this.running && !this.stopping) {
        this.running = this.notifyDue().finally(() => { this.running = undefined; });
      }
    }, 60_000, 14_000);
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.timer?.();
    await this.running;
  }

  private async notifyDue() {
    try {
      for (let i = 0; i < 20 && !this.stopping; i++) {
        const result = await this.prisma.$transaction(async tx => {
          const [row] = await tx.$queryRaw<Array<{ written: number }>>`
            SELECT tnm_private.notify_due_class_renewal() AS written`;
          return row?.written ?? 0;
        }, { maxWait: 5000, timeout: 15000 });
        if (!result) return;
      }
    } catch (error) {
      this.logger.error(workerRetryDiagnostic('CLASS_RENEWAL_REMINDER_RETRY', 'notify_due', error));
    }
  }
}
