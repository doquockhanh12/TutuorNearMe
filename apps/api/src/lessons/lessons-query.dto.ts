import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class LessonsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'])
  status?: string;

  @IsIn(['starts_at', 'created_at'])
  sort: 'starts_at' | 'created_at' = 'starts_at';
}
