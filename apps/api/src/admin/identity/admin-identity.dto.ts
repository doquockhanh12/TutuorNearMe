import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsIn, IsString, IsUUID, Length } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class IdentityReviewClaimDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') operationId!: string;
}

export class IdentityReviewDecisionDto extends IdentityReviewClaimDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') expectedAssignmentId!: string;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @ApiProperty({ minLength: 10, maxLength: 500 }) @IsString() @Length(10, 500) reason!: string;

  @ApiProperty() @IsBoolean() evidenceReviewed!: boolean;
}

export class IdentityReviewApproveDto extends IdentityReviewDecisionDto {
  @ApiProperty({ enum: [true] }) @Equals(true) declare evidenceReviewed: boolean;
}

export class IdentityEvidenceQueryDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') expectedAssignmentId!: string;
}

export const identityEvidenceKinds = ['document_front', 'document_back', 'nfc_portrait', 'liveness_selfie'] as const;
export type IdentityEvidenceKind = typeof identityEvidenceKinds[number];

export class IdentityEvidenceParamsDto {
  @ApiProperty({ enum: identityEvidenceKinds }) @IsIn(identityEvidenceKinds) kind!: IdentityEvidenceKind;
}
