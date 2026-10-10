import { Controller, Get, Header, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { WalletTransactionsQueryDto } from './wallet-query.dto.js';
import { WalletService } from './wallet.service.js';

@Controller('wallet')
@Roles('learner', 'tutor')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  getWallet(@CurrentUser() user: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.wallet.getOwnWallet(user.userId);
  }

  @Get('me/transactions')
  @Header('Cache-Control', 'private, no-store')
  getTransactions(@CurrentUser() user: AuthPrincipal, @Query() query: WalletTransactionsQueryDto) {
    return this.wallet.listOwnTransactions(user.userId, query);
  }
}
