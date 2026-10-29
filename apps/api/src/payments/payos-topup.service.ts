import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Webhook } from '@payos/node';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { databaseErrorCode } from '../common/database-error.js';
import { dateRange, pageResult } from '../common/read-api.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { FinanceQueryDto } from './dto/payment.dto.js';
import { PayosProvider, payosAmount } from './payos-provider.js';

export interface PayosTopup { id: string; provider: 'payos'; status: string; amountMinor: string; currency: string;
  orderCode: string; checkoutUrl: string | null; reviewCode: string | null; ledgerTransactionId: string | null; }
interface Receipt { eventId: string; paymentId: string; orderCode: string; reference: string; amountMinor: string; paymentLinkId: string; ignored?: boolean; }

@Injectable()
export class PayosTopupService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private processing = false;
  private readonly logger = new Logger(PayosTopupService.name);
  constructor(private readonly prisma: PrismaService, private readonly provider: PayosProvider) {}
  get enabled() { return this.provider.enabled; }
  capabilities() { return { provider: 'payos', enabled: this.enabled, minimumMinor: '10000', feeMinor: '0', currency: 'VND' }; }
  private async run<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'TP001') throw new BadRequestException({ code: 'INVALID_FINANCIAL_INPUT', message: 'Invalid payment input' });
      if (code === 'TP002') throw new ForbiddenException({ code: 'TOPUP_KYC_REQUIRED', message: 'An active verified Learner or Tutor account is required' });
      if (code === 'TP003') throw new NotFoundException('Payment not found');
      if (['TP004','23505','40001','40P01'].includes(code ?? '')) throw new ConflictException({ code: 'PAYMENT_STATE_CONFLICT', message: 'Payment state or operation payload conflicts; reload before retrying' });
      throw new ServiceUnavailableException({ code: 'PAYMENT_DATABASE_UNAVAILABLE', message: 'Payment outcome is unconfirmed; retry with the same operation ID' });
    }
  }
  private own<T>(actor: AuthPrincipal, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.run(() => this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      return work(tx);
    }, { maxWait: 5000, timeout: 10000 }));
  }
  async create(actor: AuthPrincipal, input: { operationId: string; amountMinor: string; currency: string }) {
    const amount = payosAmount(input.amountMinor); this.provider.assertReady();
    const pending = await this.own(actor, tx => withMutationReceipt(tx, { userId: actor.userId, kind: 'payos.topup.create', input },
      async () => { await tx.$queryRaw`SELECT tnm_private.payos_topup_prepare(${actor.userId}::uuid,${input.operationId}::uuid,${input.amountMinor},${input.currency})`; }, async () => {
        const [r] = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_prepare(${actor.userId}::uuid,${input.operationId}::uuid,${input.amountMinor},${input.currency}) AS data`;
        return r.data;
      }));
    const current = await this.detail(actor, pending.id);
    if (current.checkoutUrl || current.status === 'succeeded') return current;
    // No database transaction is held while calling payOS.
    const link = await this.provider.checkout(Number(current.orderCode), amount);
    return this.own(actor, async tx => {
      const [r] = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_link(${actor.userId}::uuid,${current.id}::uuid,${current.orderCode}::bigint,${link.linkId},${link.url}) AS data`;
      return r.data;
    });
  }
  detail(actor: AuthPrincipal, id: string) { return this.own(actor, async tx => {
    const [r] = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_read(${actor.userId}::uuid,${id}::uuid) AS data`;
    return r.data;
  }); }
  list(actor: AuthPrincipal, q: FinanceQueryDto) { const range = dateRange(q); return this.own(actor, async tx => {
    const rows = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT x AS data FROM tnm_private.payos_topup_list(${actor.userId}::uuid,${q.limit+1},${(q.page-1)*q.limit},${q.status??null},${q.order},${range?.gte??null}::timestamptz,${range?.lte??null}::timestamptz) x`;
    return pageResult(rows.map(r => r.data), q);
  }); }
  async webhook(body: Webhook) {
    const data = await this.provider.verify(body);
    if (!Number.isSafeInteger(data.orderCode) || data.orderCode <= 0 || !Number.isSafeInteger(data.amount) || data.amount <= 0
      || data.currency !== 'VND' || !/^[a-f0-9]{32}$/i.test(data.paymentLinkId) || typeof data.reference !== 'string' || !data.reference || data.reference.length > 200) {
      throw new ConflictException({ code: 'PAYOS_EVENT_INVALID', message: 'Payment event cannot be reconciled' });
    }
    if (data.code !== '00') return { received: true, credited: false };
    const hash = createHash('sha256').update(JSON.stringify([data.orderCode,data.paymentLinkId,data.reference,data.amount,data.currency,data.code])).digest('hex');
    const receipt = await this.run(async () => {
      const [r] = await this.prisma.$queryRaw<Array<{ data: Receipt }>>`SELECT tnm_private.payos_topup_event(${String(data.orderCode)}::bigint,${data.paymentLinkId},${data.reference},${String(data.amount)},${hash}) AS data`;
      return r.data;
    });
    if (receipt.ignored) return { received: true, credited: false };
    const result = await this.reconcile(receipt);
    return { received: true, credited: result.status === 'succeeded' && !result.reviewCode };
  }
  private async reconcile(receipt: Receipt) {
    const payment = await this.provider.lookup(Number(receipt.orderCode));
    const bankEntry = Array.isArray(payment.transactions) ? payment.transactions.find(t => t && typeof t === 'object'
      && t.reference === receipt.reference && Number.isSafeInteger(t.amount) && String(t.amount) === receipt.amountMinor) : undefined;
    if (!bankEntry || payment.id !== receipt.paymentLinkId || String(payment.orderCode) !== receipt.orderCode
      || ![payment.amount,payment.amountPaid].every(v => Number.isSafeInteger(v) && v >= 0)) {
      throw new ConflictException({ code: 'PAYOS_RECONCILIATION_REQUIRED', message: 'Provider evidence does not match the payment receipt' });
    }
    return this.run(async () => {
      const [r] = await this.prisma.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_post(${receipt.eventId}::uuid,${payment.status},${payment.id},${receipt.orderCode}::bigint,${String(payment.amount)},${String(payment.amountPaid)},${String(bankEntry.amount)}) AS data`;
      return r.data;
    });
  }
  async refresh(actor: AuthPrincipal, id: string) {
    const current = await this.detail(actor, id);
    const payment = await this.provider.lookup(Number(current.orderCode));
    await this.own(actor, tx => tx.$executeRaw`SELECT tnm_private.payos_topup_observe(${actor.userId}::uuid,${id}::uuid,${String(payment.orderCode)}::bigint,${payment.id},${payment.status},${String(payment.amount)})`);
    // Only signed persisted receipts may produce credit; frontend return parameters never do.
    const rows = await this.own(actor, tx => tx.$queryRaw<Array<{ data: Receipt }>>`SELECT x AS data FROM tnm_private.payos_topup_retry_owned(${actor.userId}::uuid,${id}::uuid) x`);
    for (const row of rows) await this.reconcile(row.data);
    return this.detail(actor, id);
  }
  onModuleInit() { if (this.enabled) { this.timer = setInterval(() => void this.retryPending(), 60000); this.timer.unref(); } }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  private async retryPending() {
    if (this.processing) return; this.processing = true;
    try {
      const rows = await this.run(() => this.prisma.$queryRaw<Array<{ data: Receipt }>>`SELECT x AS data FROM tnm_private.payos_topup_pending(10) x`);
      for (const row of rows) { try { await this.reconcile(row.data); } catch { this.logger.warn('payOS receipt remains queued for reconciliation'); } }
    } catch { this.logger.warn('payOS reconciliation unavailable; receipts remain durable'); }
    finally { this.processing = false; }
  }
}
