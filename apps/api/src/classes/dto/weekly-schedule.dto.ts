import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsTimeZone, Matches, Max, Min, ValidateNested } from 'class-validator';

export class WeeklySlotDto {
  @IsInt() @Min(1) @Max(7) weekday!: number;
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/) startsAt!: string;
}

export class WeeklyScheduleDto {
  @IsTimeZone() timezone!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(21)
  @ValidateNested({ each: true }) @Type(() => WeeklySlotDto) slots!: WeeklySlotDto[];
}
