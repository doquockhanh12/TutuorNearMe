import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class ClassSlotDto {
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt!: string;
}

export class CreateOfferingDto {
  @IsUUID('4') operationId!: string;
  @IsUUID('all') disciplineId!: string;
  @IsString() @MinLength(2) @MaxLength(180) title!: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) feePerSessionMinor!: string;
  @IsInt() @Min(15) @Max(480) sessionMinutes!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @ArrayUnique()
  @IsIn(['online', 'in_person'], { each: true }) formats!: string[];
}

export class CreateClassDto {
  @IsUUID('4') operationId!: string;
  @IsUUID('all') disciplineId!: string;
  @IsString() @MinLength(2) @MaxLength(180) title!: string;
  @IsString() @MinLength(2) @MaxLength(5000) learningGoal!: string;
  @IsString() @Matches(/^[1-9]\d{0,18}$/) feePerSessionMinor!: string;
  @IsInt() @Min(15) @Max(480) sessionMinutes!: number;
  @IsIn(['online', 'in_person']) format!: string;
  @IsOptional() @IsUUID('all') addressId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => ClassSlotDto) slots!: ClassSlotDto[];
}

export class ApplyToClassDto {
  @IsOptional() @IsUUID('all') offeringId?: string;
  @IsOptional() @IsString() @MaxLength(5000) coverNote?: string;
}

export class CreateClassRequestDto {
  @IsUUID('4') operationId!: string;
  @IsUUID('all') offeringId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique()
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
