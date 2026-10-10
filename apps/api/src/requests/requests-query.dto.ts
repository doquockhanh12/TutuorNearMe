import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class RequestsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['pending', 'accepted', 'rejected', 'cancelled', 'schedule_conflict'])
  status?: string;

  @IsIn(['created_at', 'updated_at'])
  sort: 'created_at' | 'updated_at' = 'created_at';
}
