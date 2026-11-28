import { Controller,Get,Header,Param,ParseUUIDPipe,Query } from '@nestjs/common';
import { CurrentUser,NoQueryDto,PageQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { AdminTransactionsQueryDto,AdminEscrowsQueryDto,AdminPayoutsQueryDto } from '../admin-query.dto.js';
import { Roles } from '../../auth/roles.decorator.js';
import { AdminFinanceService } from './admin-finance.service.js';

@Controller('admin/finance')
@Roles('admin')
export class AdminFinanceController {
  constructor(private readonly service: AdminFinanceService) {}
  @Get() @Header('Cache-Control','private, no-store')
  summary(@CurrentUser() actor:AuthPrincipal,@Query() _q:NoQueryDto){return this.service.summary(actor);}
  @Get('class-reconciliation') @Header('Cache-Control','private, no-store')
  classReconciliation(@CurrentUser() actor:AuthPrincipal,@Query() query:PageQueryDto){
    return this.service.classReconciliation(actor,query);
  }
  @Get('transactions') @Header('Cache-Control','private, no-store')
  transactions(@CurrentUser() actor:AuthPrincipal,@Query() query:AdminTransactionsQueryDto){return this.service.transactions(actor,query);}
  @Get('transactions/:id') @Header('Cache-Control','private, no-store')
  transaction(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.transaction(actor,id);}
  @Get('transactions/:id/entries') @Header('Cache-Control','private, no-store')
  entries(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PageQueryDto){return this.service.entries(actor,id,query);}
  @Get('escrows') @Header('Cache-Control','private, no-store')
  escrows(@CurrentUser() actor:AuthPrincipal,@Query() query:AdminEscrowsQueryDto){return this.service.escrows(actor,query);}
  @Get('payouts') @Header('Cache-Control','private, no-store')
  payouts(@CurrentUser() actor:AuthPrincipal,@Query() query:AdminPayoutsQueryDto){return this.service.payouts(actor,query);}
}
