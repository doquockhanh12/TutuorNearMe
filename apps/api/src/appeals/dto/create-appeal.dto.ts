import { ArrayMaxSize, ArrayMinSize, ArrayUnique, Equals, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AppealEvidenceDto } from './appeal-evidence.dto.js';

export type IndependentClassAppealKind = 'learning_material' | 'financial_calculation';

export class CreateAppealDto {
  @IsUUID('4') operationId!: string;
  @IsUUID() issueId!: string;
  @IsIn(['wrongful', 'misunderstanding', 'exceptional', 'other']) reason!: string;
  @IsString() @Length(20, 10000) content!: string;
  @IsBoolean() @Equals(true) truthful!: true;
  @ValidateIf(input => input.kind === undefined)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => AppealEvidenceDto) evidence?: AppealEvidenceDto[];
  @IsOptional() @IsIn(['teaching_outcome', 'absence', 'attendance', 'termination', 'learning_material', 'financial_calculation'])
  kind?: 'teaching_outcome' | 'absence' | 'attendance' | 'termination' | IndependentClassAppealKind;
  @ValidateIf(input => input.kind === 'learning_material' || input.kind === 'financial_calculation' || input.sourceId !== undefined)
  @IsUUID() sourceId?: string;
  @ValidateIf(input => input.kind === 'absence' || input.subjectRole !== undefined)
  @IsIn(['learner', 'tutor']) subjectRole?: 'learner' | 'tutor';
  @ValidateIf(input => input.kind !== undefined || input.expectedRevision !== undefined)
  @IsInt() @Min(1) @Max(2147483647) expectedRevision?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true }) evidenceIds?: string[];
}
