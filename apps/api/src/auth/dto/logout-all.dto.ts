import { IsUUID } from 'class-validator';

export class LogoutAllDto {
  @IsUUID()
  operationId!: string;
}
