import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsIn, IsString, IsUUID, Length } from 'class-validator';
import { TutorDocumentOperationDto } from './tutor-document.dto.js';

export class CredentialPublicationDto extends TutorDocumentOperationDto {
  @IsBoolean() published!: boolean;
}
export class CredentialReviewAccessDto {
  @IsUUID('all') leaseToken!: string;
}
export class CredentialReviewDecisionDto extends TutorDocumentOperationDto {
  @IsUUID('all') leaseToken!: string;
  @IsIn(['approved', 'rejected']) decision!: 'approved' | 'rejected';
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(10, 500) reason!: string;
  @Equals(true) evidenceReviewed!: true;
}
