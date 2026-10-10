import { Injectable } from '@nestjs/common';
import { dateRange, pagination, pageResult } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletTransactionsQueryDto } from './wallet-query.dto.js';

export interface AccountBalance {
  financial_account_id: string;
  account_type: string;
  currency: string;
  status: string;
  balance_minor: string;
}

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async getOwnWallet(userId: string) {
    // Existing security_invoker view was verified against live DB metadata and
    // DB V3 SQL: only posted ledger entries contribute. Text avoids JS rounding.
    const data = await this.prisma.$queryRaw<AccountBalance[]>`
      SELECT b.financial_account_id, b.account_type, b.currency,
             fa.status, b.balance_minor::text AS balance_minor
      FROM public.financial_account_balances b
      JOIN public.financial_accounts fa ON fa.id = b.financial_account_id
      WHERE b.owner_user_id = ${userId}::uuid AND b.account_type = 'user_available'
      ORDER BY b.currency, b.financial_account_id
    `;
    // No account is an empty list, not an invented wallet or held-funds balance.
    return { data };
  }

  async listOwnTransactions(userId: string, query: WalletTransactionsQueryDto) {
    const rows = await this.prisma.ledger_entries.findMany({
      where: {
        financial_accounts: { is: { owner_user_id: userId, account_type: 'user_available',
          ...(query.currency ? { currency: query.currency } : {}) } },
        ledger_transactions: { is: { status: 'posted', posted_at: dateRange(query) } },
      },
      select: {
        id: true, transaction_id: true, amount_minor: true,
        financial_accounts: { select: { currency: true } },
        ledger_transactions: { select: {
          transaction_type: true, status: true, created_at: true, posted_at: true,
        } },
      },
      orderBy: [{ ledger_transactions: { posted_at: query.order } }, { id: query.order }],
      ...pagination(query),
    });
    return pageResult(rows.map((row) => ({
      id: row.id, transaction_id: row.transaction_id, amount_minor: row.amount_minor.toString(),
      currency: row.financial_accounts.currency, ...row.ledger_transactions,
    })), query);
  }
}
