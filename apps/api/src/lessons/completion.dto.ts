import { ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsBoolean,IsIn,IsInt,IsNumber,IsOptional,IsString,IsUUID,Length,Matches,Max,Min,ValidateIf } from 'class-validator';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';
import { PageQueryDto } from '../common/read-api.js';
export class AppealEvidenceQueryDto {
 @ValidateIf((_input,value)=>value!==undefined) @IsUUID() appealCaseId?:string;
}
export class EvidenceUploadIntentDto extends FinanceOperationDto {
 @ValidateIf((_input,value)=>value!==undefined) @IsUUID() appealCaseId?:string;
}
export class CompletionSubmitDto extends FinanceOperationDto {
 @IsString() @Length(20,5000) report!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds!:string[];
}
export class CompletionReviewDto extends FinanceOperationDto {
 @IsIn(['approve','decline','dispute']) decision!:'approve'|'decline'|'dispute';
 @IsString() @Length(10,2000) assessment!:string;
 @IsOptional() @IsInt() @Min(1) @Max(10) rating?:number;
 @ValidateIf((_input,value)=>value!==undefined) @IsInt() @Min(1) @Max(2147483647) expectedRevision?:number;
 @ValidateIf((_input,value)=>value!==undefined) @IsBoolean() tutorOnTime?:boolean;
 @ValidateIf((_input,value)=>value!==undefined) @IsBoolean() tutorTaughtFullDuration?:boolean;
 @ValidateIf(input=>input.decision==='dispute'||input.evidenceIds!==undefined)
 @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds?:string[];
}
export class AttendanceCaptureIntentDto extends FinanceOperationDto {
 @IsIn(['check_in','check_out']) eventType!:'check_in'|'check_out';
 @ValidateIf((_input,value)=>value!==undefined) @IsString() @Length(64,64) @Matches(/^[0-9a-f]{64}$/u) groupRevision?:string;
}
export class LessonAttendanceDto extends FinanceOperationDto {
 @IsUUID('4') captureId!:string;
 @IsUUID('4') captureNonce!:string;
}
export class AttendanceGpsDto extends LessonAttendanceDto {
 @IsIn(['measured','timeout','unavailable','permission_denied']) outcome!:'measured'|'timeout'|'unavailable'|'permission_denied';
 @ValidateIf(o=>o.outcome==='measured'||o.latitude!==undefined) @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-90) @Max(90) latitude?:number;
 @ValidateIf(o=>o.outcome==='measured'||o.longitude!==undefined) @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-180) @Max(180) longitude?:number;
 @ValidateIf(o=>o.outcome==='measured'||o.accuracyM!==undefined) @IsNumber({allowNaN:false,allowInfinity:false}) @Min(0.01) @Max(9999999.99) accuracyM?:number;
}
export class AttendanceEvidenceQueryDto {
 @IsOptional() @IsIn(['original','watermark']) variant:'original'|'watermark'='watermark';
}
export class DisputeEvidenceDto extends FinanceOperationDto {
 @ValidateIf(input=>input.action===undefined||input.evidenceId!==undefined) @IsUUID('4') evidenceId?:string;
 @ValidateIf((_input,value)=>value!==undefined) @IsIn(['respond','reconsider']) action?:'respond'|'reconsider';
 @ValidateIf(input=>input.action!==undefined||input.expectedRevision!==undefined)
 @IsInt() @Min(1) @Max(2147483647) expectedRevision?:number;
 @ValidateIf(input=>input.action!==undefined||input.reason!==undefined) @IsString() @Length(10,2000) reason?:string;
 @ValidateIf((_input,value)=>value!==undefined)
 @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds?:string[];
}
export class CreateLessonDisputeDto extends FinanceOperationDto {
 @IsString() @Length(10,2000) reason!:string;
 @ValidateIf((_input,value)=>value!==undefined) @IsInt() @Min(1) @Max(2147483647) expectedRevision?:number;
 @ValidateIf((_input,value)=>value!==undefined)
 @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds?:string[];
}
export class DisputeResolveDto extends FinanceOperationDto {
 @ValidateIf(input=>!input.action||['initial','final'].includes(input.action)||input.outcome!==undefined)
 @IsIn(['release','refund','verified_absence','not_verified','force_majeure','verified','rejected','termination_exempt','termination_chargeable',
   'material_qualified','material_not_qualified','ledger_reconcile','ledger_no_discrepancy'])
 outcome?:'release'|'refund'|'verified_absence'|'not_verified'|'force_majeure'|'verified'|'rejected'|'termination_exempt'|'termination_chargeable'
   |'material_qualified'|'material_not_qualified'|'ledger_reconcile'|'ledger_no_discrepancy';
 @ValidateIf(input=>input.action!=='assign'||input.reason!==undefined) @IsString() @Length(10,2000) reason?:string;
 @ValidateIf((_input,value)=>value!==undefined) @IsIn(['assign','initial','review_reconsideration','final'])
 action?:'assign'|'initial'|'review_reconsideration'|'final';
 @ValidateIf(input=>input.action!==undefined||input.expectedRevision!==undefined)
 @IsInt() @Min(1) @Max(2147483647) expectedRevision?:number;
 @ValidateIf(input=>input.action==='review_reconsideration'||input.submissionId!==undefined) @IsUUID() submissionId?:string;
 @ValidateIf(input=>input.action==='review_reconsideration'||input.accepted!==undefined) @IsBoolean() accepted?:boolean;
 @ValidateIf((_input,value)=>value!==undefined)
 @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds?:string[];
}
export class DisputesQueryDto extends PageQueryDto { @IsOptional() @IsIn(['open','release','refund','resolved']) status?:string; }
