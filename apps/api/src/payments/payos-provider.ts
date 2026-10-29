import { BadRequestException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { APIError, PayOS, type Webhook, type WebhookData } from '@payos/node';
import { sandboxEnvironment } from './sandbox-provider.js';

export function payosAmount(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d{0,15}$/.test(value)
    || BigInt(value) < 10000n || BigInt(value) > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new BadRequestException({ code: 'INVALID_TOPUP_AMOUNT', message: 'Minimum topup is 10000 VND; amount must be an exactly representable integer' });
  }
  return Number(value);
}
export function payosCheckout(value: unknown, linkId: string): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{32}$/i.test(linkId)
    || value !== `https://pay.payos.vn/web/${linkId}`) {
    throw new ServiceUnavailableException({ code: 'PAYOS_RESPONSE_INVALID', message: 'Payment link could not be confirmed' });
  }
  return value;
}

@Injectable()
export class PayosProvider {
  constructor(private readonly config: ConfigService) {}
  get enabled() { return this.config.get('PAYOS_ENABLED') === 'true'; }
  private client() {
    if (!this.enabled || !sandboxEnvironment(this.config.get('NODE_ENV'), this.config.get('SUPABASE_URL'), this.config.get('DATABASE_URL'))) {
      throw new ServiceUnavailableException({ code: 'PAYOS_DISABLED', message: 'payOS is not enabled for this environment' });
    }
    const clientId = this.config.get<string>('PAYOS_CLIENT_ID'), apiKey = this.config.get<string>('PAYOS_API_KEY'), checksumKey = this.config.get<string>('PAYOS_CHECKSUM_KEY');
    if (![clientId, apiKey, checksumKey].every(v => typeof v === 'string' && /^[A-Za-z0-9_-]{16,200}$/.test(v))) {
      throw new ServiceUnavailableException({ code: 'PAYOS_NOT_CONFIGURED', message: 'Payment provider credentials are not configured' });
    }
    // Pin origin and disable SDK logs/retries: errors may contain credentials or ambiguous creation results.
    const client = new PayOS({ clientId, apiKey, checksumKey, baseURL: 'https://api-merchant.payos.vn',
      partnerCode: null, logLevel: 'off', maxRetries: 0, timeout: 10000,
      fetch: async (input, init) => {
        const response = await fetch(input, { ...init, redirect: 'error' });
        if (response.ok) {
          const envelope: { code?: unknown; data?: unknown; signature?: unknown } | null = await response.clone().json();
          // The SDK skips validation when signature is absent; monetary evidence must fail closed.
          if (envelope?.code === '00' && !await this.validSignature(client, envelope.data, envelope.signature)) throw new Error('Invalid provider response signature');
        }
        return response;
      } });
    return client;
  }
  private async validSignature(client: PayOS, data: unknown, signature: unknown) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false;
    const expected = await client.crypto.createSignatureFromObj(data, client.checksumKey);
    return !!expected && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  }
  assertReady() { this.client(); this.returnUrl(); }
  private returnUrl() {
    let url: URL;
    try { url = new URL(this.config.get<string>('PAYOS_RETURN_URL') ?? ''); }
    catch { throw new ServiceUnavailableException({ code: 'PAYOS_NOT_CONFIGURED', message: 'Payment return URL is not configured' }); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new ServiceUnavailableException({ code: 'PAYOS_NOT_CONFIGURED', message: 'Payment return URL must use HTTPS' });
    }
    return url.toString();
  }
  private failure(): never {
    throw new ServiceUnavailableException({ code: 'PAYOS_RESULT_UNCONFIRMED', message: 'Payment result is unconfirmed; reuse the existing operation before retrying' });
  }
  async checkout(orderCode: number, amount: number) {
    const client = this.client();
    try {
      // Always reconcile before creating: the previous POST may have succeeded before a disconnect.
      try {
        const existing = await client.paymentRequests.get(orderCode);
        if (existing.orderCode !== orderCode || existing.amount !== amount) return this.failure();
        return { linkId: existing.id, url: payosCheckout(`https://pay.payos.vn/web/${existing.id}`, existing.id) };
      } catch (error) {
        if (!(error instanceof APIError) || !(error.status === 404 ||
          (error.code === '101' && error.desc === 'Mã thanh toán không tồn tại'))) throw error;
      }
      const result = await client.paymentRequests.create({ orderCode, amount, description: 'NAPVI TNM',
        returnUrl: this.returnUrl(), cancelUrl: this.returnUrl() });
      if (result.orderCode !== orderCode || result.amount !== amount || result.currency !== 'VND') return this.failure();
      return { linkId: result.paymentLinkId, url: payosCheckout(result.checkoutUrl, result.paymentLinkId) };
    } catch { return this.failure(); }
  }
  async verify(event: Webhook): Promise<WebhookData> {
    const client = this.client();
    try {
      if (!await this.validSignature(client, event?.data, event?.signature)) throw new Error('Invalid signature');
      return event.data;
    }
    catch { throw new UnauthorizedException({ code: 'INVALID_PROVIDER_SIGNATURE', message: 'Invalid payment provider signature' }); }
  }
  async lookup(orderCode: number) {
    const client = this.client();
    try { return await client.paymentRequests.get(orderCode); } catch { return this.failure(); }
  }
}
