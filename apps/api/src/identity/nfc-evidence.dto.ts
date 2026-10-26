import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBase64, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';

export class NfcDataGroupDto {
  @ApiProperty({ enum: [1, 2, 14, 15] }) @IsInt() @IsIn([1, 2, 14, 15])
  number!: number;
  @ApiProperty({ format: 'byte', maxLength: 6000000 }) @IsBase64() @IsString() @MaxLength(6000000)
  data!: string;
}
export class NfcActiveAuthenticationDto {
  @ApiProperty({ description: 'Actual chip signature over the server-issued AA challenge, never an SDK PASS flag', format: 'byte' })
  @IsString() @IsBase64() @MaxLength(4096)
  signature!: string;
}
export class CompleteNfcDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') verificationId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') operationId!: string;
  @ApiProperty({ description: 'Echo of the session challenge; not proof that the chip signed it' })
  @IsString() @Matches(/^[a-f0-9]{16}$/) @Length(16, 16) challenge!: string;
  @ApiProperty({ description: 'Raw EF.SOD (CMS SignedData, optionally wrapped in tag 77)', format: 'byte' })
  @IsString() @IsBase64() @MaxLength(700000) sod!: string;
  @ApiProperty({ type: [NfcDataGroupDto] })
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(4) @ArrayUnique((group: NfcDataGroupDto) => group.number)
  @ValidateNested({ each: true }) @Type(() => NfcDataGroupDto)
  dataGroups!: NfcDataGroupDto[];
  @ApiPropertyOptional({ type: NfcActiveAuthenticationDto })
  @IsOptional() @ValidateNested() @Type(() => NfcActiveAuthenticationDto)
  activeAuthentication?: NfcActiveAuthenticationDto;
}
