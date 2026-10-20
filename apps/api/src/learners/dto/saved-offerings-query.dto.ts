import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsOptional, IsUUID } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';

export class SavedOfferingsQueryDto extends PageQueryDto {
  @IsOptional() @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.split(',') : value)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ArrayUnique() @IsUUID('all', { each: true })
  offeringIds?: string[];
}
