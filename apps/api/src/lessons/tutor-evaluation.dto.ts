import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';

export class AttendanceDecisionDto extends FinanceOperationDto {
  @IsIn(['verified', 'rejected']) decision!: 'verified' | 'rejected';
  @IsUUID('4') evidenceId!: string;
  @IsString() @Length(10, 2000) reason!: string;
  @IsInt() @Min(0) expectedRevision!: number;
}

export class AttendanceAppealDto extends FinanceOperationDto {
  @IsString() @Length(10, 2000) reason!: string;
}

export class AttendanceEventAppealDto extends AttendanceAppealDto {
  @IsOptional() @IsInt() @Min(1) expectedRevision?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds?: string[];
}

export class NoShowAppealDto extends AttendanceAppealDto {
  @IsInt() @Min(1) expectedRevision!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds!: string[];
}

export class NoShowDecisionDto extends AttendanceAppealDto {
  @IsIn(['verified', 'rejected']) decision!: 'verified' | 'rejected';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds!: string[];
  @IsInt() @Min(0) expectedRevision!: number;
}
