import { Transform } from 'class-transformer';
import { IntersectionType, PartialType, PickType } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, IsUrl, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { AdminDecisionDto } from '../admin/admin-query.dto.js';
import { SchoolCatalogQueryDto, schoolLevels, type SchoolLevel } from './school-catalog-query.dto.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class AdminSchoolCatalogQueryDto extends SchoolCatalogQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['active', 'archived'])
  status?: 'active' | 'archived';

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  schoolId?: string;
}

export class CreateSchoolCatalogDto extends AdminDecisionDto {
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trim)
  @Length(1, 80)
  schoolCode?: string | null;

  @Transform(trim)
  @Length(1, 250)
  schoolName!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsIn(schoolLevels, { each: true })
  schoolLevels!: SchoolLevel[];

  @IsIn(['PUBLIC', 'PRIVATE'])
  schoolType!: 'PUBLIC' | 'PRIVATE';

  @Transform(trim)
  @Length(1, 160)
  administrativeArea!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 2048)
  @IsUrl({ protocols: ['https'], require_protocol: true, disallow_auth: true })
  sourceRef!: string;
}

class SchoolCatalogRevisionDto extends AdminDecisionDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedRevision!: number;
}

export class EditSchoolCatalogDto extends IntersectionType(SchoolCatalogRevisionDto, PartialType(PickType(CreateSchoolCatalogDto,
  ['schoolCode', 'schoolName', 'schoolLevels', 'schoolType', 'administrativeArea', 'sourceRef']), { skipNullProperties: false })) {}

export class ArchiveSchoolCatalogDto extends IntersectionType(SchoolCatalogRevisionDto,
  PartialType(PickType(CreateSchoolCatalogDto, ['sourceRef']), { skipNullProperties: false })) {
  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  successorId?: string;
}
