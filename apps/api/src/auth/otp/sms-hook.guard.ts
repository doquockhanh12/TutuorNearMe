import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
  type RawBodyRequest,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import {
  smsHookKeys,
  verifySmsHook,
  type VerifiedSmsHook,
} from './sms-hook-signature.js';

export type SmsHookRequest = RawBodyRequest<Request> & {
  verifiedSmsHook?: VerifiedSmsHook;
};
@Injectable()
export class SmsHookSignatureGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http')
      throw new UnauthorizedException({
        code: 'OTP_HOOK_SIGNATURE_INVALID',
        message: 'Invalid hook request',
      });
    const request = context.switchToHttp().getRequest<SmsHookRequest>();
    delete request.verifiedSmsHook;
    let keys: ReadonlyArray<Buffer>;
    try {
      keys = smsHookKeys(this.config.get<string>('OTP_SEND_SMS_HOOK_SECRETS'));
    } catch {
      throw new ServiceUnavailableException({
        code: 'OTP_HOOK_NOT_CONFIGURED',
        message: 'Phone verification hook is not configured',
      });
    }
    try {
      request.verifiedSmsHook = verifySmsHook(
        request.rawBody,
        {
          id: request.get('webhook-id'),
          timestamp: request.get('webhook-timestamp'),
          signature: request.get('webhook-signature'),
        },
        keys,
      );
    } catch {
      throw new UnauthorizedException({
        code: 'OTP_HOOK_SIGNATURE_INVALID',
        message: 'Invalid hook request',
      });
    }
    return true;
  }
}
