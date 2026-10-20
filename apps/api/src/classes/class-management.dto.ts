import { Transform } from 'class-transformer';
import { Equals, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class LearnerFundingConsentDto {
  @IsUUID('4') operationId!: string;
  @Equals(true) paymentConsent!: true;
}

export class EditClassTextDto {
  @ValidateIf((_object, value: unknown) => value !== undefined) @Transform(trim) @IsString() @MinLength(2) @MaxLength(180) title?: string;
  @ValidateIf((_object, value: unknown) => value !== undefined) @Transform(trim) @IsString() @MinLength(2) @MaxLength(5000) learningGoal?: string;
}
