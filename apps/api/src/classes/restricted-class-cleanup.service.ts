import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sandboxEnvironment } from '../payments/sandbox-provider.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Candidate = { kind: number; relationship_id: string; outcome: string };

@Injectable()
export class RestrictedClassCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RestrictedClassCleanupService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopping = false;
  private cursor?: Candidate;

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  onModuleInit() {
    if (!sandboxEnvironment(this.config.get('NODE_ENV'), this.config.get('SUPABASE_URL'), this.config.get('DATABASE_URL'))) return;
    this.timer = setInterval(() => {
      if (!this.running && !this.stopping) {
        this.running = this.closePendingRelationships().finally(() => { this.running = undefined; });
      }
    }, 15_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  private async closePendingRelationships() {
    let requiresReconciliation = false;
    try {
      for (let iteration = 0; iteration < 20 && !this.stopping; iteration++) {
        const [candidate] = await this.prisma.$transaction(tx => tx.$queryRaw<Candidate[]>`
          SELECT * FROM tnm_private.close_next_restricted_class_relationship(
            ${this.cursor?.kind ?? null}::integer, ${this.cursor?.relationship_id ?? null}::uuid)`,
        { maxWait: 5000, timeout: 15000 });
        this.cursor = candidate;
        if (!candidate) break;
        requiresReconciliation ||= candidate.outcome === 'reconciliation_required';
      }
    } catch {
      this.logger.error('Restricted class cleanup interrupted; pending relationships remain eligible for retry');
    }
    if (requiresReconciliation) {
      this.logger.warn('Restricted class cleanup found a pending relationship requiring financial reconciliation');
    }
  }
}
