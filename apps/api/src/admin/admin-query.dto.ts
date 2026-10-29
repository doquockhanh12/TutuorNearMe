import { IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class AdminSearchDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
export class AdminPaymentsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['created','pending','succeeded','failed','expired','refunded']) status?: string;
}
export class AdminTutorsQueryDto extends AdminSearchDto {
  @IsOptional() @IsIn(['pending','approved','rejected']) status?: string;
}
export class AdminIdentityQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending','verified','rejected','superseded']) status?: string;
}
export class AdminReportsQueryDto extends AdminSearchDto {
  @IsOptional() @IsIn(['new','in_progress','resolved','dismissed']) status?: string;
  @IsOptional() @IsIn(['low','normal','high','urgent']) priority?: string;
}
export class AdminTransactionsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending','posted','voided']) status?: string;
  @IsOptional() @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsIn(['deposit','escrow_hold','lesson_settlement','refund','cancellation_compensation','platform_fee','payout_hold','payout','payout_reversal','manual_adjustment']) type?: string;
}
export class AdminEscrowsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending_funding','held','partially_settled','settled','refunded','cancelled']) status?: string;
}
export class AdminPayoutsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending','approved','processing','paid','rejected','failed']) status?: string;
}
export class AdminDecisionDto {
  @IsUUID('4') operationId!: string;
  @IsString() @Length(10,500) reason!: string;
}
export class TutorDecisionDto extends AdminDecisionDto {
  @IsIn(['approved','rejected']) status!: 'approved' | 'rejected';
}
export class ReportDecisionDto extends AdminDecisionDto {
  @IsIn(['new','in_progress']) expectedStatus!: 'new' | 'in_progress';
  @IsIn(['in_progress','resolved','dismissed']) status!: 'in_progress' | 'resolved' | 'dismissed';
  @IsOptional() @IsUUID() assignedAdminId?: string;
}
