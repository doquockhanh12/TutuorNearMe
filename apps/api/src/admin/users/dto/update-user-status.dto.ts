import {
  IsIn,
  IsString,
  MinLength,
  MaxLength,
  IsNotEmpty,
  IsOptional, IsUUID,
} from 'class-validator';

export class UpdateUserStatusDto {
  @IsOptional() @IsUUID('4') operationId?: string;
  @IsIn(['active', 'suspended'])
  status!: 'active' | 'suspended';

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  @IsNotEmpty()
  reason!: string;
}
