import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class TutorDocumentOperationDto {
  @IsUUID('4')
  operationId!: string;
}

export class TutorDocumentUploadIntentDto extends TutorDocumentOperationDto {
  // Legacy values remain accepted at transport boundaries; persistence uses one certificate category.
  @IsOptional()
  @IsIn(['student_card', 'degree', 'certificate', 'other'])
  documentType: 'student_card' | 'degree' | 'certificate' | 'other' = 'certificate';

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  // oxlint-disable-next-line no-control-regex -- Reject hidden controls and path separators in names.
  @Matches(/^[^\x00-\x1f\x7f/\\]+$/)
  fileName!: string;

  @IsIn(['application/pdf', 'image/png', 'image/jpeg'])
  mimeType!: string;

  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  sizeBytes!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  // oxlint-disable-next-line no-control-regex -- Issuer metadata must not contain hidden controls.
  @Matches(/^[^\x00-\x1f\x7f]*$/)
  issuer?: string;

  @IsOptional()
  @IsUUID('all')
  replacesDocumentId?: string;
}
