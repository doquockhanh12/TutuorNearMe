import { createHmac, hkdfSync } from 'node:crypto';
import {
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service.js';
import { databaseErrorCode } from '../../common/database-error.js';
import { normalizeOtpPhone } from './otp-delivery.config.js';
import { OtpDeliveryService } from './otp-delivery.service.js';
import type { VerifiedSmsHook } from './sms-hook-signature.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const unavailable = (code = 'OTP_DELIVERY_UNCONFIRMED') =>
  new ServiceUnavailableException({
    code,
    message: 'Phone verification could not be completed',
  });
interface Claim {
  state: string;
  claimId?: string;
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

@Injectable()
export class SupabaseSmsHookService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly delivery: OtpDeliveryService,
  ) {}

  async handle(verified: VerifiedSmsHook | undefined): Promise<void> {
    if (!verified)
      throw new UnauthorizedException({
        code: 'OTP_HOOK_SIGNATURE_INVALID',
        message: 'Invalid hook request',
      });
    const { phone, otp } = this.message(verified.body);
    const provider = this.delivery.providerName;
    if (!provider) throw unavailable('OTP_PROVIDER_NOT_CONFIGURED');
    const key = this.fingerprintKey();
    const fingerprint = (purpose: string, value: string | Buffer) =>
      createHmac('sha256', key)
        .update(`${purpose}\0`)
        .update(value)
        .digest('hex');
    let claim: Claim;
    try {
      const rows = await this.prisma.$queryRaw<Array<{ result: Claim }>>`
        SELECT tnm_private.auth_v5_sms_hook_claim(${verified.id}::text,${fingerprint('payload', verified.body)}::text,
          ${fingerprint('recipient', phone)}::text,${provider}::text) AS result`;
      claim = rows[0]?.result;
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'TA429')
        throw new HttpException(
          {
            code: 'OTP_RATE_LIMITED',
            message: 'Too many phone verification requests',
          },
          429,
        );
      if (code === 'TA409')
        throw new HttpException(
          {
            code: 'OTP_HOOK_REPLAY_CONFLICT',
            message: 'Hook delivery conflicts with a previous request',
          },
          409,
        );
      throw unavailable('OTP_DELIVERY_REGISTRY_UNAVAILABLE');
    }
    if (claim?.state === 'accepted' || claim?.state === 'delivered') return;
    if (
      claim?.state !== 'claimed' ||
      typeof claim.claimId !== 'string' ||
      !uuid.test(claim.claimId)
    ) {
      // Processing/unknown outcomes are never resent: the original SMS may have been accepted.
      throw unavailable();
    }
    let outcome: 'accepted' | 'delivered' | 'unknown' | 'failed' = 'unknown';
    let referenceHash: string | null = null;
    try {
      // Check readiness after the durable claim. Committed duplicate receipts require no provider call.
      this.delivery.assertLiveProvider();
    } catch {
      outcome = 'failed';
      await this.finish(verified.id, claim.claimId, outcome, null);
      throw unavailable('OTP_PROVIDER_NOT_CONFIGURED');
    }
    try {
      const result = await this.delivery.deliver({
        phone,
        otp,
        idempotencyKey: verified.id,
      });
      outcome = result.state;
      referenceHash = fingerprint(
        'provider-reference',
        result.providerReference,
      );
    } catch {
      /* Keep ambiguous provider/network failures unknown; never retry automatically. */
    }
    await this.finish(verified.id, claim.claimId, outcome, referenceHash);
    if (outcome === 'unknown') throw unavailable();
  }

  private async finish(
    id: string,
    claim: string,
    outcome: string,
    referenceHash: string | null,
  ) {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{ result: { state: string } }>
      >`
        SELECT tnm_private.auth_v5_sms_hook_finish(${id}::text,${claim}::uuid,${outcome}::text,${referenceHash}::text) AS result`;
      if (rows[0]?.result?.state !== outcome)
        throw new Error('Invalid delivery receipt');
    } catch {
      throw unavailable('OTP_DELIVERY_REGISTRY_UNAVAILABLE');
    }
  }

  private fingerprintKey(): Buffer {
    const encoded = this.config.get<string>('CSRF_HMAC_KEY');
    if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(encoded))
      throw unavailable('OTP_HOOK_NOT_CONFIGURED');
    const root = Buffer.from(encoded, 'base64url');
    if (root.length !== 32 || root.toString('base64url') !== encoded)
      throw unavailable('OTP_HOOK_NOT_CONFIGURED');
    try {
      return Buffer.from(
        hkdfSync(
          'sha256',
          root,
          Buffer.from('tutornearme.auth.v5'),
          Buffer.from('otp-delivery-fingerprint'),
          32,
        ),
      );
    } finally {
      root.fill(0);
    }
  }
  private message(body: Buffer): { phone: string; otp: string } {
    try {
      const payload: unknown = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(body),
      );
      if (
        !object(payload) ||
        !object(payload.user) ||
        typeof payload.user.id !== 'string' ||
        !uuid.test(payload.user.id) ||
        !object(payload.sms) ||
        typeof payload.sms.otp !== 'string' ||
        !/^[0-9]{6,10}$/.test(payload.sms.otp)
      )
        throw new Error();
      return {
        phone: normalizeOtpPhone(payload.user.phone),
        otp: payload.sms.otp,
      };
    } catch {
      throw new HttpException(
        { code: 'OTP_HOOK_PAYLOAD_INVALID', message: 'Invalid hook payload' },
        400,
      );
    }
  }
}
