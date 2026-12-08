import { Type } from 'class-transformer';
import { LearnerStudentProfileDto } from '../learners/dto/update-learner-profile.dto.js';
import { WeeklyScheduleDto } from './dto/weekly-schedule.dto.js';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDefined, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class CreateOfferingDto {
  @ValidateIf((_object, value) => value !== undefined) @ValidateNested() @Type(() => WeeklyScheduleDto)
  schedule?: WeeklyScheduleDto;
  @IsUUID('4') operationId!: string;
  @IsUUID('all') disciplineId!: string;
  @IsString() @MinLength(2) @MaxLength(180) @Matches(/\S/u) title!: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) feePerSessionMinor!: string;
  @IsInt() @Min(15) @Max(480) sessionMinutes!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @ArrayUnique()
  @IsIn(['online', 'in_person'], { each: true }) formats!: string[];
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMaxSize(30) @ArrayUnique()
  @IsUUID('all', { each: true }) educationLevelIds?: string[];
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMaxSize(30) @ArrayUnique()
  @IsUUID('all', { each: true }) skillLevelIds?: string[];
  @ValidateIf((_object, value) => value !== undefined) @IsIn(['draft', 'active']) status?: 'draft' | 'active';
}

export class CreateClassDto {
  @IsDefined() @ValidateNested() @Type(() => WeeklyScheduleDto)
  schedule!: WeeklyScheduleDto;
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject() @ValidateNested() @Type(() => LearnerStudentProfileDto)
  studentDeclaration?: LearnerStudentProfileDto;
  @IsUUID('4') operationId!: string;
  @IsUUID('all') disciplineId!: string;
  @IsString() @MinLength(2) @MaxLength(180) @Matches(/\S/u) title!: string;
  @IsString() @MinLength(2) @MaxLength(5000) @Matches(/\S/u) learningGoal!: string;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) feePerSessionMinor!: string;
  @IsInt() @Min(15) @Max(480) sessionMinutes!: number;
  @IsIn(['online', 'in_person']) format!: string;
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMaxSize(1) @ArrayUnique()
  @IsUUID('all', { each: true }) educationLevelIds?: string[];
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMaxSize(1) @ArrayUnique()
  @IsUUID('all', { each: true }) skillLevelIds?: string[];
  @IsOptional() @IsUUID('all') addressId?: string;
}

export class ApplyToClassDto {
  @IsUUID('4') operationId!: string;
  @IsOptional() @IsUUID('all') offeringId?: string;
  @IsOptional() @IsString() @MaxLength(5000) coverNote?: string;
}

export class CreateClassRequestDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(21) @ArrayUnique()
  @IsUUID('all', { each: true }) scheduleSlotIds!: string[];
  @IsUUID('4') operationId!: string;
  @IsUUID('all') offeringId!: string;
  @IsIn(['online', 'in_person']) format!: string;
  @IsOptional() @IsUUID('all') addressId?: string;
  @IsOptional() @IsString() @MaxLength(5000) goal?: string;
}

// A commercial offer is a fixed-price invitation, not a price counteroffer.
export class CreateClassOfferDto {
  @IsUUID('4') operationId!: string;
  @IsUUID('all') sourceMessageId!: string;
  @IsOptional() @IsUUID('all') offeringId?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique()
  @IsUUID('all', { each: true }) scheduleSlotIds?: string[];
  @IsIn(['online', 'in_person']) format!: string;
  @IsOptional() @IsUUID('all') addressId?: string;
}

export class AcceptClassDto {
  @IsUUID('4') operationId!: string;
}
