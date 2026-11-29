import { Module } from '@nestjs/common';
import { AdminPostSettlementSupportController, PostSettlementSupportController } from './post-settlement-support.controller.js';
import { PostSettlementSupportService } from './post-settlement-support.service.js';

@Module({ controllers: [PostSettlementSupportController, AdminPostSettlementSupportController], providers: [PostSettlementSupportService] })
export class PostSettlementSupportModule {}
