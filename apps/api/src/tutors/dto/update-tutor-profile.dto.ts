import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsISO8601,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Max,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { UpdateTutorOccupationDto } from './update-tutor-occupation.dto.js';

export class UpdateTutorProfileDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateTutorOccupationDto)
  occupation?: UpdateTutorOccupationDto;

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayUnique((value: unknown) => typeof value === 'string' ? value.toLowerCase() : value)
  @IsUUID('all', { each: true })
  currentSchoolWorkplaceIds?: string[];

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsIn(['online', 'in_person'], { each: true })
  formats?: Array<'online' | 'in_person'>;

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique((value: unknown) => typeof value === 'string' ? value.toLowerCase() : value)
  @IsUUID('all', { each: true })
  educationLevelIds?: string[];

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  experienceMonths?: number;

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
  // Legacy profile metadata; offering and availability durations are independent.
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

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 2147483647, nullable: true,
    description: 'Travel radius in meters. Omit to retain the current value or send null to clear it.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  maxTravelDistanceMeters?: number | null;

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
