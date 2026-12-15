import { Body,Controller,Get,Header,Headers,HttpCode,Param,ParseUUIDPipe,Post,Query,UploadedFile,UseGuards,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { CurrentUser,NoQueryDto } from '../common/read-api.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { CompletionReviewDto,CompletionSubmitDto,CreateLessonDisputeDto,DisputeEvidenceDto,DisputeResolveDto,DisputesQueryDto,LessonAttendanceDto,AttendanceCaptureIntentDto,AttendanceGpsDto,AttendanceEvidenceQueryDto,AppealEvidenceQueryDto,EvidenceUploadIntentDto } from './completion.dto.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';
import { CompletionService } from './completion.service.js';
@Controller('lessons') @Roles('learner','tutor')
export class CompletionController {
 constructor(private readonly service:CompletionService,private readonly captures:AttendanceCaptureService){}
 @Header('Cache-Control','private, no-store') @Post(':id/evidence/upload-intent') @UseGuards(IdentityVerificationGuard) @Throttle({default:{limit:10,ttl:60000}})
 intent(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:EvidenceUploadIntentDto,@Query() _q:NoQueryDto){
  return b.appealCaseId ? this.service.reserveAppealEvidence(a,id,b.appealCaseId,b.operationId) : this.service.command(a,id,'upload-intent',b);
 }
 @Header('Cache-Control','private, no-store') @Post(':id/attendance/evidence/upload-intent') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @Throttle({default:{limit:10,ttl:60000}})
 attendanceIntent(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:AttendanceCaptureIntentDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'attendance-upload-intent',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/attendance/gps-attempts') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @HttpCode(200) @Throttle({default:{limit:20,ttl:60000}})
 gps(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:AttendanceGpsDto,@Query() _q:NoQueryDto){return this.captures.gps(a,id,b);}
 @Header('Cache-Control','private, no-store') @Get(':id/attendance/captures/:captureId') @Roles('tutor')
 capture(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('captureId',new ParseUUIDPipe()) cid:string,@Headers('x-capture-nonce') nonce:string,@Query() _q:NoQueryDto){return this.captures.status(a,id,cid,nonce);}
 @Header('Cache-Control','private, no-store') @Post(':id/attendance') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @HttpCode(200) @Throttle({default:{limit:20,ttl:60000}})
 attendance(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:LessonAttendanceDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'attendance',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/evidence/:evidenceId/content') @UseGuards(IdentityVerificationGuard) @Throttle({default:{limit:10,ttl:60000}})
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:5242880,files:1,fields:0,parts:1}}))
 upload(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('evidenceId',new ParseUUIDPipe()) eid:string,
  @UploadedFile() file:{buffer:Buffer;mimetype:string}|undefined,@Query() q:AppealEvidenceQueryDto,@Headers('x-capture-nonce') nonce?:string){return this.service.upload(a,id,eid,file,nonce,q.appealCaseId);}
 @Header('Cache-Control','private, no-store') @Get(':id/evidence/:evidenceId')
 evidence(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('evidenceId',new ParseUUIDPipe()) eid:string,@Query() q:AttendanceEvidenceQueryDto){return this.service.signedEvidence(a,id,eid,q.variant);}
 @Header('Cache-Control','private, no-store') @Post(':id/completion-submit') @Roles('tutor') @UseGuards(IdentityVerificationGuard) @HttpCode(200)
 submit(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:CompletionSubmitDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'submit',b);}
 @Header('Cache-Control','private, no-store') @Get(':id/completion')
 completion(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() q:AppealEvidenceQueryDto){return this.service.completion(a,id,q.appealCaseId);}
 @Header('Cache-Control','private, no-store') @Post(':id/completion-review') @Roles('learner') @UseGuards(IdentityVerificationGuard) @HttpCode(200)
 review(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:CompletionReviewDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'review',b);}
 @Header('Cache-Control','private, no-store') @Post(':id/disputes') @UseGuards(IdentityVerificationGuard)
 dispute(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:CreateLessonDisputeDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'dispute',{operationId:b.operationId,assessment:b.reason,expectedRevision:b.expectedRevision,evidenceIds:b.evidenceIds});}
 @Header('Cache-Control','private, no-store') @Get(':id/disputes')
 disputes(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.completion(a,id);}
 @Header('Cache-Control','private, no-store') @Post(':id/disputes/evidence') @UseGuards(IdentityVerificationGuard)
 response(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:DisputeEvidenceDto,@Query() _q:NoQueryDto){return this.service.command(a,id,'dispute-evidence',b);}
}
@Controller('admin/finance/disputes') @Roles('admin')
export class FinanceDisputesController {
 constructor(private readonly service:CompletionService){}
 @Header('Cache-Control','private, no-store') @Get() list(@CurrentUser() a:AuthPrincipal,@Query() q:DisputesQueryDto){return this.service.disputes(a,q);}
 @Header('Cache-Control','private, no-store') @Get(':id') detail(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() _q:NoQueryDto){return this.service.dispute(a,id);}
 @Header('Cache-Control','private, no-store') @Post(':id/resolve') @Throttle({default:{limit:20,ttl:60000}})
  resolve(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Body() b:DisputeResolveDto,@Query() _q:NoQueryDto){return this.service.resolveDispute(a,id,b);}
 @Header('Cache-Control','private, no-store') @Get(':id/evidence/:evidenceId')
 async evidence(@CurrentUser() a:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Param('evidenceId',new ParseUUIDPipe()) eid:string,@Query() _q:NoQueryDto){const d=await this.service.dispute(a,id);return this.service.signedEvidence(a,d.lessonId,eid,'watermark',d.canonicalAppeal?.id===id?id:undefined);}
}
