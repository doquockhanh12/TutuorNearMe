
import { IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class UpdateLearnerProfileDto {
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
}
