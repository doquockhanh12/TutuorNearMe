import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { NotificationsQueryDto } from './notifications-query.dto.js';
import { NotificationsService } from './notifications.service.js';

@Controller('notifications')
@Roles('learner', 'tutor', 'admin')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: NotificationsQueryDto) {
    return this.notifications.listOwn(user.userId, query);
  }

  @Patch(':id/read') @Header('Cache-Control','private, no-store')
  markRead(@CurrentUser() user:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() _input:NoQueryDto,@Query() _query:NoQueryDto) {
    return this.notifications.markRead(user,id);
  }
}
