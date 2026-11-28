
import { Type } from 'class-transformer';
import { Equals, IsIn, IsObject, IsString, IsUUID, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class LearnerStudentProfileDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  fullName!: string;

  @IsIn(['adult', 'minor'])
  ageCategory!: 'adult' | 'minor';

  @IsIn(['enrolled', 'not_enrolled'])
  schoolAttendance!: 'enrolled' | 'not_enrolled';

  @ValidateIf((input, value) => input.schoolAttendance === 'enrolled' || value !== undefined)
  @IsUUID()
  educationLevelId?: string;

  @ValidateIf((input, value) => input.schoolAttendance === 'enrolled' || value !== undefined)
  @IsUUID()
  schoolId?: string;

  @Equals(true)
  authorizedToEnroll!: true;

  @Equals(true)
  voluntaryParticipation!: true;

  @ValidateIf((input, value) => input.ageCategory === 'minor' || value !== undefined)
  @Equals(true)
  guardianConsent?: true;
}

export class UpdateLearnerProfileDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['learner', 'parent'])
  accountType?: 'learner' | 'parent';

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  displayName?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  addressLine?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsObject()
  @ValidateNested()
  @Type(() => LearnerStudentProfileDto)
  studentProfile?: LearnerStudentProfileDto | null;
}
