import { Body,Controller,Get,Header,HttpCode,Param,ParseUUIDPipe,Post,Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser,PageQueryDto } from '../common/read-api.js';
import { AdminDataService } from './admin-data.service.js';
import { AdminRecordsService } from './admin-records.service.js';
import { ClassPostModerationDecisionDto } from './admin-class-moderation.dto.js';

@Controller('admin') @Roles('admin')
export class AdminRecordsController {
  constructor(private readonly data:AdminDataService,private readonly records:AdminRecordsService){}
  @Get('classes') @Header('Cache-Control','private, no-store')
  classes(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.records.classes(actor,q);}
  @Get('classes/moderation-queue') @Header('Cache-Control', 'private, no-store')
  classPostModerationQueue(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) {
    return this.records.classPostModerationQueue(actor, query);
  }
  @Get('classes/:id/moderation') @Header('Cache-Control', 'private, no-store')
  classPostModeration(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.records.classPostModeration(actor, id);
  }
  @Post('classes/:id/moderation') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  decideClassPostModeration(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ClassPostModerationDecisionDto) {
    return this.records.decideClassPostModeration(actor, id, input);
  }
  @Get('offerings/moderation-queue') @Header('Cache-Control', 'private, no-store')
  offeringModerationQueue(@CurrentUser() actor: AuthPrincipal, @Query() query: PageQueryDto) {
    return this.records.offeringModerationQueue(actor, query);
  }
  @Get('offerings/:id/moderation') @Header('Cache-Control', 'private, no-store')
  offeringModeration(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.records.offeringModeration(actor, id);
  }
  @Post('offerings/:id/moderation') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  decideOfferingModeration(@CurrentUser() actor: AuthPrincipal, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ClassPostModerationDecisionDto) {
    return this.records.decideOfferingModeration(actor, id, input);
  }
  @Get('reviews') @Header('Cache-Control','private, no-store')
  reviews(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.records.reviews(actor,q);}
  @Get('appeals') @Header('Cache-Control','private, no-store')
  appeals(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.records.appeals(actor,q);}
  @Get('audit') @Header('Cache-Control','private, no-store')
  audit(@CurrentUser() actor:AuthPrincipal,@Query() q:PageQueryDto){return this.data.history(actor,'all',null,q);}
}
