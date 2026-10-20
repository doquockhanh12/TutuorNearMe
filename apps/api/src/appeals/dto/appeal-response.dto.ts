import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsBoolean, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AppealEvidenceDto } from './appeal-evidence.dto.js';

export class AppealResponseDto {
  @IsUUID('4') operationId!: string;
  @IsString() @Length(20, 10000) content!: string;
  @IsBoolean() @Equals(true) truthful!: true;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => AppealEvidenceDto) evidence!: AppealEvidenceDto[];
}
