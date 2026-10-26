import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, IsUUID, Length, Min } from 'class-validator';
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

export class NoShowDecisionDto extends AttendanceAppealDto {
  @IsIn(['verified', 'rejected']) decision!: 'verified' | 'rejected';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds!: string[];
  @IsInt() @Min(0) expectedRevision!: number;
}
