import { Body,CanActivate,Controller,ExecutionContext,Get,Header,HttpCode,Injectable,Optional,Param,ParseUUIDPipe,Post,Query,Req,ServiceUnavailableException,SetMetadata,UnauthorizedException,UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Webhook } from '@payos/node';
import { Res } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import { Public } from '../auth/public.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser,NoQueryDto } from '../common/read-api.js';
import { CreatePaymentDto,CreatePayoutDto,FinanceOperationDto,FinanceQueryDto,HoldLessonDto,ProviderEventDto,RefundDto } from './dto/payment.dto.js';
import { payoutRemainderDecision } from './payout-remainder.js';
import { PaymentsService } from './payments.service.js';
import { PayosTopupService } from './payos-topup.service.js';
import { PROVIDER_WEBHOOK_KEY } from './sandbox-provider.js';

@Injectable()
export class SignedProviderGuard implements CanActivate {
  constructor(private readonly service:PaymentsService){}
  canActivate(context:ExecutionContext){
    const req=context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    if(!req.rawBody||!this.service.verify(req.get('X-Provider-Timestamp'),req.get('X-Provider-Signature'),req.rawBody))
      throw new UnauthorizedException({code:'INVALID_PROVIDER_SIGNATURE',message:'Invalid or expired provider signature'});
    return true;
  }
}
@Controller('payments')
export class PaymentsController {
  constructor(private readonly service:PaymentsService,@Optional() private readonly payos?:PayosTopupService){}
  @Post('intents') @Roles('learner','tutor') @Header('Cache-Control','no-store')
  @Throttle({default:{limit:20,ttl:60000}})
  create(@CurrentUser() actor:AuthPrincipal,@Body() input:CreatePaymentDto,@Query() _q:NoQueryDto){
    return this.payos?.enabled ? this.payos.create(actor,input) : this.service.command(actor,'deposit',input);
  }
  @Get('intents') @Roles('learner','tutor') @Header('Cache-Control','no-store')
  list(@CurrentUser() actor:AuthPrincipal,@Query() q:FinanceQueryDto){
    return this.payos?.enabled ? this.payos.list(actor,q) : this.service.list(actor,'deposit',q);
  }
  @Get(':id') @Roles('learner','tutor') @Header('Cache-Control','no-store')
  detail(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){
    return this.payos?.enabled ? this.payos.detail(actor,id) : this.service.detail(actor,id);
  }
  @Post(':id/refund-request') @Roles('learner') @Header('Cache-Control','no-store')
  refund(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() input:RefundDto,@Query() _q:NoQueryDto){return this.service.command(actor,'refund',{...input,id});}
  @Post(':id/process') @Roles('learner','tutor') @Header('Cache-Control','no-store')
  @Throttle({default:{limit:20,ttl:60000}})
  process(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() _input:FinanceOperationDto,@Query() _q:NoQueryDto){
    return this.payos?.enabled ? this.payos.refresh(actor,id) : this.service.process(actor,id);
  }
  @Post('webhooks/provider') @Public() @SetMetadata(PROVIDER_WEBHOOK_KEY,true) @UseGuards(SignedProviderGuard) @HttpCode(200)
  @Header('Cache-Control','no-store')
  webhook(@Body() event:ProviderEventDto,@Req() req:RawBodyRequest<Request>,@Query() _q:NoQueryDto){if(!req.rawBody)throw new UnauthorizedException('Provider signature required');return this.service.webhook(event,req.rawBody);}

  @Post('webhooks/payos') @Public() @SetMetadata(PROVIDER_WEBHOOK_KEY,true) @HttpCode(200)
  @Throttle({default:{limit:120,ttl:60000}}) @Header('Cache-Control','no-store')
  payosWebhook(@Body() event:Webhook,@Req() req:RawBodyRequest<Request>,@Query() _q:NoQueryDto) {
    if (!this.payos?.enabled || !req.rawBody || req.rawBody.length > 65_536) {
      throw new UnauthorizedException({ code: 'INVALID_PROVIDER_SIGNATURE', message: 'Payment signature required' });
    }
    return this.payos.webhook(event);
  }
}
@Controller('payout-requests') @Roles('tutor')
export class PayoutRequestsController {
  constructor(private readonly service:PaymentsService){}
  @Post() @Header('Cache-Control','no-store') @Throttle({default:{limit:20,ttl:60000}})
  create(@CurrentUser() actor:AuthPrincipal,@Body() input:CreatePayoutDto,@Query() _q:NoQueryDto,
    @Res({passthrough:true}) response:Response){
    const decision = payoutRemainderDecision(input);
    if (decision.kind === 'no_payout') {
      response.status(200);
      return decision.result;
    }
    if (!this.service.enabled) {
      throw new ServiceUnavailableException({
        code: 'EXTERNAL_PAYOUT_BLOCKED',
        message: 'External payout requires verified bank destinations and attributable teaching earnings.',
      });
    }
    if (decision.kind === 'payout_without_donation') {
      return this.service.command(actor, 'payout', input, decision.quote);
    }
    return this.service.command(actor,'payout',{...input,amountMinor:decision.wholeVnd});
  }
  @Get() @Header('Cache-Control','no-store')
  list(@CurrentUser() actor:AuthPrincipal,@Query() q:FinanceQueryDto){return this.service.list(actor,'payout',q);}
  @Post(':id/cancel') @Header('Cache-Control','no-store')
  cancel(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() input:FinanceOperationDto,@Query() _q:NoQueryDto){return this.service.command(actor,'cancel',{...input,id});}
}
@Controller('wallet/me/escrows') @Roles('learner','tutor')
export class WalletEscrowsController {
  constructor(private readonly service:PaymentsService){}
  @Get() @Header('Cache-Control','no-store')
  list(@CurrentUser() actor:AuthPrincipal,@Query() q:FinanceQueryDto){return this.service.list(actor,'escrow',q);}
  @Post() @Roles('learner') @Header('Cache-Control','no-store')
  hold(@CurrentUser() actor:AuthPrincipal,@Body() input:HoldLessonDto,@Query() _q:NoQueryDto){return this.service.command(actor,'hold',input);}
  @Post(':id/settle') @Roles('tutor') @Header('Cache-Control','no-store')
  settle(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() input:FinanceOperationDto,@Query() _q:NoQueryDto){return this.service.command(actor,'settle',{...input,id});}
}
