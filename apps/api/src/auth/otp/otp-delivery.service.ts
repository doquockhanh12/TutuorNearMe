import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ResourceBulkhead } from '../../common/resource-bulkhead.js';
import {
  normalizeOtpPhone,
  otpUnavailable,
  readOtpDeliveryConfig,
  type OtpDeliveryConfig,
} from './otp-delivery.config.js';
import {
  OTP_DELIVERY_PROVIDERS,
  OtpDeliveryFailure,
  type OtpDeliveryMessage,
  type OtpDeliveryProvider,
  type OtpDeliveryResult,
} from './otp-delivery.provider.js';
import { smsHookKeys } from './sms-hook-signature.js';

@Injectable()
export class OtpDeliveryService {
  private readonly settings: OtpDeliveryConfig;
  private readonly providers: ReadonlyMap<string, OtpDeliveryProvider>;
  private readonly capacity = new ResourceBulkhead(4, 0, 100);
  constructor(
    private readonly config: ConfigService,
    @Optional()
    @Inject(OTP_DELIVERY_PROVIDERS)
    providers: OtpDeliveryProvider[] = [],
  ) {
    this.settings = readOtpDeliveryConfig(config);
    const names = providers.map((provider) => provider.name);
    if (new Set(names).size !== names.length)
      throw new Error('Duplicate OTP delivery provider registration');
    this.providers = new Map(
      providers.map((provider) => [provider.name, provider]),
    );
  }
  get mode() {
    return this.settings.mode;
  }
  get providerName() {
    return this.settings.provider;
  }

  /** Call BEFORE signup/change/recovery sends an Auth OTP; never use this as proof of verification. */
  assertPhoneOperation(phone: string, now = Date.now()): void {
    const normalized = normalizeOtpPhone(phone);
    if (this.settings.mode === 'disabled')
      throw otpUnavailable('OTP_DELIVERY_DISABLED');
    if (this.settings.mode === 'test') {
      if (
        !this.settings.testEnvironmentAllowed ||
        !this.settings.testValidUntil ||
        now >= this.settings.testValidUntil ||
        !this.settings.testPhones.has(normalized)
      ) {
        throw otpUnavailable('OTP_TEST_CONTEXT_DENIED');
      }
      return;
    }
    this.assertLiveProvider();
  }

  assertLiveProvider(): OtpDeliveryProvider {
    // Supabase's official test-phone mechanism handles test OTP internally: no fake delivery hook.
    if (this.settings.mode !== 'live')
      throw otpUnavailable(
        this.settings.mode === 'disabled'
          ? 'OTP_DELIVERY_DISABLED'
          : 'OTP_TEST_HOOK_FORBIDDEN',
      );
    const provider =
      this.settings.provider && this.providers.get(this.settings.provider);
    if (!provider?.configured)
      throw otpUnavailable('OTP_PROVIDER_NOT_CONFIGURED');
    try {
      smsHookKeys(this.config.get<string>('OTP_SEND_SMS_HOOK_SECRETS'));
    } catch {
      throw otpUnavailable('OTP_HOOK_NOT_CONFIGURED');
    }
    return provider;
  }

  async deliver(message: OtpDeliveryMessage): Promise<OtpDeliveryResult> {
    const provider = this.assertLiveProvider();
    let release: () => void;
    try {
      release = await this.capacity.acquire();
    } catch {
      throw new ServiceUnavailableException({
        code: 'OTP_DELIVERY_CAPACITY_EXCEEDED',
        message: 'Phone verification temporarily unavailable',
      });
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // No automatic retries: a timeout can occur after the provider accepted the SMS.
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new OtpDeliveryFailure());
        }, this.settings.timeoutMs);
        timer.unref();
      });
      const result = await Promise.race([
        provider.send(message, controller.signal),
        deadline,
      ]);
      if (
        !result ||
        !['accepted', 'delivered'].includes(result.state) ||
        typeof result.providerReference !== 'string' ||
        result.providerReference.length < 1 ||
        result.providerReference.length > 256
      )
        throw new OtpDeliveryFailure();
      return {
        state: result.state,
        providerReference: result.providerReference,
      };
    } catch {
      // Provider errors may contain phone/OTP/API keys. Never retain them as exception causes.
      throw new OtpDeliveryFailure();
    } finally {
      if (timer) clearTimeout(timer);
      release();
    }
  }
}
