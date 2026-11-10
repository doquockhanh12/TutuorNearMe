import { ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsIn,IsInt,IsNumber,IsOptional,IsString,IsUUID,Length,Max,Min,ValidateIf } from 'class-validator';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';
import { PageQueryDto } from '../common/read-api.js';
export class CompletionSubmitDto extends FinanceOperationDto {
 @IsString() @Length(20,5000) report!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds!:string[];
}
export class CompletionReviewDto extends FinanceOperationDto {
 @IsIn(['approve','dispute']) decision!:'approve'|'dispute';
 @IsString() @Length(10,2000) assessment!:string;
 @IsOptional() @IsInt() @Min(1) @Max(10) rating?:number;
}
export class AttendanceCaptureIntentDto extends FinanceOperationDto {
 @IsIn(['check_in','check_out']) eventType!:'check_in'|'check_out';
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
export class DisputeEvidenceDto extends FinanceOperationDto { @IsUUID('4') evidenceId!:string; }
export class CreateLessonDisputeDto extends FinanceOperationDto { @IsString() @Length(10,2000) reason!:string; }
export class DisputeResolveDto extends FinanceOperationDto {
 @IsIn(['release','refund']) outcome!:'release'|'refund';
 @IsString() @Length(10,2000) reason!:string;
}
export class DisputesQueryDto extends PageQueryDto { @IsOptional() @IsIn(['open','release','refund']) status?:string; }
