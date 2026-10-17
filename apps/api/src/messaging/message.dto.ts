import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class CreateMessageDto {
  @IsUUID('4') operationId!: string;
  @IsString() @MaxLength(4000) @Matches(/\S/u) text!: string;
}

export class StartConversationDto {
  @IsUUID('4') operationId!: string;
  @IsUUID('all') counterpartyUserId!: string;
  @IsOptional() @IsUUID('all') classId?: string;
}

export class CreateInvitationDto {
  @IsUUID('4') operationId!: string;
  @IsOptional() @IsUUID('all') offeringId?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique()
  @IsUUID('all', { each: true }) availabilitySlotIds?: string[];
  @IsIn(['online', 'in_person']) format!: string;
  @IsOptional() @IsUUID('all') addressId?: string;
}
