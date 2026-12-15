import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PaymentLink, Webhook } from '@payos/node';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { databaseErrorCode } from '../common/database-error.js';
import { dateRange, pageResult } from '../common/read-api.js';
import { lockActiveActor } from '../common/active-actor.js';
import type { CreatePaymentDto, FinanceQueryDto } from './dto/payment.dto.js';
import { PayosProvider, payosAmount } from './payos-provider.js';

export interface PayosTopup {
  id: string;
  provider: 'payos';
  kind: 'deposit';
  status: string;
  amountMinor: string;
  currency: 'VND';
  orderCode: string;
  checkoutUrl: string | null;
  checkoutState: 'creating' | 'available' | 'closed';
  expiresAt: string;
  providerStatus: string;
  reviewCode: string | null;
  createdAt: string;
  paidAt: string | null;
  ledgerTransactionId: string | null;
  sandbox: false;
}
interface Receipt { eventId: string; paymentId: string; orderCode: string; reference: string; amountMinor: string; paymentLinkId: string; ignored?: boolean; }

function bankReference(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

function wholeVnd(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function fullyPaidTransactions(payment: PaymentLink, expectedAmount: string) {
  if (payment.status !== 'PAID' || !wholeVnd(payment.amount) || String(payment.amount) !== expectedAmount || payment.amountPaid !== payment.amount
    || payment.amountRemaining !== 0 || !Array.isArray(payment.transactions) || !payment.transactions.length
    || payment.transactions.some(t => !t || !bankReference(t.reference) || !wholeVnd(t.amount))
    || new Set(payment.transactions.map(t => t.reference)).size !== payment.transactions.length
    || payment.transactions.reduce((sum, t) => sum + BigInt(t.amount), 0n) !== BigInt(expectedAmount)) return;
  return payment.transactions;
}

@Injectable()
export class PayosTopupService implements OnModuleInit, OnModuleDestroy {
  private timer?: () => void;
  private workerRun?: Promise<void>;
  private stopping = false;
  private readonly logger = new Logger(PayosTopupService.name);
  constructor(private readonly prisma: PrismaService, private readonly provider: PayosProvider) {}
  get enabled() { return this.provider.enabled; }
  private async run<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'TP001') throw new BadRequestException({ code: 'INVALID_FINANCIAL_INPUT', message: 'Invalid payment input' });
      if (code === 'TP002') throw new ForbiddenException({ code: 'TOPUP_KYC_REQUIRED', message: 'An active verified Learner or Tutor account is required' });
      if (code === 'TP003') throw new NotFoundException('Payment not found');
      if (['TP004','23505','40001','40P01'].includes(code ?? '')) throw new ConflictException({ code: 'PAYMENT_STATE_CONFLICT', message: 'Payment state or operation payload conflicts; reload before retrying' });
      if (code === 'TP005') throw new ServiceUnavailableException({ code: 'PAYOS_DEPOSITS_BLOCKED', message: 'Payment provider is disabled for this database' });
      throw new ServiceUnavailableException({ code: 'PAYMENT_DATABASE_UNAVAILABLE', message: 'Payment outcome is unconfirmed; retry with the same operation ID' });
    }
  }
  private own<T>(actor: AuthPrincipal, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.run(() => this.prisma.$transaction(async tx => {
      await lockActiveActor(tx, actor);
      await this.assertDatabase(tx);
      return work(tx);
    }, { maxWait: 5000, timeout: 10000 }));
  }
  private assertDatabase(database: Pick<Prisma.TransactionClient, '$queryRaw'>) {
    const project = this.provider.project;
    if (!project) throw new ServiceUnavailableException({ code: 'PAYOS_DEPOSITS_BLOCKED', message: 'Payment provider is disabled for this environment' });
    return database.$queryRaw`SELECT tnm_private.payos_assert_deposit_runtime(${project})::text AS capability`;
  }
  async create(actor: AuthPrincipal, input: CreatePaymentDto) {
    const amount = payosAmount(input.amountMinor); this.provider.assertReady(actor.role);
    const { current, dispatch } = await this.own(actor, async tx => {
      await tx.$queryRaw`SELECT tnm_private.payos_assert_deposit_admission(${this.provider.project})::text AS capability`;
      const [r] = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_prepare(${actor.userId}::uuid,${input.operationId}::uuid,${input.amountMinor},${input.currency}) AS data`;
      const current = r.data;
      if (current.checkoutUrl || current.status !== 'created') return { current, dispatch: false };
      const [lease] = await tx.$queryRaw<Array<{ acquired: boolean }>>`SELECT tnm_private.payos_topup_checkout_claim(${this.provider.project},${actor.userId}::uuid,${current.id}::uuid) AS acquired`;
      return { current, dispatch: lease.acquired };
    });
    if (!dispatch) return current;
    // No database transaction is held while calling payOS.
    const link = await this.provider.checkout(Number(current.orderCode), amount, Date.parse(current.expiresAt) / 1000, actor.role);
    if (!link) return this.detail(actor, current.id);
    return this.own(actor, async tx => {
      await tx.$queryRaw`SELECT tnm_private.payos_topup_link(${actor.userId}::uuid,${current.id}::uuid,${current.orderCode}::bigint,${link.linkId},${link.url}) AS data`;
      await tx.$executeRaw`SELECT tnm_private.payos_topup_lookup_observe(${this.provider.project},${current.id}::uuid,${current.orderCode}::bigint,${link.linkId},${link.status},${current.amountMinor})`;
      const [r] = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_read(${actor.userId}::uuid,${current.id}::uuid) AS data`;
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
    if (!wholeVnd(data.orderCode) || !wholeVnd(data.amount) || data.currency !== 'VND'
      || !/^[a-f0-9]{32}$/i.test(data.paymentLinkId) || !bankReference(data.reference)) {
      throw new ConflictException({ code: 'PAYOS_EVENT_INVALID', message: 'Payment event cannot be reconciled' });
    }
    if (data.code === '00') await this.recordBankEvent(data.orderCode, data.paymentLinkId, data.reference, data.amount);
    return { received: true };
  }
  private recordBankEvent(orderCode: number, linkId: string, reference: string, amount: number) {
    return this.run(() => this.prisma.$transaction(async tx => {
      await this.assertDatabase(tx);
      return this.bankEvent(tx, orderCode, linkId, reference, amount);
    }));
  }
  private async bankEvent(tx: Prisma.TransactionClient, orderCode: number, linkId: string, reference: string, amount: number) {
    const hash = createHash('sha256').update(JSON.stringify([orderCode, linkId, reference, amount, 'VND', '00'])).digest('hex');
    const [r] = await tx.$queryRaw<Array<{ data: Receipt }>>`SELECT tnm_private.payos_topup_event(${String(orderCode)}::bigint,${linkId},${reference},${String(amount)},${hash}) AS data`;
    return r.data;
  }
  private async reconcile(receipt: Receipt) {
    const payment = await this.provider.lookup(Number(receipt.orderCode));
    const bankEntry = Array.isArray(payment.transactions) ? payment.transactions.find(t => t && typeof t === 'object'
      && t.reference === receipt.reference && Number.isSafeInteger(t.amount) && String(t.amount) === receipt.amountMinor) : undefined;
    if (!bankEntry || payment.id !== receipt.paymentLinkId || String(payment.orderCode) !== receipt.orderCode
      || ![payment.amount,payment.amountPaid].every(v => Number.isSafeInteger(v) && v >= 0)) {
      throw new ConflictException({ code: 'PAYOS_RECONCILIATION_REQUIRED', message: 'Provider evidence does not match the payment receipt' });
    }
    return this.postVerifiedReceipt(receipt, payment, String(payment.amount));
  }
  private postVerifiedReceipt(existing: Receipt | undefined, payment: PaymentLink, expectedAmount: string) {
    const transactions = fullyPaidTransactions(payment, expectedAmount);
    const status = payment.status === 'PAID' && !transactions ? 'UNDERPAID' : payment.status;
    return this.run(() => this.prisma.$transaction(async tx => {
      await this.assertDatabase(tx);
      let receipt = existing;
      for (const transaction of transactions ?? []) {
        const record = await this.bankEvent(tx, payment.orderCode, payment.id, transaction.reference, transaction.amount);
        if (!receipt && !record.ignored) receipt = record;
      }
      if (!receipt) return;
      const [r] = await tx.$queryRaw<Array<{ data: PayosTopup }>>`SELECT tnm_private.payos_topup_post(${receipt.eventId}::uuid,${status},${payment.id},${receipt.orderCode}::bigint,${String(payment.amount)},${String(payment.amountPaid)},${receipt.amountMinor}) AS data`;
      return r.data;
    }));
  }
  private async reconcileIntent(current: PayosTopup) {
    const payment = await this.provider.lookup(Number(current.orderCode));
    await this.run(() => this.prisma.$executeRaw`SELECT tnm_private.payos_topup_lookup_observe(${this.provider.project},${current.id}::uuid,${String(payment.orderCode)}::bigint,${payment.id},${payment.status},${String(payment.amount)})`);
    // The SDK verifies the lookup signature. Record each constituent bank transfer before posting.
    if (fullyPaidTransactions(payment, current.amountMinor)) await this.postVerifiedReceipt(undefined, payment, current.amountMinor);
  }
  async refresh(actor: AuthPrincipal, id: string) {
    const current = await this.detail(actor, id);
    await this.reconcileIntent(current);
    const rows = await this.own(actor, tx => tx.$queryRaw<Array<{ data: Receipt }>>`SELECT x AS data FROM tnm_private.payos_topup_retry_owned(${actor.userId}::uuid,${id}::uuid) x`);
    for (const row of rows) await this.reconcile(row.data);
    return this.detail(actor, id);
  }
  onModuleInit() {
    if (!this.provider.project) return;
    this.timer = scheduleBackgroundWorker(() => {
      if (!this.workerRun && !this.stopping) this.workerRun = this.retryPending().finally(() => { this.workerRun = undefined; });
    }, 60_000, 55_000);
  }
  async onModuleDestroy() {
    this.stopping = true;
    this.timer?.();
    await this.workerRun;
  }
  private async retryPending() {
    try {
      this.provider.assertReady();
      const rows = await this.run(() => this.prisma.$transaction(async tx => {
        await this.assertDatabase(tx);
        return tx.$queryRaw<Array<{ data: Receipt }>>`SELECT x AS data FROM tnm_private.payos_topup_pending(10) x`;
      }));
      for (const row of rows) {
        if (this.stopping) return;
        try { await this.reconcile(row.data); } catch { this.logger.warn('payOS receipt remains queued for reconciliation'); }
      }
      if (this.stopping) return;
      const due = await this.run(() => this.prisma.$queryRaw<Array<{ data: PayosTopup }>>`SELECT x AS data FROM tnm_private.payos_topup_lookup_due(${this.provider.project}, 5) x`);
      for (const row of due) {
        if (this.stopping) return;
        try { await this.reconcileIntent(row.data); } catch { this.logger.warn('payOS intent remains queued for reconciliation'); }
      }
    } catch { this.logger.warn('payOS reconciliation unavailable; receipts remain durable'); }
  }
}
