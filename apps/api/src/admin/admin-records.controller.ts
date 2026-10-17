import { Controller,Get,Header,Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser,PageQueryDto } from '../common/read-api.js';
import { AdminDataService } from './admin-data.service.js';
import { AdminRecordsService } from './admin-records.service.js';

@Controller('admin') @Roles('admin')
export class AdminRecordsController {
  constructor(private readonly data:AdminDataService,private readonly records:AdminRecordsService){}
  @Get('classes') @Header('Cache-Control','private, no-store')
  classes(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.records.classes(actor,q);}
  @Get('reviews') @Header('Cache-Control','private, no-store')
  reviews(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.records.reviews(actor,q);}
  @Get('appeals') @Header('Cache-Control','private, no-store')
  appeals(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.records.appeals(actor,q);}
  @Get('audit') @Header('Cache-Control','private, no-store')
  audit(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.data.history(actor,'all',null,q);}
}
