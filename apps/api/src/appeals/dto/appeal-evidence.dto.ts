import { IsNotEmpty, IsString, IsUrl } from 'class-validator';

export class AppealEvidenceDto {
  @IsString() @IsNotEmpty() description!: string;
  @IsString() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) url!: string;
}
