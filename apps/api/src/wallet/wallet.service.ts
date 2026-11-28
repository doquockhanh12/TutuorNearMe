import { Injectable,NotFoundException,Optional } from '@nestjs/common';
import { dateRange, pageResult } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletTransactionsQueryDto } from './wallet-query.dto.js';
import { PaymentsService } from '../payments/payments.service.js';

export interface AccountBalance {
  financial_account_id: string;
  account_type: string;
  currency: string;
  status: string;
  balance_minor: string;
  balance_exact: string;
}

const transactionCategories = {
  all: [], deposits: ['deposit'], escrows: ['escrow_hold', 'lesson_settlement'], refunds: ['refund'],
  withdrawals: ['payout_hold', 'payout', 'payout_reversal'], earnings: ['lesson_settlement'],
  compensations: ['cancellation_compensation'], payouts: ['payout_hold', 'payout', 'payout_reversal'],
};

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService,@Optional() private readonly payments?:PaymentsService) {}

  async getOwnWallet(userId: string) {
    // A provider callback must not split available and pending balances across snapshots.
    return this.prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      // Existing security_invoker view was verified against live DB metadata and
      // DB V3 SQL: only posted ledger entries contribute. Text avoids JS rounding.
      const data = await tx.$queryRaw<AccountBalance[]>`
        SELECT b.financial_account_id, b.account_type, b.currency,
               fa.status, b.balance_minor::text AS balance_minor, b.balance_exact::text AS balance_exact
        FROM public.financial_account_balances b
        JOIN public.financial_accounts fa ON fa.id = b.financial_account_id
        WHERE b.owner_user_id = ${userId}::uuid AND b.account_type = 'user_available'
        ORDER BY b.currency, b.financial_account_id
      `;
      // No account is an empty list, not an invented wallet or held-funds balance.
      const sandbox=await this.payments?.summary(userId,tx)??null;
      return { data, held_balance_minor: sandbox?.held??null, pending_balance_minor: sandbox?.payoutPending??null,
        balance_source: 'posted_ledger', other_balances: sandbox?'staging_sandbox_only':'not_attributable_from_current_ledger',sandbox };
    },{isolationLevel:'RepeatableRead'});
  }

  async transaction(userId:string,id:string){
    const [row]=await this.prisma.$queryRaw<Array<{id:string;transaction_type:string;currency:string;amount_minor:string;amount_exact:string;posted_at:Date}>>`
      SELECT t.id,t.transaction_type,a.currency,sum(e.amount_minor)::text AS amount_minor,
        sum(e.amount_exact)::text AS amount_exact,t.posted_at
      FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
      JOIN public.financial_accounts a ON a.id=e.financial_account_id
      WHERE t.id=${id}::uuid AND t.status='posted' AND a.account_type='user_available' AND a.owner_user_id=${userId}::uuid
      GROUP BY t.id,a.currency`;
    if(!row)throw new NotFoundException('Transaction not found');return row;
  }

  async listOwnTransactions(userId: string, query: WalletTransactionsQueryDto) {
    const types = query.category ? transactionCategories[query.category] : [];
    const range=dateRange(query);
    // A transaction can contain several entries for one account. Aggregate before pagination.
    const rows = await this.prisma.$queryRaw<Array<{id:string;transaction_id:string;amount_minor:string;amount_exact:string;currency:string;
      transaction_type:string;status:string;created_at:Date;posted_at:Date}>>`
      SELECT min(e.id::text)::uuid AS id,t.id AS transaction_id,sum(e.amount_minor)::text AS amount_minor,
        sum(e.amount_exact)::text AS amount_exact,a.currency,t.transaction_type,t.status,t.created_at,t.posted_at
      FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
      JOIN public.ledger_transactions t ON t.id=e.transaction_id
      WHERE a.owner_user_id=${userId}::uuid AND a.account_type='user_available' AND t.status='posted'
        AND (${query.currency??null}::text IS NULL OR a.currency=${query.currency??null}::text)
        AND (${range?.gte??null}::timestamptz IS NULL OR t.posted_at>=${range?.gte??null}::timestamptz)
        AND (${range?.lte??null}::timestamptz IS NULL OR t.posted_at<=${range?.lte??null}::timestamptz)
        AND (cardinality(${types}::text[])=0 OR t.transaction_type=ANY(${types}::text[]))
      GROUP BY t.id,a.currency
      ORDER BY CASE WHEN ${query.order}='asc' THEN t.posted_at END ASC,
        CASE WHEN ${query.order}='desc' THEN t.posted_at END DESC,
        CASE WHEN ${query.order}='asc' THEN t.id END ASC,CASE WHEN ${query.order}='desc' THEN t.id END DESC
      LIMIT ${query.limit+1} OFFSET ${(query.page-1)*query.limit}`;
    const result = pageResult(rows, query);
    return query.summary === 'income' ? { ...result, summary: await this.incomeSummary(userId, query.currency ?? 'VND') } : result;
  }

  private async incomeSummary(userId: string, currency: string) {
    // Summary covers all posted owned movements, independently of history pagination/category/date filters.
    const rows = await this.prisma.$queryRaw<Array<{
      key: string; label: string; amount: string; deposit: string; total: string;
      amount_exact: string; deposit_exact: string; total_exact: string;
    }>>`
      WITH movements AS (
        SELECT e.amount_minor, e.amount_exact, t.transaction_type, t.posted_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS posted_local
        FROM public.ledger_entries e
        JOIN public.financial_accounts a ON a.id=e.financial_account_id
        JOIN public.ledger_transactions t ON t.id=e.transaction_id
        WHERE a.owner_user_id=${userId}::uuid AND a.account_type='user_available'
          AND a.currency=${currency} AND t.status='posted'
      ), months AS (
        SELECT generate_series(
          date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '5 months',
          date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh'), interval '1 month'
        ) AS starts_at
      )
      SELECT to_char(m.starts_at,'YYYY-MM') AS key, 'T' || extract(month FROM m.starts_at)::int::text AS label,
        COALESCE(sum(v.amount_minor) FILTER (WHERE v.transaction_type IN ('lesson_settlement','cancellation_compensation')),0)::text AS amount,
        COALESCE(sum(v.amount_minor) FILTER (WHERE v.transaction_type='deposit'),0)::text AS deposit,
        COALESCE(sum(v.amount_exact) FILTER (WHERE v.transaction_type IN ('lesson_settlement','cancellation_compensation')),0.00)::text AS amount_exact,
        COALESCE(sum(v.amount_exact) FILTER (WHERE v.transaction_type='deposit'),0.00)::text AS deposit_exact,
        (SELECT COALESCE(sum(amount_exact),0.00)::text FROM movements
          WHERE transaction_type IN ('lesson_settlement','cancellation_compensation')) AS total_exact,
        (SELECT COALESCE(sum(amount_minor),0)::text FROM movements
          WHERE transaction_type IN ('lesson_settlement','cancellation_compensation')) AS total
      FROM months m LEFT JOIN movements v ON v.posted_local >= m.starts_at
        AND v.posted_local < m.starts_at + interval '1 month'
      GROUP BY m.starts_at ORDER BY m.starts_at
    `;
    return { currency, timezone: 'Asia/Ho_Chi_Minh', total: rows[0]?.total ?? '0',
      total_exact: rows[0]?.total_exact ?? '0.00',
      months: rows.map(({ key, label, amount, amount_exact }) => ({ key, label, amount, amount_exact })),
      depositMonths: rows.map(({ key, label, deposit, deposit_exact }) => ({ key, label, amount: deposit, amount_exact: deposit_exact })),
    };
  }
}
