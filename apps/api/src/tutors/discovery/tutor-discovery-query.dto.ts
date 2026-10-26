import { Transform, Type } from 'class-transformer';
import { IsNumber, Min, Max } from 'class-validator';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';
import { PageQueryDto } from '../../common/read-api.js';

export const discoveryCategories = {
  all: [], toan: ['toán'], 'vat-ly': ['vật lý', 'vật lí', 'lý'],
  'hoa-hoc': ['hóa học', 'hoá học', 'hóa'], 'sinh-hoc': ['sinh học', 'sinh'],
  'ngu-van': ['ngữ văn', 'văn'], 'lich-su': ['lịch sử', 'sử'], 'dia-ly': ['địa lý', 'địa lí', 'địa'],
  'tin-hoc': ['tin học', 'lập trình python', 'python', 'cấu trúc dữ liệu', 'lập trình', 'tin'],
  'ngoai-ngu': ['tiếng anh', 'ielts', 'toeic', 'tiếng trung', 'tiếng nhật', 'tiếng hàn', 'sat', 'ngoại ngữ'],
  'kt-pl': ['kinh tế & pháp luật', 'kinh tế', 'pháp luật', 'gdcd'],
  'am-nhac': ['âm nhạc', 'guitar', 'piano', 'thanh nhạc', 'nhạc'],
  nhay: ['nhảy', 'dance', 'kpop dance', 'zumba'], khac: ['khác'],
} as const;

export class TutorDiscoveryQueryDto extends PageQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('all')
  subjectId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('all')
  disciplineId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('all')
  educationLevelId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.split(',') : value)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  disciplineIds?: string[];

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.split(',') : value)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  educationLevelIds?: string[];

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,18})$/)
  minFee?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,18})$/)
  maxFee?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(Object.keys(discoveryCategories))
  category?: keyof typeof discoveryCategories;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['recent', 'price_asc', 'distance_asc'])
  sort?: 'recent' | 'price_asc' | 'distance_asc';

  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number) @IsNumber({ allowInfinity: false, allowNaN: false }) @Min(0.1) @Max(200)
  maxDistanceKm?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['online', 'in_person'])
  format?: 'online' | 'in_person';
}
