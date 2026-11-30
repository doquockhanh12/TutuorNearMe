import { PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';

export class UpdateSystemSettingsDto {
  @IsInt() @Min(0) @Max(10000)
  platformFeeBps!: number;

  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
  revision!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(10, 500)
  reason!: string;
}

export class SuperAdminAuditQueryDto extends PickType(PageQueryDto, ['page', 'limit', 'from', 'to'] as const) {
  @IsOptional() @IsUUID()
  actorId?: string;

  @IsOptional() @IsIn(['learner', 'tutor', 'admin', 'super_admin', 'system'])
  actorRole?: 'learner' | 'tutor' | 'admin' | 'super_admin' | 'system';

  @IsOptional() @IsString() @Length(1, 100)
  action?: string;

  @IsOptional() @IsString() @Length(1, 80)
  entityType?: string;

  @IsOptional() @IsUUID()
  entityId?: string;
}
