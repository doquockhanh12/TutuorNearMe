
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { GetTutorAvailabilityQueryDto } from './dto/get-tutor-availability-query.dto.js';
import { UpdateTutorAvailabilityDto } from './dto/update-tutor-availability.dto.js';
import { UpdateTutorProfileDto } from './dto/update-tutor-profile.dto.js';
import {
  CreateTutorSubjectDto,
  PatchTutorSubjectDto,
} from './dto/tutor-subject.dto.js';
import { TutorsService } from './tutors.service.js';

const MAX_AVAILABILITY_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

@Controller('tutors')
@Roles('tutor')
export class TutorsController {
  constructor(private readonly tutors: TutorsService) {}

  @Get('me/profile')
  @Header('Cache-Control', 'private, no-store')
  getProfile(
    @CurrentUser() user: AuthPrincipal,
    @Query() _query: NoQueryDto,
  ) {
    return this.tutors.getOwnProfile(user.userId);
  }

  @Patch('me/profile')
  @Header('Cache-Control', 'private, no-store')
  updateOwnProfile(
    @CurrentUser() user: AuthPrincipal,
    @Body() body: UpdateTutorProfileDto,
  ) {
    return this.tutors.updateOwnProfile(
      user.userId,
      body,
    );
  }

  @Get('me/availability')
  @Header('Cache-Control', 'private, no-store')
  getOwnAvailability(
    @CurrentUser() user: AuthPrincipal,
    @Query() query: GetTutorAvailabilityQueryDto,
  ) {
    const from = new Date(query.from);
    const to = new Date(query.to);

    if (
      !Number.isFinite(from.getTime()) ||
      !Number.isFinite(to.getTime())
    ) {
      throw new BadRequestException({
        code: 'INVALID_AVAILABILITY_DATE',
        message: 'Invalid availability date range',
      });
    }

    if (from.getTime() >= to.getTime()) {
      throw new BadRequestException({
        code: 'INVALID_AVAILABILITY_RANGE',
        message: 'from must be earlier than to',
      });
    }

    if (
      to.getTime() - from.getTime() >
      MAX_AVAILABILITY_RANGE_MS
    ) {
      throw new BadRequestException({
        code: 'AVAILABILITY_RANGE_TOO_LARGE',
        message: 'Date range must not exceed 31 days',
      });
    }

    return this.tutors.getOwnAvailability(
      user.userId,
      from,
      to,
    );
  }

  @Put('me/availability')
  @Header('Cache-Control', 'private, no-store')
  updateOwnAvailability(
    @CurrentUser() user: AuthPrincipal,
    @Body() body: UpdateTutorAvailabilityDto,
  ) {
    return this.tutors.updateOwnAvailability(
      user.userId,
      body,
    );
  }

  @Post('me/subjects')
  @Header('Cache-Control', 'private, no-store')
  createOwnSubject(
    @CurrentUser() user: AuthPrincipal,
    @Body() body: CreateTutorSubjectDto,
  ) {
    return this.tutors.createOwnSubject(
      user.userId,
      body,
    );
  }

  @Patch('me/subjects/:subjectId')
  @Header('Cache-Control', 'private, no-store')
  patchOwnSubject(
    @CurrentUser() user: AuthPrincipal,
    @Param('subjectId', new ParseUUIDPipe({ version: 'all' }))
    subjectId: string,
    @Body() body: PatchTutorSubjectDto,
  ) {
    return this.tutors.patchOwnSubject(
      user.userId,
      subjectId,
      body,
    );
  }

  @Delete('me/subjects/:subjectId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'private, no-store')
  deleteOwnSubject(
    @CurrentUser() user: AuthPrincipal,
    @Param('subjectId', new ParseUUIDPipe({ version: 'all' }))
    subjectId: string,
  ) {
    return this.tutors.deleteOwnSubject(
      user.userId,
      subjectId,
    );
  }
}
