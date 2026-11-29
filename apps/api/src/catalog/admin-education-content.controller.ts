import {
  Body, ConflictException, Controller, Get, Header, NotFoundException, Param, ParseUUIDPipe, Patch, Query,
} from '@nestjs/common';
import { IsIn, IsInt, IsString, IsUrl, IsUUID, Length, Max, Min } from 'class-validator';
import { AdminDataService } from '../admin/admin-data.service.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { databaseErrorCode } from '../common/database-error.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';

const classifications = ['general_curriculum', 'arts', 'sports', 'life_skills', 'other_permitted'] as const;

class UpdateEducationContentDto {
  @IsUUID('4') operationId!: string;
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @IsIn(classifications) classification!: (typeof classifications)[number];
  @IsUrl({ protocols: ['https'], require_protocol: true }) sourceRef!: string;
  @IsString() @Length(10, 500) reason!: string;
}

@Controller('admin/catalog/education-content')
@Roles('admin')
export class AdminEducationContentController {
  constructor(private readonly admins: AdminDataService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Query() _query: NoQueryDto) {
    return this.admins.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: object[] }>>`
        SELECT tnm_private.admin_education_content_list(${actor.userId}::uuid) AS data`;
      return { data: row.data };
    });
  }

  @Patch(':disciplineId') @Header('Cache-Control','private, no-store')
  async update(@CurrentUser() actor: AuthPrincipal, @Param('disciplineId', new ParseUUIDPipe()) disciplineId: string,
    @Body() input: UpdateEducationContentDto, @Query() _query: NoQueryDto) {
    try {
      return await this.admins.mutate(actor, 'admin.catalog.education-content.update', disciplineId, input, async tx => {
        const [row] = await tx.$queryRaw<Array<{ data: object }>>`
          SELECT tnm_private.admin_education_content_update(${actor.userId}::uuid,${disciplineId}::uuid,
            ${input.expectedRevision}::int,${input.classification}::text,${input.sourceRef}::text,
            ${input.reason}::text,${input.operationId}::uuid) AS data`;
        return row.data;
      });
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'P0002') throw new NotFoundException('Discipline not found');
      if (code === '40001' || code === 'P2034') throw new ConflictException('Education classification revision changed');
      throw error;
    }
  }
}
