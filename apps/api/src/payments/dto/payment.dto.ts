import { IsIn,IsOptional,IsString,IsUUID,Length,Matches } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';
export class FinanceOperationDto { @IsUUID('4') operationId!:string; }
export class CreatePaymentDto extends FinanceOperationDto {
  @IsString() @Matches(/^[1-9]\d{0,7}$/) amountMinor!:string;
  @IsIn(['VND']) currency!:'VND';
}
export class CreateTopupDto extends FinanceOperationDto {
  @IsString() @Matches(/^[1-9]\d{0,15}$/) amountMinor!:string;
  @IsIn(['VND']) currency!:'VND';
}
export class HoldLessonDto extends FinanceOperationDto { @IsUUID() lessonId!:string; }
export class RefundDto extends FinanceOperationDto { @IsString() @Length(10,500) reason!:string; }
export class FinanceQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['created','pending','succeeded','failed','expired','held','disputed','settled','refunded','paid','cancelled']) status?:string;
}
export class ProviderEventDto {
  @IsUUID('4') eventId!:string;
  @IsUUID() operationId!:string;
  @IsIn(['pending','succeeded','failed']) status!:'pending'|'succeeded'|'failed';
  @IsString() @Matches(/^[1-9]\d{0,7}$/) amountMinor!:string;
  @IsIn(['VND']) currency!:'VND';
}
