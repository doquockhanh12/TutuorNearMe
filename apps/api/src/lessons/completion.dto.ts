import { ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsIn,IsInt,IsOptional,IsString,IsUUID,Length,Max,Min } from 'class-validator';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';
import { PageQueryDto } from '../common/read-api.js';
export class CompletionSubmitDto extends FinanceOperationDto {
 @IsString() @Length(20,5000) report!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsUUID('4',{each:true}) evidenceIds!:string[];
}
export class CompletionReviewDto extends FinanceOperationDto {
 @IsIn(['approve','dispute']) decision!:'approve'|'dispute';
 @IsString() @Length(10,2000) assessment!:string;
 @IsOptional() @IsInt() @Min(1) @Max(5) rating?:number;
}
export class DisputeEvidenceDto extends FinanceOperationDto { @IsUUID('4') evidenceId!:string; }
export class CreateLessonDisputeDto extends FinanceOperationDto { @IsString() @Length(10,2000) reason!:string; }
export class DisputeResolveDto extends FinanceOperationDto {
 @IsIn(['release','refund']) outcome!:'release'|'refund';
 @IsString() @Length(10,2000) reason!:string;
}
export class DisputesQueryDto extends PageQueryDto { @IsOptional() @IsIn(['open','release','refund']) status?:string; }
