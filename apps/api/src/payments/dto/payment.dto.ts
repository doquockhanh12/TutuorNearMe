import { IsBoolean,IsIn,IsOptional,IsString,IsUUID,Length,Matches,ValidateIf } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';
export class FinanceOperationDto { @IsUUID('4') operationId!:string; }
export class CreatePaymentDto extends FinanceOperationDto {
  @IsString() @Matches(/^[1-9]\d{0,7}$/) amountMinor!:string;
  @IsIn(['VND']) currency!:'VND';
}
export class CreatePayoutDto extends FinanceOperationDto {
  // Existing callers send whole VND. Only payout accepts an optional hundredth of a đồng.
  @IsString()
  @Matches(/^(?!0(?:\.0{1,2})?$)(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/)
  amountMinor!: string;

  @IsIn(['VND']) currency!: 'VND';

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  donateRemainder?: boolean;
}
export class HoldLessonDto extends FinanceOperationDto { @IsUUID() lessonId!:string; }
export class RefundDto extends FinanceOperationDto { @IsString() @Length(10,500) reason!:string; }
export class FinanceQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending','succeeded','failed','held','disputed','settled','refunded','paid','cancelled']) status?:string;
}
export class ProviderEventDto {
  @IsUUID('4') eventId!:string;
  @IsUUID() operationId!:string;
  @IsIn(['pending','succeeded','failed']) status!:'pending'|'succeeded'|'failed';
  @IsString() @Matches(/^[1-9]\d{0,7}$/) amountMinor!:string;
  @IsIn(['VND']) currency!:'VND';
}
