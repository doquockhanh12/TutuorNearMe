import { Module } from '@nestjs/common';
import { PaymentsController,PayoutRequestsController,SignedProviderGuard,WalletEscrowsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { PayosProvider } from './payos-provider.js';
import { PayosTopupService } from './payos-topup.service.js';
@Module({controllers:[PaymentsController,PayoutRequestsController,WalletEscrowsController],providers:[PaymentsService,SignedProviderGuard,PayosProvider,PayosTopupService],exports:[PaymentsService,PayosTopupService]})
export class PaymentsModule {}
