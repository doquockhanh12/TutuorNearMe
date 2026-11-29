import { IsString, IsUUID, Matches } from 'class-validator';

export class OfferingReportDto {
  @IsUUID('4')
  operationId!: string;

  @IsString()
  @Matches(/^[1-9][0-9]{0,19}$/)
  expectedRevision!: string;
}
