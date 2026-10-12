
import {
  IsISO8601,
  IsIn,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateTutorProfileDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  displayName?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(5000)
  bio?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(200)
  university?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(200)
  major?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(5000)
  teachingApproach?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @IsIn([45, 90])
  sessionMinutes?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'dateOfBirth must use YYYY-MM-DD',
  })
  @IsISO8601({ strict: true })
  dateOfBirth?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  addressLine?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  requestedLegalName?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  correctionReason?: string;
}
