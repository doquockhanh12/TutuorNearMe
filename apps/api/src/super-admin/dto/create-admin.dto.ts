import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateAdminDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(150)
  fullName!: string;

  // A one-time initial password. Never persist it to the application database,
  // audit trail, response body, or client storage.
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{12,128}$/s, {
    message: 'Password requires uppercase, lowercase, number and special character',
  })
  password!: string;
}
