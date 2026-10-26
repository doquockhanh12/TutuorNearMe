import { Transform, Type } from 'class-transformer';
import { IsNumber, Min, Max } from 'class-validator';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';

const csv = ({ value }: { value: unknown }) => typeof value === 'string' ? value.split(',') : value;
export class ClassSearchQueryDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Transform(csv) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ArrayUnique() @IsUUID('all', { each: true }) disciplineIds?: string[];
  @IsOptional() @Transform(csv) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ArrayUnique() @IsUUID('all', { each: true }) educationLevelIds?: string[];
  @IsOptional() @IsIn(['online', 'in_person']) format?: string;
  @IsOptional() @Matches(/^(0|[1-9]\d{0,18})$/) minFee?: string;
  @IsOptional() @Matches(/^(0|[1-9]\d{0,18})$/) maxFee?: string;
  @IsOptional() @IsIn(['open', 'matched', 'closed', 'expired', 'cancelled']) status?: string;
  @IsOptional() @Transform(csv) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique()
  @IsIn(['open', 'matched', 'closed', 'expired', 'cancelled'], { each: true }) statuses?: string[];
  @IsOptional() @IsIn(['recent', 'price_desc', 'distance_asc']) sort?: string;
  @IsOptional() @Type(() => Number) @IsNumber({ allowInfinity: false, allowNaN: false }) @Min(0.1) @Max(200) maxDistanceKm?: number;
}
