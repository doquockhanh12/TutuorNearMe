import { BadRequestException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APIError, PayOS, type Payout, type Webhook, type WebhookData } from '@payos/node';
import type { AppRole } from '../auth/roles.decorator.js';
import { STAGING_PROJECT } from './sandbox-provider.js';

export function payosProject(config: ConfigService): string | undefined {
  if (config.get('PAYOS_DEPOSITS_ENABLED') !== 'true' || config.get('NODE_ENV') !== 'production') return;
  const project = config.get<string>('PAYOS_PROJECT_REF');
  if (!project || !/^[a-z0-9]{20}$/.test(project) || project === STAGING_PROJECT) return;
  try {
    const auth = new URL(config.get<string>('SUPABASE_URL') ?? '');
    const db = new URL(config.get<string>('DATABASE_URL') ?? '');
    if (auth.href !== `https://${project}.supabase.co/`) return;
    if (!['postgres:', 'postgresql:'].includes(db.protocol) || db.pathname !== '/postgres' || db.hash) return;
    const user = decodeURIComponent(db.username);
    const direct = db.hostname === `db.${project}.supabase.co` && user === 'tnm_backend';
    const pool = db.hostname.endsWith('.pooler.supabase.com') && user === `tnm_backend.${project}`;
    if (!(direct || pool) || db.searchParams.get('sslmode') !== 'verify-full') return;
    if ([...db.searchParams.keys()].some(k => !['sslmode', 'sslrootcert', 'connection_limit', 'pool_timeout', 'connect_timeout', 'pgbouncer'].includes(k)
      || db.searchParams.getAll(k).length !== 1)) return;
    return project;
  } catch {
    return;
  }
}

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
  get project() { return payosProject(this.config); }
  get enabled() { return this.config.get('PAYOS_DEPOSITS_ENABLED') === 'true'; }
  private client() {
    if (!this.project) {
      throw new ServiceUnavailableException({ code: 'PAYOS_DEPOSITS_BLOCKED', message: 'payOS is not enabled for this environment' });
    }
    const clientId = this.config.get<string>('PAYOS_CLIENT_ID'), apiKey = this.config.get<string>('PAYOS_API_KEY'), checksumKey = this.config.get<string>('PAYOS_CHECKSUM_KEY');
    if (![clientId, apiKey, checksumKey].every(v => typeof v === 'string' && /^[A-Za-z0-9_-]{16,200}$/.test(v))) {
      throw new ServiceUnavailableException({ code: 'PAYOS_NOT_CONFIGURED', message: 'Payment provider credentials are not configured' });
    }
    // Pin origin and disable SDK logs/retries: errors may contain credentials or ambiguous creation results.
    return new PayOS({ clientId, apiKey, checksumKey, baseURL: 'https://api-merchant.payos.vn',
      partnerCode: null, logLevel: 'off', maxRetries: 0, timeout: 10000,
      fetchOptions: { redirect: 'error' } });
  }
  assertReady(role?: AppRole) { this.client(); this.returnUrl(role); }
  private returnUrl(role?: AppRole) {
    const tutorUrl = role === 'tutor' ? this.config.get<string>('PAYOS_TUTOR_RETURN_URL') : undefined;
    let url: URL;
    try { url = new URL(tutorUrl || this.config.get<string>('PAYOS_RETURN_URL') || ''); }
    catch { throw new ServiceUnavailableException({ code: 'PAYOS_NOT_CONFIGURED', message: 'Payment return URL is not configured' }); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new ServiceUnavailableException({ code: 'PAYOS_NOT_CONFIGURED', message: 'Payment return URL must use HTTPS' });
    }
    return url.toString();
  }
  private failure(): never {
    throw new ServiceUnavailableException({ code: 'PAYOS_RESULT_UNCONFIRMED', message: 'Payment result is unconfirmed; reuse the existing operation before retrying' });
  }
  async checkout(orderCode: number, amount: number, expiredAt: number, role: AppRole) {
    const client = this.client();
    try {
      // Always reconcile before creating: the previous POST may have succeeded before a disconnect.
      try {
        const existing = await client.paymentRequests.get(orderCode);
        if (existing.orderCode !== orderCode || existing.amount !== amount) return this.failure();
        return { linkId: existing.id, url: payosCheckout(`https://pay.payos.vn/web/${existing.id}`, existing.id), status: existing.status };
      } catch (error) {
        if (!(error instanceof APIError) || !(error.status === 404 ||
          (error.code === '101' && error.desc === 'Mã thanh toán không tồn tại'))) throw error;
      }
      if (!Number.isInteger(expiredAt) || expiredAt > 2_147_483_647) return this.failure();
      if (expiredAt <= Math.floor(Date.now() / 1000)) return;
      const returnUrl = this.returnUrl(role);
      const result = await client.paymentRequests.create({ orderCode, amount, description: 'NAPVI TNM',
        returnUrl, cancelUrl: returnUrl, expiredAt });
      if (result.orderCode !== orderCode || result.amount !== amount || result.currency !== 'VND') return this.failure();
      return { linkId: result.paymentLinkId, url: payosCheckout(result.checkoutUrl, result.paymentLinkId), status: result.status };
    } catch { return this.failure(); }
  }
  async verify(event: Webhook): Promise<WebhookData> {
    const client = this.client();
    try {
      return await client.webhooks.verify(event);
    }
    catch { throw new UnauthorizedException({ code: 'INVALID_PROVIDER_SIGNATURE', message: 'Invalid payment provider signature' }); }
  }
  async lookup(orderCode: number) {
    const client = this.client();
    try { return await client.paymentRequests.get(orderCode); } catch { return this.failure(); }
  }
}

export interface VerifiedPayoutDestination {
  readonly bankBin: string;
  readonly accountNumber: string;
}

export interface PayosPayoutOrder {
  readonly referenceId: string;
  readonly amountVnd: number;
  readonly destination: VerifiedPayoutDestination;
}

/** Adapter only. The caller must load the locked, verified destination and durable HOLD first. */
export class PayosPayoutTransport {
  constructor(private readonly client: Pick<PayOS, 'payouts'>) {}

  // The caller must persist the first attempt before invoking this method.
  async submit(order: PayosPayoutOrder, idempotencyKey: string) {
    if (!/^[\w-]{1,64}$/.test(order.referenceId) || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(idempotencyKey)
      || !Number.isSafeInteger(order.amountVnd) || order.amountVnd < 1
      || !/^\d{6}$/.test(order.destination.bankBin) || !/^\d{4,30}$/.test(order.destination.accountNumber)) {
      throw new Error('Invalid payout instruction');
    }
    try {
      const known = await this.find(order.referenceId);
      if (known) return this.confirm(known.id, order);
      const created = await this.client.payouts.create({
        referenceId: order.referenceId,
        amount: order.amountVnd,
        description: 'TNM PAYOUT',
        toBin: order.destination.bankBin,
        toAccountNumber: order.destination.accountNumber,
      }, idempotencyKey);
      return this.confirm(created.id, order);
    } catch {
      return { state: 'UNKNOWN' as const };
    }
  }

  async reconcile(order: PayosPayoutOrder) {
    try {
      const known = await this.find(order.referenceId);
      if (known) return this.confirm(known.id, order);
    } catch {
      // Failure or multiple provider matches cannot release a financial hold.
    }
    return { state: 'UNKNOWN' as const };
  }

  async confirm(payoutId: string, order: PayosPayoutOrder) {
    let payout: Payout;
    try {
      payout = await this.client.payouts.get(payoutId);
    } catch {
      return { state: 'UNKNOWN' as const };
    }
    const transaction = Array.isArray(payout?.transactions) && payout.transactions.length === 1 ? payout.transactions[0] : undefined;
    if (!payout || payout.id !== payoutId || !payout.id || payout.referenceId !== order.referenceId || transaction?.referenceId !== order.referenceId
      || typeof transaction.id !== 'string' || !transaction.id
      || transaction.amount !== order.amountVnd || transaction.toBin !== order.destination.bankBin
      || transaction.toAccountNumber !== order.destination.accountNumber) {
      return { state: 'UNKNOWN' as const };
    }
    if (transaction.state === 'SUCCEEDED' && ['COMPLETED', 'SUCCEEDED'].includes(payout.approvalState)) {
      return { state: 'SUCCEEDED' as const, providerId: payout.id, transactionId: transaction.id };
    }
    if (['CANCELLED', 'FAILED', 'REVERSED'].includes(transaction.state)
      && ['CANCELLED', 'FAILED', 'REJECTED'].includes(payout.approvalState)) {
      return { state: 'FAILED' as const, providerId: payout.id, transactionId: transaction.id };
    }
    return { state: 'UNKNOWN' as const, providerId: payout.id };
  }

  private async find(referenceId: string): Promise<Payout | undefined> {
    const page = await this.client.payouts.list({ referenceId, limit: 2 });
    if (page.hasNextPage() || page.data.length > 1 || page.data.some(row => row.referenceId !== referenceId)) {
      throw new Error('Payout reference requires reconciliation');
    }
    return page.data[0];
  }
}
