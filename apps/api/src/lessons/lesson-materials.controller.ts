import { Body, Controller, Delete, Get, Header, HttpCode, MethodNotAllowedException, Param, ParseUUIDPipe, Patch, Post, Query, Req, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsNumber, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { LESSON_MATERIAL_KINDS, LESSON_MATERIAL_MAX_BYTES, LessonMaterialsService } from './lesson-materials.service.js';

// Release multer's reference before the private Storage object waits for a scan.
function takeUploadedBytes(file?: { buffer?: Buffer }) {
  const bytes = file?.buffer;
  if (file) delete file.buffer;
  return bytes;
}

export class UploadLessonMaterialDto {
  @IsUUID('4') operationId!: string;
  @IsIn([...LESSON_MATERIAL_KINDS]) kind!: typeof LESSON_MATERIAL_KINDS[number];
  @IsString() @Length(1, 255) originalName!: string;
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/u)
  submissionDeadlineAt?: string;
}

export class UploadHomeworkSubmissionDto extends PickType(UploadLessonMaterialDto, ['operationId', 'originalName'] as const) {}
export class ListHomeworkSubmissionsDto extends PickType(PageQueryDto, ['page', 'limit'] as const) {}
export class ReplaceHomeworkSubmissionDto extends UploadHomeworkSubmissionDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value)
  @IsInt() @Min(1) @Max(2147483646) expectedRevision!: number;
}
export class DeleteHomeworkSubmissionDto {
  @IsUUID('4') operationId!: string;
  @IsInt() @Min(1) @Max(2147483646) expectedRevision!: number;
}
export class SaveHomeworkGradeDto {
  @IsUUID('4') operationId!: string;
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10) score!: number;
  @IsString() @Length(1, 2000) @Matches(/\S/u) feedback!: string;
}

@Controller('lessons/:lessonId/materials')
@Roles('learner', 'tutor')
export class LessonMaterialsController {
  constructor(private readonly materials: LessonMaterialsService) {}

  @Post() @Roles('tutor') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LESSON_MATERIAL_MAX_BYTES, fieldSize: 2048, fields: 4, files: 1, parts: 6 } }))
  upload(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() input: UploadLessonMaterialDto, @UploadedFile() file: { buffer?: Buffer } | undefined,
    @Query() _query: NoQueryDto) {
    return this.materials.upload(actor, lessonId, input, takeUploadedBytes(file));
  }

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string, @Query() _query: NoQueryDto) {
    return this.materials.list(actor, lessonId);
  }

  @Get(':materialId/download') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async download(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('materialId', ParseUUIDPipe) materialId: string, @Query() _query: NoQueryDto) {
    const file = await this.materials.download(actor, lessonId, materialId);
    return new StreamableFile(file.bytes, { type: 'application/octet-stream', disposition: file.disposition, length: file.bytes.length });
  }

  @Post(':assignmentId/submissions') @Roles('learner') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LESSON_MATERIAL_MAX_BYTES, fieldSize: 2048, fields: 2, files: 1, parts: 4 } }))
  submitHomework(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Body() input: UploadHomeworkSubmissionDto,
    @UploadedFile() file: { buffer?: Buffer } | undefined, @Query() _query: NoQueryDto) {
    return this.materials.submitHomework(actor, lessonId, assignmentId, input, takeUploadedBytes(file));
  }

  @Get(':assignmentId/submissions') @Header('Cache-Control', 'private, no-store')
  listHomework(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Query() query: ListHomeworkSubmissionsDto) {
    return this.materials.listHomework(actor, lessonId, assignmentId, query.page, query.limit);
  }

  @Patch(':assignmentId/submissions/:submissionId') @Roles('learner') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LESSON_MATERIAL_MAX_BYTES, fieldSize: 2048, fields: 3, files: 1, parts: 5 } }))
  replaceHomework(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @Body() input: ReplaceHomeworkSubmissionDto, @UploadedFile() file: { buffer?: Buffer } | undefined,
    @Query() _query: NoQueryDto) {
    return this.materials.replaceHomework(actor, lessonId, assignmentId, submissionId, input, takeUploadedBytes(file));
  }

  @Delete(':assignmentId/submissions/:submissionId') @Roles('learner') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  deleteHomework(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @Body() input: DeleteHomeworkSubmissionDto, @Query() _query: NoQueryDto) {
    return this.materials.deleteHomework(actor, lessonId, assignmentId, submissionId, input);
  }

  @Post(':assignmentId/submissions/:submissionId/grade') @Roles('tutor') @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  saveHomeworkGrade(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @Body() input: SaveHomeworkGradeDto, @Query() _query: NoQueryDto) {
    return this.materials.saveHomeworkGrade(actor, lessonId, assignmentId, submissionId, input);
  }

  @Get(':assignmentId/submissions/:submissionId/download')
  @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async downloadHomework(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Param('submissionId', ParseUUIDPipe) submissionId: string,
    @Query() _query: NoQueryDto, @Req() request: Request) {
    // Express can route HEAD through GET. Neither it nor browser speculation records a Tutor download.
    if (request.method !== 'GET' || ['sec-purpose', 'purpose', 'x-moz'].some(header =>
      /\b(?:prefetch|prerender)\b/iu.test(request.get(header) ?? ''))) {
      throw new MethodNotAllowedException('An explicit homework download request is required');
    }
    const file = await this.materials.downloadHomework(actor, lessonId, assignmentId, submissionId);
    return new StreamableFile(file.bytes, { type: 'application/octet-stream', disposition: file.disposition, length: file.bytes.length });
  }
}
