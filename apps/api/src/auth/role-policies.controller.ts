import {
  Body, ConflictException, Controller, ForbiddenException, Get, Header, HttpCode, Post, Query,
} from '@nestjs/common';
import { Equals, IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';
import { databaseErrorCode } from '../common/database-error.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockScopedSession } from './auth-scope.js';
import { Roles } from './roles.decorator.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

class AcceptRolePolicyDto {
  @IsUUID('4') operationId!: string;
  @IsIn(['terms_and_policy', 'role_commitment']) kind!: 'terms_and_policy' | 'role_commitment';
  @IsString() @Length(1, 120) @Matches(/^\S(?:.*\S)?$/u) version!: string;
  @Matches(/^[a-f0-9]{64}$/u) contentHash!: string;
  @Equals(true) accepted!: true;
}

@Controller('auth/role-policies')
@Roles('learner', 'tutor')
export class RolePoliciesController {
  constructor(private readonly prisma: PrismaService) {}

  private async run(actor: AuthPrincipal, acceptance?: AcceptRolePolicyDto) {
    if (!actor.context) throw new ForbiddenException('Role policy context denied');
    try {
      return await this.prisma.$transaction(async tx => {
        await lockScopedSession(tx, actor.userId);
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        const rows = acceptance
          ? await tx.$queryRaw<Array<{ value: object }>>`
            SELECT tnm_private.accept_role_policy(
              ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${actor.context}::uuid,
              ${acceptance.kind}::text, ${acceptance.version}::text, ${acceptance.contentHash}::text,
              ${acceptance.operationId}::uuid, ${acceptance.accepted}::boolean) AS value`
          : await tx.$queryRaw<Array<{ value: object }>>`
            SELECT tnm_private.current_role_policies(
              ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${actor.context}::uuid) AS value`;
        return rows[0].value;
      });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case '42501': throw new ForbiddenException('Role policy context denied');
        case 'TP001': throw new ConflictException({code:'ROLE_POLICY_ACCEPTANCE_CONFLICT',message:'This policy acceptance conflicts with an existing receipt'});
        case 'TP002': throw new ConflictException({code:'ROLE_POLICY_VERSION_CHANGED',message:'Read the current policy version before accepting'});
        default: throw error;
      }
    }
  }

  @Get() @Header('Cache-Control', 'private, no-store')
  current(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.run(actor);
  }

  @Post('acceptances') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  accept(@CurrentUser() actor: AuthPrincipal, @Body() body: AcceptRolePolicyDto, @Query() _query: NoQueryDto) {
    return this.run(actor, body);
  }
}
