import { IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { CompletionSubmitDto } from './completion.dto.js';

export class UpdateLessonNotesDto {
  @IsUUID('4') operationId!: string;
  @IsString() @MaxLength(5000) privateNote!: string;
  @IsString() @Matches(/^(?:0|[1-9]\d{0,18})$/) expectedRevision!: string;
}

export class CompleteLessonDto extends CompletionSubmitDto {}

export class UpdateLessonMeetingUrlDto {
  @IsUUID('4') operationId!: string;
  @IsString() @MaxLength(2048) meetingUrl!: string;
}
