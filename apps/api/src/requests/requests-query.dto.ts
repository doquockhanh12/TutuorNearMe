import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class RequestsQueryDto extends PageQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(['completed', 'incomplete'])
  completion?: 'completed' | 'incomplete';

  @IsOptional()
  @IsIn(['pending', 'accepted', 'rejected', 'cancelled', 'schedule_conflict', 'expired'])
  status?: string;

  /** Completed requests and requests that ended before a schedule was confirmed. */
  @IsOptional()
  @IsIn(['closed'])
  statusGroup?: 'closed';

  @IsIn(['created_at', 'updated_at'])
  sort: 'created_at' | 'updated_at' = 'created_at';
}
