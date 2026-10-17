import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CurrentUser, PageQueryDto } from '../common/read-api.js';
import { CreateReviewDto } from './review.dto.js';
import { ReviewsService } from './reviews.service.js';
@Controller()
export class ReviewsController {
  constructor(private readonly reviews:ReviewsService) {}
  @Get('tutors/me/reviews') @Roles('tutor') @Header('Cache-Control','private, no-store')
  own(@CurrentUser() actor:AuthPrincipal,@Query() query:PageQueryDto) { return this.reviews.list('',query,actor.userId); }
  @Get('tutors/:tutorId/reviews') @Roles('learner') @UseGuards(IdentityVerificationGuard) @Header('Cache-Control','private, no-store')
  list(@Param('tutorId',new ParseUUIDPipe()) id:string,@Query() query:PageQueryDto) { return this.reviews.list(id,query); }
  @Post('lessons/:lessonId/review') @Roles('learner') @UseGuards(IdentityVerificationGuard) @Header('Cache-Control','private, no-store')
  create(@CurrentUser() actor:AuthPrincipal,@Param('lessonId',new ParseUUIDPipe()) id:string,@Body() input:CreateReviewDto) {
    return this.reviews.create(actor,id,input);
  }
}
