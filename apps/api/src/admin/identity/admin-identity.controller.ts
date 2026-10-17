import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Post,Query } from '@nestjs/common';
import { CurrentUser,NoQueryDto,PageQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { AdminDataService } from '../admin-data.service.js';
import { AdminDecisionDto,AdminIdentityQueryDto } from '../admin-query.dto.js';
import { Roles } from '../../auth/roles.decorator.js';
import { AdminIdentityService } from './admin-identity.service.js';

@Controller('admin/identity')
@Roles('admin')
export class AdminIdentityController {
  constructor(private readonly service:AdminIdentityService,private readonly data:AdminDataService){}
  @Get() @Header('Cache-Control','private, no-store')
  list(@CurrentUser() actor:AuthPrincipal,@Query() query:AdminIdentityQueryDto){return this.service.list(actor,query);}
  @Get(':id') @Header('Cache-Control','private, no-store')
  detail(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.detail(actor,id);}
  @Get(':id/history') @Header('Cache-Control','private, no-store')
  async history(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PageQueryDto){await this.service.detail(actor,id);return this.data.history(actor,'user_identity_documents',id,query);}
  @Post(':id/approve') @Header('Cache-Control','private, no-store')
  approve(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() _body:AdminDecisionDto,@Query() _q:NoQueryDto){return this.service.approve(actor,id);}
  @Post(':id/reject') @Header('Cache-Control','private, no-store')
  reject(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:AdminDecisionDto,@Query() _q:NoQueryDto){return this.service.reject(actor,id,body);}
}
