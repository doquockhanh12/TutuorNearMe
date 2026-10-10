
import {
  IsISO8601,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateTutorProfileDto {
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
