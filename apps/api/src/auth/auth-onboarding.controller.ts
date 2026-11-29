import { Body, ConflictException, Controller, ForbiddenException, Header, HttpCode, Post, Query } from '@nestjs/common';
import { databaseErrorCode } from '../common/database-error.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockScopedSession } from './auth-scope.js';
import { Roles } from './roles.decorator.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

@Controller('auth/onboarding')
@Roles('learner', 'tutor')
export class AuthOnboardingController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('activate') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async activate(@CurrentUser() actor: AuthPrincipal, @Body() _body: NoQueryDto, @Query() _query: NoQueryDto) {
    const denied = () => new ForbiddenException({
      code: 'AUTH_ONBOARDING_SCOPE', message: 'An onboarding session is required',
    });
    if (!actor.context || actor.accessScope !== 'onboarding') throw denied();
    try {
      await this.prisma.$transaction(async tx => {
        await lockScopedSession(tx, actor.userId);
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        await tx.$queryRaw`SELECT tnm_private.auth_v5_activate_role(
          ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${actor.context}::uuid)::text`;
      });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case '42501': throw denied();
        case 'TA428': throw new ConflictException({
          code: 'AUTH_ONBOARDING_INCOMPLETE',
          message: 'Verify adult identity, complete the role declaration and accept both current documents',
        });
        case '55P03': throw new ConflictException({
          code: 'AUTH_ONBOARDING_RETRY',
          message: 'Identity evidence or onboarding requirements are being updated. Retry activation shortly.',
        });
        default: throw error;
      }
    }
    return { status: 'active', reloginRequired: true };
  }
}
