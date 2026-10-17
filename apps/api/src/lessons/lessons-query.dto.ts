import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PageQueryDto } from '../common/read-api.js';

export class LessonsQueryDto extends PageQueryDto {
  @IsOptional() @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.split(',') : value)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique()
  @IsIn(['scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'], { each: true }) statuses?: string[];
  @IsOptional() @IsUUID('all') requestId?: string;
  @IsOptional() @IsUUID('all') relationshipId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['income']) summary?: string;
  @IsOptional()
  @IsIn(['scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'])
  status?: string;

  @IsIn(['starts_at', 'created_at'])
  sort: 'starts_at' | 'created_at' = 'starts_at';
}
