import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class TutorVideoOperationDto {
  @IsUUID('4') operationId!: string;
}

export class TutorVideoUploadIntentDto extends TutorVideoOperationDto {
  @IsString() @MinLength(1) @MaxLength(200)
  // oxlint-disable-next-line no-control-regex -- Reject hidden controls and path separators.
  @Matches(/^[^\x00-\x1f\x7f/\\]+$/) fileName!: string;
  @IsIn(['video/mp4', 'video/webm', 'video/quicktime']) mimeType!: string;
  @IsInt() @Min(1) @Max(50_000_000) sizeBytes!: number;
  @IsOptional() @IsString() @MaxLength(200)
  // oxlint-disable-next-line no-control-regex -- Prevent hidden text in moderation metadata.
  @Matches(/^[^\x00-\x1f\x7f]*$/) title?: string;
  @IsOptional() @IsUUID('all') replacesVideoId?: string;
}

export class TutorVideoPublicationDto extends TutorVideoOperationDto {
  @IsBoolean() published!: boolean;
}

export class TutorVideoReviewLeaseDto {
  @IsUUID('all') leaseToken!: string;
}

export class TutorVideoReviewDto extends TutorVideoReviewLeaseDto {
  @IsUUID('4') operationId!: string;
  @IsIn(['approved', 'rejected']) decision!: 'approved' | 'rejected';
  @IsString() @MinLength(10) @MaxLength(1000) reason!: string;
}
