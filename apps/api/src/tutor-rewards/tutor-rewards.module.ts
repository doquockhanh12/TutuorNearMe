import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminTutorRewardsController, CharityFundController, TutorRewardsController } from './tutor-rewards.controller.js';
import { TutorRewardsService } from './tutor-rewards.service.js';

@Injectable()
class TutorRewardsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TutorRewardsWorker.name);
  private timer?: () => void;
  private inFlight?: Promise<void>;

  constructor(private readonly config: ConfigService, private readonly rewards: TutorRewardsService) {}

  onModuleInit() {
    if (this.config.get('TUTOR_REWARDS_SANDBOX_WORKER') !== 'on') return;
    this.timer = scheduleBackgroundWorker(() => this.tick(), 60_000, 12_000);
  }

  async onModuleDestroy() {
    this.timer?.();
    await this.inFlight;
  }

  private tick() {
    if (this.inFlight) return;
    this.inFlight = this.rewards.runDue().then(() => undefined).catch(() => {
      this.logger.error('Tutor Rewards sandbox worker interrupted. Pending cycles remain eligible for retry.');
    }).finally(() => { this.inFlight = undefined; });
  }
}

@Module({
  controllers: [TutorRewardsController, AdminTutorRewardsController, CharityFundController],
  providers: [TutorRewardsService, TutorRewardsWorker],
})
export class TutorRewardsModule {}
