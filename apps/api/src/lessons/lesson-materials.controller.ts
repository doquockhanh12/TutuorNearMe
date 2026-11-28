import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsString, IsUUID, Length } from 'class-validator';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto } from '../common/read-api.js';
import { LESSON_MATERIAL_KINDS, LESSON_MATERIAL_MAX_BYTES, LessonMaterialsService } from './lesson-materials.service.js';

export class UploadLessonMaterialDto {
  @IsUUID('4') operationId!: string;
  @IsIn([...LESSON_MATERIAL_KINDS]) kind!: typeof LESSON_MATERIAL_KINDS[number];
  @IsString() @Length(1, 255) originalName!: string;
}

@Controller('lessons/:lessonId/materials')
@Roles('learner', 'tutor')
export class LessonMaterialsController {
  constructor(private readonly materials: LessonMaterialsService) {}

  @Post() @Roles('tutor') @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LESSON_MATERIAL_MAX_BYTES, fieldSize: 2048, fields: 3, files: 1, parts: 5 } }))
  upload(@CurrentUser() actor: AuthPrincipal, @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() input: UploadLessonMaterialDto, @UploadedFile() file: { buffer: Buffer } | undefined,
    @Query() _query: NoQueryDto) {
    return this.materials.upload(actor, lessonId, input, file?.buffer);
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
}
