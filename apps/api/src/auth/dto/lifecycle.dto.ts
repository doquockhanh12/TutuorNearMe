import { IsEmail, IsString, Length, Matches, MaxLength, ValidateIf } from 'class-validator';

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class EmailTokenDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,256}$/)
  tokenHash!: string;
}

export class ResetPasswordDto {
  @ValidateIf((input: ResetPasswordDto) => input.tokenHash !== undefined || input.recoveryAccessToken === undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,256}$/)
  tokenHash?: string;

  @ValidateIf((input: ResetPasswordDto) => input.recoveryAccessToken !== undefined)
  @IsString()
  @MaxLength(8192)
  @Matches(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
  recoveryAccessToken?: string;

  @IsString()
  @Length(1, 1024)
  newPassword!: string;
}

export class ChangePasswordDto {
  @IsString()
  @Length(1, 1024)
  currentPassword!: string;

  @IsString()
  @Length(1, 1024)
  newPassword!: string;
}
