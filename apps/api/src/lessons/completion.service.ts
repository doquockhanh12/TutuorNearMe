import { BadRequestException,ConflictException,Injectable,Optional,NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PaymentsService } from '../payments/payments.service.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { lockActiveActor } from '../common/active-actor.js';
import { dateRange,pageResult } from '../common/read-api.js';
import { DisputesQueryDto } from './completion.dto.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';
import { evidenceImage } from './evidence-image.js';
type EvidenceRow={id:string;lesson_id:string;object_path:string;purpose:string;status:string;owner_user_id:string;sha256:string|null;size_bytes:number|null;mime_type:string|null;uploaded_at:Date|null};
export interface CompletionCommandResult {
 lessonId:string;status?:string|null;evidenceId?:string|null;evidenceStatus?:string|null;disputeId?:string|null;
 attendanceId?:string;eventType?:'check_in'|'check_out';recordedAt?:string;verificationResult?:'verified'|'review_required'|'rejected';
 distanceM?:string|number|null;anomalyFlags?:string[];
}
@Injectable()
export class CompletionService {
 private readonly bucket='lesson-evidence-private';
 constructor(private readonly prisma:PrismaService,private readonly payments:PaymentsService,private readonly config:ConfigService,@Optional() private readonly attendance?:AttendanceCaptureService){}
 private async bind(tx:Prisma.TransactionClient,actor:AuthPrincipal,lessonId?:string){
  await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
  if(lessonId){
   // Match the workflow's complete participant lock order; never lock the Tutor before the Learner.
   await tx.$queryRaw`SELECT u.id FROM public.users u WHERE u.id=${actor.userId}::uuid OR u.id IN (
    SELECT l.learner_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.id=${lessonId}::uuid AND (l.learner_id=${actor.userId}::uuid OR t.user_id=${actor.userId}::uuid OR ${actor.role}='admin')
    UNION
    SELECT t.user_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.id=${lessonId}::uuid AND (l.learner_id=${actor.userId}::uuid OR t.user_id=${actor.userId}::uuid OR ${actor.role}='admin')
   ) ORDER BY u.id FOR UPDATE OF u`;
  }
  await lockActiveActor(tx,actor);
 }
 async command<T extends {operationId:string}>(actor:AuthPrincipal,id:string,action:string,input:T){
  if(action==='attendance-upload-intent'||action==='attendance'){
   this.payments.assertEnabled();
   await this.payments.run(()=>this.prisma.$transaction(async tx=>{await this.bind(tx,actor,id);await this.assertFunded(tx,actor,id);}));
   return action==='attendance-upload-intent'?this.attendanceService().intent(actor,id,input):this.attendanceService().submit(actor,id,input);
  }
  this.payments.assertEnabled();
  return this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);
   // Fail closed on an older database that would settle immediately at review.
   await tx.$queryRaw`SELECT tnm_private.lesson_financial_window(${actor.userId}::uuid,${id}::uuid)`;
   const authorize=async()=>{const [r]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT tnm_private.lesson_workflow_access(${actor.userId}::uuid,${id}::uuid) AS allowed`;if(!r?.allowed)throw new NotFoundException('Lesson not found');};
   return withMutationReceipt(tx,{userId:actor.userId,kind:'lesson.workflow',input:{...input,lessonId:id,action}},authorize,async()=>{
    // Do not consume a pending evidence slot when this API cannot accept its upload.
    // Keep this inside receipt work so an already committed intent remains replayable.
    if(action==='upload-intent'||action==='attendance-upload-intent'||action==='no-show-upload-intent')this.storageConfig();
    await authorize();
    const disputing=action==='dispute'||(action==='review'&&'decision' in input&&input.decision==='dispute');
    await this.assertFunded(tx,actor,id,disputing);
    const [r]=await tx.$queryRaw<Array<{data:CompletionCommandResult}>>`
     SELECT tnm_private.lesson_workflow(${actor.userId}::uuid,${id}::uuid,${action},${JSON.stringify(input)}::jsonb) AS data`;
    if(!r?.data)throw new ServiceUnavailableException({code:'LESSON_WORKFLOW_UNAVAILABLE',message:'Lesson workflow result is unavailable'});
    return r.data;
   });
  },{maxWait:5000,timeout:15000}));
 }
 async completion(actor:AuthPrincipal,id:string){
  this.payments.assertEnabled();
  return this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);
   const [access]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT tnm_private.lesson_workflow_access(${actor.userId}::uuid,${id}::uuid) AS allowed`;
   if(!access?.allowed)throw new NotFoundException('Lesson not found');
   const [c]=await tx.$queryRaw<Array<{status:string;report:string;submitted_at:Date}>>`SELECT status,report,submitted_at FROM tnm_private.lesson_completions WHERE lesson_id=${id}::uuid`;
   const evidence=await tx.$queryRaw<Array<{id:string;status:string;sha256:string|null;size_bytes:number|null;mime_type:string|null;uploaded_at:Date|null;purpose:string}>>`
    SELECT id,status,sha256,size_bytes,mime_type,uploaded_at,purpose FROM tnm_private.lesson_evidence WHERE lesson_id=${id}::uuid ORDER BY created_at,id LIMIT 20`;
   const [assessment]=await tx.$queryRaw<Array<{decision:string;assessment:string;rating:number|null;created_at:Date}>>`
    SELECT decision,assessment,rating,created_at FROM tnm_private.lesson_completion_assessments WHERE lesson_id=${id}::uuid`;
   const [dispute]=await tx.$queryRaw<Array<{id:string;status:string;reason:string;created_at:Date}>>`
    SELECT id,status,reason,created_at FROM tnm_private.lesson_disputes WHERE lesson_id=${id}::uuid`;
   const decisions=dispute?await tx.$queryRaw<Array<{outcome:string;reason:string;created_at:Date}>>`SELECT outcome,reason,created_at FROM tnm_private.lesson_dispute_decisions WHERE dispute_id=${dispute.id}::uuid`:[];
   const [escrowRow]=await tx.$queryRaw<Array<{data:{id:string;status:string;amount_minor:string}|null}>>`SELECT tnm_private.lesson_completion_escrow(${actor.userId}::uuid,${id}::uuid) AS data`;
   const escrow=escrowRow?.data;
   const [window]=await tx.$queryRaw<Array<{data:object}>>`SELECT tnm_private.lesson_financial_window(${actor.userId}::uuid,${id}::uuid) AS data`;
   const [attendance]=await tx.$queryRaw<Array<{data:object}>>`SELECT tnm_private.lesson_attendance_summary(${actor.userId}::uuid,${id}::uuid) AS data`;
   return {lessonId:id,status:c?.status??'scheduled',report:c?.report??null,submittedAt:c?.submitted_at??null,evidence,assessment:assessment??null,dispute:dispute?{...dispute,decision:decisions[0]??null}:null,escrow:escrow??null,financialWindow:window?.data??null,attendance:attendance?.data??null};
  }));
 }
 private async evidence(actor:AuthPrincipal,id:string,evidenceId:string){
  return this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);const [row]=await tx.$queryRaw<EvidenceRow[]>`SELECT id,lesson_id,object_path,purpose,status,owner_user_id,sha256,size_bytes,mime_type,uploaded_at FROM tnm_private.lesson_evidence WHERE id=${evidenceId}::uuid AND lesson_id=${id}::uuid`;
   if(!row)throw new NotFoundException('Evidence not found');return row;
  }));
 }
 private storageConfig(){
  this.payments.assertEnabled();
  const key=this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
  const url=this.config.get<string>('SUPABASE_URL');
  if(!key||!url)throw new ServiceUnavailableException({code:'EVIDENCE_STORAGE_UNAVAILABLE',message:'Private evidence storage is unavailable'});
  return {key,url};
 }
 private async assertFunded(tx:Prisma.TransactionClient,actor:AuthPrincipal,id:string,disputing=false){
  // Read-only admission preflight. The workflow's locked DB check remains authoritative;
  // this cannot make the separate Storage request atomic with a financial state change.
  const [row]=await tx.$queryRaw<Array<{funded:boolean|null}>>`
   SELECT tnm_private.lesson_workflow_funded(${actor.userId}::uuid,${id}::uuid) AS funded`;
  if(row?.funded!==true)throw new ConflictException({code:disputing?'DISPUTE_NOT_ALLOWED':'LESSON_FUNDING_REQUIRED',message:'A valid full-fee held escrow is required before lesson workflow changes'});
 }
 private async assertUploadOpen(actor:AuthPrincipal,id:string,purpose:string){
  if(actor.role!=='tutor'&&actor.role!=='learner')throw new NotFoundException('Evidence not found');
  await this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);
   // Recheck current eligibility before crossing the privileged Storage boundary.
   await tx.$queryRaw`SELECT tnm_private.wallet_sandbox_authorize(${actor.userId}::uuid)::text`;
   const [lesson]=await tx.$queryRaw<Array<{ended:boolean;status:string;format:string;completion_status:string|null}>>`
    SELECT l.ends_at<=clock_timestamp() AS ended,l.status,l.format,c.status AS completion_status
    FROM public.lessons l LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
    WHERE l.id=${id}::uuid AND tnm_private.lesson_workflow_access(${actor.userId}::uuid,l.id)`;
   if(!lesson)throw new NotFoundException('Lesson not found');
   if(purpose==='no_show'){
    if(actor.role!=='learner'||!lesson.ended||!['scheduled','in_progress','completed'].includes(lesson.status))
     throw new ConflictException({code:'EVIDENCE_FROZEN',message:'No-show evidence cannot be uploaded in the current lesson state'});
    await this.assertFunded(tx,actor,id);
    return;
   }
   if(purpose==='attendance'){
    if(actor.role!=='tutor'||lesson.format!=='in_person'||!['scheduled','in_progress'].includes(lesson.status)||lesson.completion_status!==null)
     throw new ConflictException({code:'EVIDENCE_FROZEN',message:'Attendance evidence cannot be uploaded in the current lesson state'});
    await this.assertFunded(tx,actor,id);
    return;
   }
   if(!lesson.ended||!['scheduled','completed'].includes(lesson.status)||
    (actor.role==='tutor'?lesson.completion_status!==null:
     !['awaiting_learner_confirmation','disputed'].includes(lesson.completion_status??'')))
    throw new ConflictException({code:'EVIDENCE_FROZEN',message:'Evidence cannot be uploaded in the current lesson state'});
   await this.assertFunded(tx,actor,id);
  }));
 }
 private async storage(path:string,init:RequestInit){
  const {key,url}=this.storageConfig();
  const headers=new Headers(init.headers);headers.set('apikey',key);headers.set('Authorization',`Bearer ${key}`);
  let response:Response;
  try{response=await fetch(`${url}/storage/v1/${path}`,{...init,
    headers,signal:AbortSignal.timeout(10000)});}catch{throw new ServiceUnavailableException({code:'EVIDENCE_STORAGE_UNCONFIRMED',message:'Evidence storage outcome is not confirmed; retry the same evidence'});}
  return response;
 }
 async upload(actor:AuthPrincipal,id:string,evidenceId:string,file?:{buffer:Buffer;mimetype:string},captureNonce?:string){
  if(!file)throw new BadRequestException('Image file required');
  const row=await this.evidence(actor,id,evidenceId);
  if(row.owner_user_id!==actor.userId)throw new NotFoundException('Evidence not found');
  if(row.purpose==='attendance'){await this.assertUploadOpen(actor,id,row.purpose);return this.attendanceService().upload(actor,id,evidenceId,file,captureNonce);}
  if(file.mimetype!=='image/png')throw new BadRequestException({code:'INVALID_EVIDENCE_IMAGE',message:'PNG content type required'});
  if(row.status!=='ready')await this.assertUploadOpen(actor,id,row.purpose);
  const image=evidenceImage(file.buffer);
  if(row.status==='ready'){
   if(row.sha256!==image.sha256)throw new ConflictException({code:'EVIDENCE_IMMUTABLE',message:'Evidence object cannot be replaced'});
   return this.command(actor,id,'record',{operationId:evidenceId,evidenceId,sha256:image.sha256,size:image.size});
  }
  const response=await this.storage(`object/${this.bucket}/${row.object_path}`,{method:'POST',headers:{'Content-Type':'image/png','x-upsert':'false'},body:new Uint8Array(image.buffer)});
  if(!response.ok){
   // Storage may have committed before a timeout; immutable bytes must match before retrying DB finalization.
   const previous=await this.storage(`object/authenticated/${this.bucket}/${row.object_path}`,{method:'GET'});
   if(!previous.ok)throw new ServiceUnavailableException({code:'EVIDENCE_STORAGE_UNCONFIRMED',message:'Upload could not be confirmed'});
   const existing=evidenceImage(Buffer.from(await previous.arrayBuffer()));
   if(existing.sha256!==image.sha256)throw new ConflictException({code:'EVIDENCE_IMMUTABLE',message:'Evidence object cannot be replaced'});
  }
  return this.command(actor,id,'record',{operationId:evidenceId,evidenceId,sha256:image.sha256,size:image.size});
 }
 async signedEvidence(actor:AuthPrincipal,id:string,evidenceId:string,variant:'original'|'watermark'='watermark'){
  this.payments.assertEnabled();
  const row=await this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);const [r]=await tx.$queryRaw<Array<{data:{object_path:string;watermark_object_path?:string|null}}>>`
    SELECT tnm_private.lesson_evidence_access(${actor.userId}::uuid,${id}::uuid,${evidenceId}::uuid) AS data`;
    if(variant==='watermark'&&r.data.watermark_object_path)r.data.object_path=r.data.watermark_object_path;
    return r.data;
  },{maxWait:5000,timeout:15000}));
  const response=await this.storage(`object/sign/${this.bucket}/${row.object_path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:60})});
  if(!response.ok)throw new ServiceUnavailableException({code:'EVIDENCE_STORAGE_UNAVAILABLE',message:'Evidence access is unavailable'});
  const result:unknown=await response.json();
  if(!result||typeof result!=='object'||!('signedURL' in result)||typeof result.signedURL!=='string'||!result.signedURL.startsWith('/object/sign/'))throw new ServiceUnavailableException('Invalid evidence storage response');
  return {id:evidenceId,url:`${this.config.getOrThrow<string>('SUPABASE_URL')}/storage/v1${result.signedURL}`,expiresIn:60};
 }
 private attendanceService(){if(!this.attendance)throw new ServiceUnavailableException('Attendance capture service is unavailable');return this.attendance;}
 async disputes(actor:AuthPrincipal,q:DisputesQueryDto){
  const range=dateRange(q);
  this.payments.assertEnabled();return this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor);
   const rows=await tx.$queryRaw<Array<{id:string;lesson_id:string;status:string;reason:string;created_at:Date}>>`
    SELECT id,lesson_id,status,reason,created_at FROM tnm_private.lesson_disputes WHERE (${q.status??null}::text IS NULL OR status=${q.status??null})
    AND (${range?.gte??null}::timestamptz IS NULL OR created_at>=${range?.gte??null}::timestamptz)
    AND (${range?.lte??null}::timestamptz IS NULL OR created_at<=${range?.lte??null}::timestamptz)
    ORDER BY CASE WHEN ${q.order}='asc' THEN created_at END ASC,CASE WHEN ${q.order}='desc' THEN created_at END DESC,
     CASE WHEN ${q.order}='asc' THEN id END ASC,CASE WHEN ${q.order}='desc' THEN id END DESC
    LIMIT ${q.limit+1} OFFSET ${(q.page-1)*q.limit}`;
   return pageResult(rows,q);
  }));
 }
 async dispute(actor:AuthPrincipal,id:string){
  const lesson=await this.prisma.$transaction(async tx=>{await this.bind(tx,actor);const [r]=await tx.$queryRaw<Array<{lesson_id:string}>>`SELECT lesson_id FROM tnm_private.lesson_disputes WHERE id=${id}::uuid`;if(!r)throw new NotFoundException('Dispute not found');return r.lesson_id;});
  return this.completion(actor,lesson);
 }
}
