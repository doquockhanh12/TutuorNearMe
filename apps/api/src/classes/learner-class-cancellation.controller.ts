import {
  Body,
  Controller,
  Delete,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { LearnerClassCancellationService } from './learner-class-cancellation.service.js';

/** Learner-owned listing cancellation; not confirmed-lesson cancellation. */
@Controller('classes')
@Roles('learner')
@UseGuards(IdentityVerificationGuard)
export class LearnerClassCancellationController {
  constructor(private readonly cancellation: LearnerClassCancellationService) {}

  @Delete(':classId')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'private, no-store')
  cancel(
    @CurrentUser() user: AuthPrincipal,
    @Param('classId', new ParseUUIDPipe({ version: 'all' })) classId: string,
    @Body() _body: NoQueryDto,
    @Query() _query: NoQueryDto,
  ) {
    return this.cancellation.cancelOwnClass(user.userId, classId);
  }
}
