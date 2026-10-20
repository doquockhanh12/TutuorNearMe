import { Type } from 'class-transformer';
import { WeeklyScheduleDto } from './dto/weekly-schedule.dto.js';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class ClassSlotDto {
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt!: string;
}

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
  @ValidateIf((_object, value) => value !== undefined) @IsIn(['draft', 'active']) status?: 'draft' | 'active';
}

export class CreateClassDto {
  @ValidateIf((_object, value) => value !== undefined) @ValidateNested() @Type(() => WeeklyScheduleDto)
  schedule?: WeeklyScheduleDto;
  @IsUUID('4') operationId!: string;
  @IsUUID('all') disciplineId!: string;
  @IsString() @MinLength(2) @MaxLength(180) @Matches(/\S/u) title!: string;
  @IsString() @MinLength(2) @MaxLength(5000) @Matches(/\S/u) learningGoal!: string;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) feePerSessionMinor!: string;
  @IsInt() @Min(15) @Max(480) sessionMinutes!: number;
  @IsIn(['online', 'in_person']) format!: string;
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMaxSize(30) @ArrayUnique()
  @IsUUID('all', { each: true }) educationLevelIds?: string[];
  @IsOptional() @IsUUID('all') addressId?: string;
  @ValidateIf((object, value) => value !== undefined || object.schedule === undefined) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => ClassSlotDto) slots!: ClassSlotDto[];
}

export class ApplyToClassDto {
  @IsUUID('4') operationId!: string;
  @IsOptional() @IsUUID('all') offeringId?: string;
  @IsOptional() @IsString() @MaxLength(5000) coverNote?: string;
}

export class CreateClassRequestDto {
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(21) @ArrayUnique()
  @IsUUID('all', { each: true }) scheduleSlotIds?: string[];
  @IsUUID('4') operationId!: string;
  @IsUUID('all') offeringId!: string;
  @ValidateIf((object, value) => value !== undefined || object.scheduleSlotIds === undefined) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique()
  @IsUUID('all', { each: true }) availabilitySlotIds!: string[];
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
  @IsUUID('all', { each: true }) availabilitySlotIds?: string[];
  @IsIn(['online', 'in_person']) format!: string;
  @IsOptional() @IsUUID('all') addressId?: string;
}

export class AcceptClassDto {}
