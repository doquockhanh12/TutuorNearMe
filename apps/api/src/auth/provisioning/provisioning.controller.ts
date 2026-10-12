import { Body, Controller, Header, HttpCode, HttpStatus, Post, Req, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { Provisioning } from './provisioning.decorator.js';
import { ProvisioningService } from './provisioning.service.js';
import type { ProvisioningRequest } from './provisioning.types.js';
import { RegisterDto } from './register.dto.js';

@Controller('auth/register')
@Provisioning()
export class ProvisioningController {
  constructor(private readonly provisioning: ProvisioningService) {}

  @Header('Cache-Control', 'private, no-store')
  @Post('learner')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  registerLearner(@Body() input: RegisterDto, @Req() request: ProvisioningRequest) {
    if (!request.provisioningAuth) throw new UnauthorizedException('Authentication required');
    return this.provisioning.register('learner', input, request.provisioningAuth);
  }

  @Header('Cache-Control', 'private, no-store')
  @Post('tutor')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  registerTutor(@Body() input: RegisterDto, @Req() request: ProvisioningRequest) {
    if (!request.provisioningAuth) throw new UnauthorizedException('Authentication required');
    return this.provisioning.register('tutor', input, request.provisioningAuth);
  }
}
