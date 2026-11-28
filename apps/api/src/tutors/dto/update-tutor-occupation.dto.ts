import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';
import { tutorOccupationKinds, type TutorOccupationKind } from '../tutor-occupation.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class UpdateTutorOccupationDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(tutorOccupationKinds)
  kind?: TutorOccupationKind;

  @IsOptional()
  @IsUUID()
  schoolId?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  major?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  expertise?: string | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => Array.isArray(value)
    ? value.map(subject => typeof subject === 'string' ? subject.trim() : subject) : value)
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 120, { each: true })
  assignedSubjects?: string[] | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  occupationName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(250)
  workplaceName?: string | null;
}
