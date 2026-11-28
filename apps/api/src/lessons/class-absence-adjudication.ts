import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Header,
  HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { databaseErrorCode } from '../common/database-error.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';

export class DecideClassAbsenceDto {
  @IsUUID('4') operationId!: string;
  @IsIn(['learner', 'tutor']) subjectRole!: 'learner' | 'tutor';
  @IsIn(['verified_absence', 'not_verified', 'force_majeure'])
  decision!: 'verified_absence' | 'not_verified' | 'force_majeure';
  @IsInt() @Min(0) @Max(999999999) expectedRevision!: number;
  @IsString() @Length(10, 2000) reason!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true })
  evidenceIds!: string[];
}

@Injectable()
export class ClassAbsenceAdjudicationService {
  constructor(private readonly prisma: PrismaService) {}

  async decide(actor: AuthPrincipal, lessonId: string, input: DecideClassAbsenceDto) {
    if (actor.role !== 'admin') throw new ForbiddenException('Administrator required');
    const { operationId, ...body } = input;
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        await tx.$queryRaw`
          SELECT u.id FROM public.users u WHERE u.id=${actor.userId}::uuid OR u.id IN (
            SELECT l.learner_id FROM public.lessons l WHERE l.id=${lessonId}::uuid
            UNION
            SELECT t.user_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.id=${lessonId}::uuid
          ) ORDER BY u.id FOR UPDATE OF u`;
        const activeAdmin = async () => {
          const [session] = await tx.$queryRaw<Array<{ allowed: boolean }>>`SELECT EXISTS(
            SELECT 1 FROM tnm_private.auth_v5_session_lookup(${actor.sessionId}::uuid) s
            JOIN public.users u ON u.id=s.account_id
            WHERE u.id=${actor.userId}::uuid AND u.status='active' AND u.role='admin'
              AND s.role='admin' AND s.expires_at>clock_timestamp()) AS allowed`;
          if (!session?.allowed) throw new ForbiddenException('Administrator required');
        };
        const receiptInput = { ...body, operationId, lessonId, action: 'class.absence.adjudicate' };
        return withMutationReceipt(tx, { userId: actor.userId, kind: 'lesson.workflow', input: receiptInput }, activeAdmin, async () => {
          const [row] = await tx.$queryRaw<Array<{ data: object }>>`
            SELECT tnm_private.adjudicate_class_absence(
              ${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,${JSON.stringify(body)}::jsonb) AS data`;
          return row.data;
        });
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      switch (databaseErrorCode(error)) {
        case 'TF001': throw new BadRequestException('An evidence-backed absence decision is required');
        case 'TF002': throw new ForbiddenException('Administrator required');
        case 'TF003': throw new NotFoundException('Lesson not found');
        case 'TF004': throw new ConflictException('Absence adjudication is closed or has changed');
        default: throw error;
      }
    }
  }
}

@Controller('admin/lessons')
@Roles('admin')
export class ClassAbsenceAdjudicationController {
  constructor(private readonly service: ClassAbsenceAdjudicationService) {}

  @Post(':lessonId/absence-decisions') @HttpCode(200)
  @Header('Cache-Control', 'private, no-store') @Throttle({ default: { limit: 20, ttl: 60000 } })
  decide(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Body() input: DecideClassAbsenceDto, @Query() _query: NoQueryDto) {
    return this.service.decide(actor, lessonId, input);
  }
}
