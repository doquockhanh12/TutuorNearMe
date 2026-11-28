import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';
export class OfferingListQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['draft', 'active', 'paused', 'archived']) status?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}
export class ApplicationListQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['submitted', 'selected', 'rejected', 'withdrawn', 'schedule_conflict', 'cancelled']) status?: string;
}
