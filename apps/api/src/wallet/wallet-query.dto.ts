import { IsIn, IsOptional, Matches } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class WalletTransactionsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['all', 'deposits', 'escrows', 'refunds', 'withdrawals', 'earnings', 'compensations', 'payouts'])
  category?: 'all' | 'deposits' | 'escrows' | 'refunds' | 'withdrawals' | 'earnings' | 'compensations' | 'payouts';

  @IsOptional()
  @IsIn(['income'])
  summary?: 'income';

  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @IsIn(['posted'])
  status = 'posted';

  @IsIn(['posted_at'])
  sort = 'posted_at';
}
