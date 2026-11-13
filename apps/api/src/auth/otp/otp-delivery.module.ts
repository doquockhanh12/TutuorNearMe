import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module.js';
import {
  OTP_DELIVERY_PROVIDERS,
  type OtpDeliveryProvider,
} from './otp-delivery.provider.js';
import { OtpDeliveryService } from './otp-delivery.service.js';
import { SmsHookSignatureGuard } from './sms-hook.guard.js';
import { SupabaseSmsHookService } from './sms-hook.service.js';
import { SupabaseSmsHookController } from './sms-hook.controller.js';

@Module({
  imports: [PrismaModule],
  controllers: [SupabaseSmsHookController],
  providers: [
    OtpDeliveryService,
    SmsHookSignatureGuard,
    SupabaseSmsHookService,
    { provide: OTP_DELIVERY_PROVIDERS, useValue: [] },
  ],
  exports: [OtpDeliveryService],
})
export class OtpDeliveryModule {
  /** Register only reviewed, documented adapters. Selecting one later is configuration-only. */
  static register(adapters: Array<Type<OtpDeliveryProvider>>): DynamicModule {
    return {
      module: OtpDeliveryModule,
      providers: [
        ...adapters,
        {
          provide: OTP_DELIVERY_PROVIDERS,
          useFactory: (...providers: OtpDeliveryProvider[]) => providers,
          inject: adapters,
        },
      ],
    };
  }
}
