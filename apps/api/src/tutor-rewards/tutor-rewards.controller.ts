import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiQuery, ApiServiceUnavailableResponse, PickType } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';
import { TutorRewardsService } from './tutor-rewards.service.js';

class TutorRewardsCourseDecisionDto extends FinanceOperationDto {
  @IsIn(['hold', 'cleared', 'ineligible'])
  state!: 'hold' | 'cleared' | 'ineligible';

  @IsString() @IsNotEmpty() @MaxLength(2000)
  reason!: string;

  @IsString() @IsNotEmpty() @MaxLength(250)
  evidence!: string;
}

class TutorRewardsPageDto extends PickType(PageQueryDto, ['page', 'limit'] as const) {}

@Controller('charity-fund')
export class CharityFundController {
  constructor(private readonly service: TutorRewardsService) {}

  @Get('balance') @Header('Cache-Control', 'private, no-store')
  @ApiServiceUnavailableResponse({ description: 'The charity-fund ledger is unavailable in this environment.' })
  balance(@Query() _query: NoQueryDto) {
    return this.service.fundBalance();
  }
}

@Controller('tutor/rewards') @Roles('tutor')
export class TutorRewardsController {
  constructor(private readonly service: TutorRewardsService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  status(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.service.status(actor);
  }

  @Get('cycles/:cycleId') @Header('Cache-Control', 'private, no-store')
  cycle(@CurrentUser() actor: AuthPrincipal, @Param('cycleId', ParseUUIDPipe) cycleId: string,
    @Query() _query: NoQueryDto) {
    return this.service.cycle(actor, cycleId);
  }
}

@Controller('admin/tutor-rewards') @Roles('admin')
export class AdminTutorRewardsController {
  constructor(private readonly service: TutorRewardsService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1, maximum: 10_000, default: 1 } })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } })
  queue(@CurrentUser() actor: AuthPrincipal, @Query() query: TutorRewardsPageDto) {
    return this.service.reviewQueue(actor, query.limit, (query.page - 1) * query.limit);
  }

  @Get('tutors/:tutorId') @Header('Cache-Control', 'private, no-store')
  status(@CurrentUser() actor: AuthPrincipal, @Param('tutorId', ParseUUIDPipe) tutorId: string,
    @Query() _query: NoQueryDto) {
    return this.service.adminStatus(actor, tutorId);
  }

  @Post('tutors/:tutorId/courses/:courseId/decisions') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  decide(@CurrentUser() actor: AuthPrincipal, @Param('tutorId', ParseUUIDPipe) tutorId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string, @Body() input: TutorRewardsCourseDecisionDto,
    @Query() _query: NoQueryDto) {
    return this.service.decideCourse(actor, tutorId, courseId, input);
  }
}
