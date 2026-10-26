import { IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
export class CreateReviewDto {
  @IsUUID('4') operationId!: string;
  @IsInt() @Min(1) @Max(10) rating!: number;
  @IsOptional() @IsString() @MaxLength(2000) @Matches(/\S/u) comment?: string;
}
