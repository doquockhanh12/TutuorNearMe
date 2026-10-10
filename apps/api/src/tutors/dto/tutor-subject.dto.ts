
import {
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';

export class CreateTutorSubjectDto {
  @IsUUID('all')
  subjectId!: string;

  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, {
    message:
      'feePerSessionMinor must be a positive integer string',
  })
  feePerSessionMinor!: string;
}

export class PatchTutorSubjectDto {
  @IsString()
  @Matches(/^[1-9]\d{0,18}$/, {
    message:
      'feePerSessionMinor must be a positive integer string',
  })
  feePerSessionMinor!: string;
}
