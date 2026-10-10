import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { RequestsQueryDto } from './requests-query.dto.js';
import { RequestsService } from './requests.service.js';

@Controller('requests')
@Roles('learner', 'tutor')
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: RequestsQueryDto) {
    return this.requests.list(user, query);
  }

  @Get(':requestId')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() user: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) id: string,
    @Query() _query: NoQueryDto) {
    return this.requests.detail(user, id);
  }
}
