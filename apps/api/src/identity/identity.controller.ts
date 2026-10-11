import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Query, ValidationPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsUUID } from 'class-validator';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { IdentityService } from './identity.service.js';

export class StartIdentityDto {
  @IsUUID('4')
  operationId!: string;
}
const strictInput = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

@Controller('identity/verification')
@Roles('learner', 'tutor')
export class IdentityController {
  constructor(private readonly identityService: IdentityService) {}

  @Post('start')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  startVerification(
    @CurrentUser() user: AuthPrincipal,
    @Body(strictInput) body: StartIdentityDto,
    @Query(strictInput) _query: NoQueryDto,
  ) {
    return this.identityService.startVerification(user.userId, body.operationId);
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  getVerificationStatus(@CurrentUser() user: AuthPrincipal, @Query(strictInput) _query: NoQueryDto) {
    return this.identityService.getVerificationStatus(user.userId);
  }
}