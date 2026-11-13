import {
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../public.decorator.js';
import { SIGNED_SMS_HOOK_KEY } from './sms-hook-signature.js';
import {
  SmsHookSignatureGuard,
  type SmsHookRequest,
} from './sms-hook.guard.js';
import { SupabaseSmsHookService } from './sms-hook.service.js';

@Controller('auth/hooks')
export class SupabaseSmsHookController {
  constructor(private readonly sms: SupabaseSmsHookService) {}
  @Public()
  @SetMetadata(SIGNED_SMS_HOOK_KEY, true)
  @UseGuards(SmsHookSignatureGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post('send-sms')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'application/json')
  @HttpCode(200)
  async receive(@Req() request: SmsHookRequest) {
    await this.sms.handle(request.verifiedSmsHook);
    // This acknowledges the hook; delivery status stays distinct in the durable receipt.
    return {};
  }
}
