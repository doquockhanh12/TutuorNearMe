import { IsIn, IsInt, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { TutorDocumentOperationDto } from '../../tutors/dto/tutor-document.dto.js';

export class AvatarOperationDto extends TutorDocumentOperationDto {}

export class AvatarUploadIntentDto extends AvatarOperationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  // oxlint-disable-next-line no-control-regex -- Reject hidden controls and path separators.
  @Matches(/^[^\x00-\x1f\x7f/\\]+$/)
  fileName!: string;

  @IsIn(['image/png', 'image/jpeg'])
  mimeType!: 'image/png' | 'image/jpeg';

  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  sizeBytes!: number;
}
