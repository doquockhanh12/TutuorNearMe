import { Module } from '@nestjs/common';
import { PaymentsController,PayoutRequestsController,SignedProviderGuard,WalletEscrowsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
@Module({controllers:[PaymentsController,PayoutRequestsController,WalletEscrowsController],providers:[PaymentsService,SignedProviderGuard],exports:[PaymentsService]})
export class PaymentsModule {}
