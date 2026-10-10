
import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsNotEmpty,
  IsString,
  Matches,
} from 'class-validator';

const ISO_8601_WITH_TIMEZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;

export class GetTutorAvailabilityQueryDto {
  @IsString()
  @IsNotEmpty()
  @Matches(ISO_8601_WITH_TIMEZONE, {
    message:
      'from must be an ISO 8601 datetime with an explicit timezone',
  })
  @IsISO8601({ strict: true })
  from!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(ISO_8601_WITH_TIMEZONE, {
    message:
      'to must be an ISO 8601 datetime with an explicit timezone',
  })
  @IsISO8601({ strict: true })
  to!: string;
}
