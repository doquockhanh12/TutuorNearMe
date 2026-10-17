import { Controller, Get, Header, Query,Param,ParseUUIDPipe } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto,PageQueryDto } from '../common/read-api.js';
import { WalletTransactionsQueryDto } from './wallet-query.dto.js';
import { WalletService } from './wallet.service.js';
import { PaymentsService } from '../payments/payments.service.js';

@Controller('wallet')
@Roles('learner', 'tutor')
export class WalletController {
  constructor(private readonly wallet: WalletService,private readonly payments:PaymentsService) {}
  @Get('me/earnings') @Roles('tutor') @Header('Cache-Control','private, no-store')
  earnings(@CurrentUser() user:AuthPrincipal,@Query() q:PageQueryDto){return this.payments.earnings(user.userId,q);}
  @Get('me/transactions/:id') @Header('Cache-Control','private, no-store')
  transaction(@CurrentUser() user:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.wallet.transaction(user.userId,id);}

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
