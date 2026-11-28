import { ArrayMaxSize, ArrayMinSize, ArrayUnique, Equals, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AppealEvidenceDto } from './appeal-evidence.dto.js';

export class AppealResponseDto {
  @IsUUID('4') operationId!: string;
  @IsString() @Length(20, 10000) content!: string;
  @IsBoolean() @Equals(true) truthful!: true;
  @ValidateIf(input => input.canonicalAction === undefined)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => AppealEvidenceDto) evidence?: AppealEvidenceDto[];
  @IsOptional() @IsIn(['respond','reconsider']) canonicalAction?: 'respond' | 'reconsider';
  @ValidateIf(input => input.canonicalAction !== undefined || input.expectedRevision !== undefined)
  @IsInt() @Min(1) @Max(2147483647) expectedRevision?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds?: string[];
}
