import { Transform } from 'class-transformer';
import { IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';

export class ClassPostModerationDecisionDto {
  @IsUUID('4')
  operationId!: string;

  @IsIn(['approve', 'reject', 'flag'])
  action!: 'approve' | 'reject' | 'flag';

  @Matches(/^\d{1,20}$/)
  expectedRevision!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(10, 500)
  reason!: string;
}
