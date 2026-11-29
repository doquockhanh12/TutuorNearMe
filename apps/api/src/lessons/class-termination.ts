import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get,
  Header, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { assertScopedSession } from '../auth/auth-scope.js';
import { Roles } from '../auth/roles.decorator.js';
import { lockActiveActor } from '../common/active-actor.js';
import { databaseErrorCode } from '../common/database-error.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

class RequestTerminationDto {
  @IsUUID('4') operationId!: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason!: string;
  @ValidateIf((_input, value) => value !== undefined)
  @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceRefs?: string[];
}

class ConfirmTerminationDto {
  @IsUUID('4') operationId!: string;
  @IsInt() @Min(1) @Max(3) expectedRevision!: number;
}

class RespondTerminationDto extends ConfirmTerminationDto {
  @IsBoolean() agreed!: boolean;
}

class AuditTerminationDto {
  @IsUUID('4') operationId!: string;
  @IsBoolean() exempt!: boolean;
  @IsString() @MinLength(10) @MaxLength(2000) reason!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds?: string[];
}

class VerifyLegalTerminationDto {
  @IsUUID('4') operationId!: string;
  @IsString() @MinLength(1) @MaxLength(160) decisionReference!: string;
  @IsString() @MinLength(1) @MaxLength(300) issuingAuthority!: string;
  @IsString() @MinLength(10) @MaxLength(2000) legalBasis!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds!: string[];
}

type Mutation = 'request' | 'respond' | 'confirm';

@Injectable()
export class ClassTerminationService {
  constructor(private readonly prisma: PrismaService) {}

  private async call(tx: Prisma.TransactionClient, actor: AuthPrincipal, requestId: string, action: Mutation | 'read', body: object) {
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
    const [row] = await tx.$queryRaw<Array<{ data: object }>>`
      SELECT tnm_private.class_termination_command(
        ${actor.userId}::uuid,${requestId}::uuid,${actor.sessionId}::uuid,${action}::text,${JSON.stringify(body)}::jsonb) AS data`;
    return row.data;
  }

  private async run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.prisma.$transaction(work, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case 'CT001': throw new BadRequestException('Invalid class termination input');
        case 'CT002': throw new ForbiddenException('Class termination access denied');
        case 'CT004': throw new NotFoundException('Class or termination not found');
        case 'CT006': throw new ConflictException('Class termination window is closed');
        case 'CT008': throw new ConflictException('Class termination state changed or is already pending');
        default: throw error;
      }
    }
  }

  read(actor: AuthPrincipal, requestId: string) {
    return this.run(async tx => {
      await assertScopedSession(tx, actor.userId);
      return this.call(tx, actor, requestId, 'read', {});
    });
  }

  private adminMutation(actor: AuthPrincipal, requestId: string, action: 'audit' | 'legal',
    input: { operationId: string }, work: (tx: Prisma.TransactionClient) => Promise<object>) {
    const receipt = { userId: actor.userId, kind: 'lesson.workflow',
      input: { ...input, requestId, action: `class.termination.${action}` } };
    return this.run(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      await tx.$queryRaw`
        SELECT u.id FROM public.users u WHERE u.id IN (
          SELECT ${actor.userId}::uuid
          UNION
          SELECT r.learner_id FROM public.tutoring_requests r WHERE r.id=${requestId}::uuid
          UNION
          SELECT t.user_id FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
          WHERE r.id=${requestId}::uuid
        ) ORDER BY u.id FOR UPDATE OF u`;
      await lockActiveActor(tx, actor);
      const authorizeReplay = async () => {
        const [session] = await tx.$queryRaw<Array<{ allowed: boolean }>>`
          SELECT tnm_private.admin_actor_ready() AND EXISTS (
            SELECT 1 FROM tnm_private.auth_v5_session_lookup(${actor.sessionId}::uuid) a
            WHERE a.account_id=${actor.userId}::uuid AND a.role='admin' AND a.expires_at>clock_timestamp()
          ) AS allowed`;
        if (!session?.allowed) throw new ForbiddenException('Class termination audit access denied');
      };
      return withMutationReceipt(tx, receipt, authorizeReplay, () => work(tx));
    });
  }

  audit(actor: AuthPrincipal, requestId: string, input: AuditTerminationDto) {
    const { operationId, exempt, reason, evidenceIds = [] } = input;
    const normalized = { operationId, exempt, reason, evidenceIds };
    return this.adminMutation(actor, requestId, 'audit', normalized, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: object }>>`
        SELECT tnm_private.class_unilateral_termination_audit(
          ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${requestId}::uuid,
          ${exempt}, ${reason}, ${evidenceIds}::uuid[]
        ) AS data`;
      return row.data;
    });
  }

  verifyLegal(actor: AuthPrincipal, requestId: string, input: VerifyLegalTerminationDto) {
    const { decisionReference, issuingAuthority, legalBasis, evidenceIds } = input;
    return this.adminMutation(actor, requestId, 'legal', input, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: object }>>`
        SELECT tnm_private.verify_class_legal_termination(
          ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${requestId}::uuid,
          ${decisionReference}, ${issuingAuthority}, ${legalBasis}, ${evidenceIds}::uuid[]
        ) AS data`;
      return row.data;
    });
  }

  mutate<T extends { operationId: string }>(actor: AuthPrincipal, requestId: string, action: Mutation, input: T) {
    const { operationId, ...body } = input;
    const receipt = { userId: actor.userId, kind: 'lesson.workflow',
      input: { ...body, operationId, requestId, action: 'class.termination.' + action } };
    return this.run(async tx => {
      await tx.$queryRaw`
        SELECT u.id FROM public.users u WHERE u.id IN (
          SELECT r.learner_id FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id = r.tutor_id
          WHERE r.id=${requestId}::uuid AND ${actor.userId}::uuid IN (r.learner_id,t.user_id)
          UNION
          SELECT t.user_id FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id = r.tutor_id
          WHERE r.id=${requestId}::uuid AND ${actor.userId}::uuid IN (r.learner_id,t.user_id)
        ) ORDER BY u.id FOR UPDATE OF u`;
      await lockActiveActor(tx, actor);
      return withMutationReceipt(tx, receipt,
        async () => { await this.call(tx, actor, requestId, 'read', {}); },
        () => this.call(tx, actor, requestId, action, body));
    });
  }
}

@Controller('admin/requests/:requestId/termination')
@Roles('admin')
@Throttle({ default: { limit: 20, ttl: 60000 } })
export class ClassTerminationAuditController {
  constructor(private readonly service: ClassTerminationService) {}

  @Post('audit') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  audit(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: AuditTerminationDto, @Query() _query: NoQueryDto) {
    return this.service.audit(actor, requestId, input);
  }

  @Post('legal-decision') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  verifyLegal(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: VerifyLegalTerminationDto, @Query() _query: NoQueryDto) {
    return this.service.verifyLegal(actor, requestId, input);
  }
}

@Controller('requests/:requestId/termination')
@Roles('learner', 'tutor')
@Throttle({ default: { limit: 20, ttl: 60000 } })
export class ClassTerminationController {
  constructor(private readonly service: ClassTerminationService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  read(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) requestId: string, @Query() _query: NoQueryDto) {
    return this.service.read(actor, requestId);
  }

  @Post() @Header('Cache-Control', 'private, no-store')
  request(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: RequestTerminationDto, @Query() _query: NoQueryDto) {
    return this.service.mutate(actor, requestId, 'request', input);
  }

  @Post('respond') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  respond(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: RespondTerminationDto, @Query() _query: NoQueryDto) {
    return this.service.mutate(actor, requestId, 'respond', input);
  }

  @Post('confirm') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  confirm(@CurrentUser() actor: AuthPrincipal, @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: ConfirmTerminationDto, @Query() _query: NoQueryDto) {
    return this.service.mutate(actor, requestId, 'confirm', input);
  }
}
