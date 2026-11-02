import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../common/read-api.js';
import { TutorDocumentOperationDto, TutorDocumentUploadIntentDto } from './dto/tutor-document.dto.js';
import { TutorDocumentsService } from './tutor-documents.service.js';

@Controller('tutors/me/documents')
@Roles('tutor')
export class TutorDocumentsController {
  constructor(private readonly documents: TutorDocumentsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: PageQueryDto) {
    return this.documents.list(user.userId, query);
  }

  @Post('upload-intents')
  @Header('Cache-Control', 'private, no-store')
  createUploadIntent(@CurrentUser() user: AuthPrincipal, @Body() body: TutorDocumentUploadIntentDto) {
    return this.documents.createUploadIntent(user.userId, body);
  }

  @Post(':id/confirm')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  confirm(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: TutorDocumentOperationDto) {
    return this.documents.confirm(user.userId, id, body.operationId);
  }

  @Get(':id/access')
  @Header('Cache-Control', 'private, no-store')
  access(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Query() _query: NoQueryDto) {
    return this.documents.access(user.userId, id);
  }

  @Delete(':id')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  remove(@CurrentUser() user: AuthPrincipal, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: TutorDocumentOperationDto) {
    return this.documents.remove(user.userId, id, body.operationId);
  }
}
