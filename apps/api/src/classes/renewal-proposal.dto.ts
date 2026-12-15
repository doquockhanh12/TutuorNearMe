import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsISO8601, IsIn, IsOptional, IsString, IsUUID, Matches, ValidateNested } from 'class-validator';

export class RenewalSessionDto {
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/) startsAt!: string;
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/) endsAt!: string;
}

export class CreateRenewalProposalDto {
  @IsUUID('4') operationId!: string;
  @IsString() @Matches(/^[1-9]\d{0,7}$/) feePerSessionMinor!: string;
  @IsIn(['online','in_person']) format!: 'online' | 'in_person';
  @IsOptional() @IsUUID('all') addressId?: string;
  @IsArray() @ArrayMinSize(4) @ArrayMaxSize(84)
  @ValidateNested({ each:true }) @Type(() => RenewalSessionDto) sessions!: RenewalSessionDto[];
}

export class AcceptRenewalProposalDto {
  @IsUUID('4') operationId!: string;
  @IsOptional() @IsBoolean() addressConfirmed?: boolean;
}

export class RejectRenewalProposalDto {
  @IsUUID('4') operationId!: string;
}
