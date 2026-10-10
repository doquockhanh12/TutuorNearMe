import { IsIn, IsOptional, Matches } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class WalletTransactionsQueryDto extends PageQueryDto {
  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @IsIn(['posted'])
  status = 'posted';

  @IsIn(['posted_at'])
  sort = 'posted_at';
}
