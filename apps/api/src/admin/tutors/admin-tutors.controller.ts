import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { AdminDataService } from '../admin-data.service.js';
import { AdminTutorsQueryDto, TutorDecisionDto } from '../admin-query.dto.js';
import { Roles } from '../../auth/roles.decorator.js';
import { AdminTutorsService } from './admin-tutors.service.js';

@Controller('admin/tutors')
@Roles('admin')
export class AdminTutorsController {
  constructor(private readonly service: AdminTutorsService,private readonly data:AdminDataService) {}
  @Get() @Header('Cache-Control','private, no-store')
  list(@CurrentUser() actor:AuthPrincipal,@Query() query:AdminTutorsQueryDto){return this.service.list(actor,query);}
  @Get(':id') @Header('Cache-Control','private, no-store')
  detail(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.detail(actor,id);}
  @Get(':id/history') @Header('Cache-Control','private, no-store')
  history(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PageQueryDto){return this.data.history(actor,'tutor_profiles',id,query);}
  @Patch(':id/moderation') @Header('Cache-Control','private, no-store')
  decide(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() input:TutorDecisionDto,@Query() _q:NoQueryDto){return this.service.decide(actor,id,input);}
}
