import { Module } from '@nestjs/common';
import { WalletController } from './wallet.controller.js';
import { WalletService } from './wallet.service.js';
import { PaymentsModule } from '../payments/payments.module.js';
@Module({ imports:[PaymentsModule],controllers: [WalletController], providers: [WalletService] })
export class WalletModule {}
