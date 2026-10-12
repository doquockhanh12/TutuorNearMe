import { IsIn, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';

export class TutorDiscoveryQueryDto extends PageQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('all')
  subjectId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('all')
  disciplineId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('all')
  educationLevelId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['online', 'in_person'])
  format?: 'online' | 'in_person';
}
