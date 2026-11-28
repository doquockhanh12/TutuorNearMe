import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export const schoolGroups = [
  { id: 'PRIMARY', name: 'Tiểu học', isSelectable: false },
  { id: 'LOWER_SECONDARY', name: 'Trung học cơ sở', isSelectable: false },
  { id: 'UPPER_SECONDARY', name: 'Trung học phổ thông', isSelectable: false },
  { id: 'UNIVERSITY', name: 'Đại học', isSelectable: false },
  { id: 'COLLEGE', name: 'Cao đẳng', isSelectable: false },
] as const;

export type SchoolLevel = (typeof schoolGroups)[number]['id'];

export const schoolLevels = schoolGroups.map(group => group.id);
const integer = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class SchoolCatalogQueryDto {
  @Transform(integer)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;

  @Transform(integer)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(schoolLevels)
  group?: SchoolLevel;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  administrativeArea?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  q?: string;
}
