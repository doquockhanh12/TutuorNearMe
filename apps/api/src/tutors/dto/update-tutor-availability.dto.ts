
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsISO8601,
  IsString,
  MaxLength,
  Matches,
  ValidateNested,
} from 'class-validator';

const ISO_DATETIME_WITH_TIMEZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;

const NON_NEGATIVE_REVISION = /^(0|[1-9]\d*)$/;

export class TutorAvailabilitySlotDto {
  @IsString()
  @Matches(ISO_DATETIME_WITH_TIMEZONE)
  @IsISO8601({ strict: true })
  startsAt!: string;

  @IsString()
  @Matches(ISO_DATETIME_WITH_TIMEZONE)
  @IsISO8601({ strict: true })
  endsAt!: string;
}

export class UpdateTutorAvailabilityDto {
  @IsString()
  @MaxLength(19)
  @Matches(NON_NEGATIVE_REVISION, {
    message: 'expectedRevision must be a non-negative integer string',
  })
  expectedRevision!: string;

  @IsString()
  @Matches(ISO_DATETIME_WITH_TIMEZONE)
  @IsISO8601({ strict: true })
  from!: string;

  @IsString()
  @Matches(ISO_DATETIME_WITH_TIMEZONE)
  @IsISO8601({ strict: true })
  to!: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TutorAvailabilitySlotDto)
  slots!: TutorAvailabilitySlotDto[];
}
