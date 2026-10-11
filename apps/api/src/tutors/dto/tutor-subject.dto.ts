
import { IsUUID } from 'class-validator';

export class CreateTutorSubjectDto {
  @IsUUID('all')
  subjectId!: string;

}

// Kept for route compatibility; unknown fields (including tuition) are rejected.
export class PatchTutorSubjectDto {}
