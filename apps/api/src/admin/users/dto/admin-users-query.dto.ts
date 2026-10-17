import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../../common/read-api.js';

export class AdminUsersQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['learner', 'tutor'])
  role?: 'learner' | 'tutor';

  @IsOptional()
  @IsIn(['active', 'suspended', 'disabled', 'deactivated'])
  status?: 'active' | 'suspended' | 'disabled' | 'deactivated';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}