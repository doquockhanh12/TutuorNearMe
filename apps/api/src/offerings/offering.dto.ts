import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class PatchOfferingDto {
  @ValidateIf((_object, value) => value !== undefined) @IsUUID('all') disciplineId?: string;
  @ValidateIf((_object, value) => value !== undefined) @IsString() @MinLength(2) @MaxLength(180) @Matches(/\S/u) title?: string;
  @ValidateIf((_object, value) => value !== undefined) @IsString() @MaxLength(5000) description?: string;
  @ValidateIf((_object, value) => value !== undefined) @IsInt() @Min(15) @Max(480) sessionMinutes?: number;
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @ArrayUnique()
  @IsIn(['online', 'in_person'], { each: true }) formats?: string[];
  @ValidateIf((_object, value) => value !== undefined) @IsArray() @ArrayMaxSize(30) @ArrayUnique()
  @IsUUID('all', { each: true }) educationLevelIds?: string[];
}
