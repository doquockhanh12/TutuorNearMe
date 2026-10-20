import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsBoolean, IsIn, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AppealEvidenceDto } from './appeal-evidence.dto.js';

export class CreateAppealDto {
  @IsUUID('4') operationId!: string;
  @IsUUID() issueId!: string;
  @IsIn(['wrongful', 'misunderstanding', 'exceptional', 'other']) reason!: string;
  @IsString() @Length(20, 10000) content!: string;
  @IsBoolean() @Equals(true) truthful!: true;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => AppealEvidenceDto) evidence!: AppealEvidenceDto[];
}
