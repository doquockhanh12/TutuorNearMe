import { Body,Controller,Get,Header,HttpCode,Param,ParseUUIDPipe,Post,Query,UploadedFile,UseGuards,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser,NoQueryDto } from '../common/read-api.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { FinanceOperationDto } from '../payments/dto/payment.dto.js';
import { CompletionReviewDto,CompletionSubmitDto,CreateLessonDisputeDto,DisputeEvidenceDto,DisputeResolveDto,DisputesQueryDto,LessonAttendanceDto } from './completion.dto.js';
import { CompletionService } from './completion.service.js';
@Controller('lessons') @Roles('learner','tutor')
export class CompletionController {
 constructor(private readonly service:CompletionService){}
 @Header('Cache-Control','private, no-store') @Post(':id/evidence/upload-intent') @UseGuards(IdentityVerificationGuard) @Throttle({default:{limit:10,ttl:60000}})
 intent(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:FinanceOperationDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'upload-intent',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/attendance/evidence/upload-intent') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @Throttle({default:{limit:10,ttl:60000}})
 attendanceIntent(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:FinanceOperationDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'attendance-upload-intent',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/attendance') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @HttpCode(200) @Throttle({default:{limit:20,ttl:60000}})
 attendance(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:LessonAttendanceDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'attendance',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/evidence/:evidenceId/content') @UseGuards(IdentityVerificationGuard) @Throttle({default:{limit:10,ttl:60000}})
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:5242880,files:1,fields:0,parts:1}}))
 upload(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('evidenceId',new ParseUUIDPipe()) eid:string,
  @UploadedFile() file:{buffer:Buffer;mimetype:string}|undefined,@Query() _q:NoQueryDto){return this.service.upload(a,id,eid,file);}
 @Header('Cache-Control','private, no-store') @Get(':id/evidence/:evidenceId')
 evidence(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('evidenceId',new ParseUUIDPipe()) eid:string,@Query() _q:NoQueryDto){return this.service.signedEvidence(a,id,eid);}
 @Header('Cache-Control','private, no-store') @Post(':id/completion-submit') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @HttpCode(200)
 submit(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:CompletionSubmitDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'submit',b);}
 @Header('Cache-Control','private, no-store') @Get(':id/completion')
 completion(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.completion(a,id);}
 @Header('Cache-Control','private, no-store') @Post(':id/completion-review') @Roles('learner') @UseGuards(IdentityVerificationGuard) @HttpCode(200)
 review(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:CompletionReviewDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'review',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/disputes') @Roles('learner') @UseGuards(IdentityVerificationGuard)
 dispute(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:CreateLessonDisputeDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'dispute',{operationId:b.operationId,assessment:b.reason});}
 @Header('Cache-Control','private, no-store') @Get(':id/disputes')
 disputes(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.completion(a,id);}
 @Header('Cache-Control','private, no-store') @Post(':id/disputes/evidence') @Roles('learner') @UseGuards(IdentityVerificationGuard)
 response(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:DisputeEvidenceDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'dispute-evidence',b);}
}
@Controller('admin/finance/disputes') @Roles('admin')
export class FinanceDisputesController {
 constructor(private readonly service:CompletionService){}
 @Header('Cache-Control','private, no-store') @Get() list(@CurrentUser() a:AuthPrincipal,@Query() q:DisputesQueryDto){return this.service.disputes(a,q);}
 @Header('Cache-Control','private, no-store') @Get(':id') detail(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.dispute(a,id);}
 @Header('Cache-Control','private, no-store') @Post(':id/resolve') @Throttle({default:{limit:20,ttl:60000}})
  async resolve(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:DisputeResolveDto,@Query() _q:NoQueryDto){const d=await this.service.dispute(a,id);return this.service.command(a,d.lessonId,'resolve',{operationId:b.operationId,outcome:b.outcome,reason:b.reason,disputeId:id});}
 @Header('Cache-Control','private, no-store') @Get(':id/evidence/:evidenceId')
 async evidence(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('evidenceId',new ParseUUIDPipe()) eid:string,@Query() _q:NoQueryDto){const d=await this.service.dispute(a,id);return this.service.signedEvidence(a,d.lessonId,eid);}
}
