import { scheduleBackgroundWorker } from '../prisma/background-worker.js';
import { BadRequestException,ConflictException,Injectable,Logger,OnModuleDestroy,OnModuleInit,Optional,NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PaymentsService } from '../payments/payments.service.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { lockActiveActor } from '../common/active-actor.js';
import { dateRange,pageResult } from '../common/read-api.js';
import { DisputeResolveDto, DisputesQueryDto } from './completion.dto.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';
import { evidenceImage } from './evidence-image.js';
import { databaseErrorCode } from '../common/database-error.js';
import { retryLessonRead } from './retry-lesson-read.js';
type EvidenceRow={id:string;lesson_id:string;object_path:string;purpose:string;status:string;owner_user_id:string;sha256:string|null;size_bytes:number|null;mime_type:string|null;uploaded_at:Date|null};
type EvidenceMetadata={id:string;status:string;sha256:string|null;size_bytes:number|null;mime_type:string|null;uploaded_at:Date|null;purpose:string;ownedByMe:boolean};
export interface CompletionCommandResult {
 lessonId:string;status?:string|null;evidenceId?:string|null;evidenceStatus?:string|null;disputeId?:string|null;
 attendanceId?:string;eventType?:'check_in'|'check_out';recordedAt?:string;verificationResult?:'verified'|'review_required'|'rejected';
 distanceM?:string|number|null;anomalyFlags?:string[];
}
type CanonicalTeachingAppeal = { id: string; lessonId: string; revision: number };
@Injectable()
export class CompletionService implements OnModuleInit, OnModuleDestroy {
 private readonly bucket='lesson-evidence-private';
 private readonly logger = new Logger(CompletionService.name);
 private outcomeTimer?: () => void;
 private outcomeRun?: Promise<void>;
 private stopping = false;
 constructor(private readonly prisma:PrismaService,private readonly payments:PaymentsService,private readonly config:ConfigService,@Optional() private readonly attendance?:AttendanceCaptureService){}
 onModuleInit() {
  if (!this.payments.enabled) return;
  this.outcomeTimer = scheduleBackgroundWorker(() => {
   if (!this.outcomeRun) {
    this.outcomeRun = this.runDeadlines().finally(() => { this.outcomeRun = undefined; });
   }
  }, 30_000, 3_000);
 }
 async onModuleDestroy() {
  this.stopping = true;
  this.outcomeTimer?.();
  await this.outcomeRun;
 }
 private async closeElapsedCompletionWindows() {
  try {
   for (let batch = 0; batch < 5 && !this.stopping; batch++) {
    const [result] = await this.prisma.$queryRaw<Array<{ written: number }>>`
     SELECT tnm_private.finalize_due_teaching_outcomes(20) AS written`;
    if (!result?.written) return;
   }
  } catch (error) {
   this.logger.error(`Teaching completion worker failed (${databaseErrorCode(error) ?? 'unknown'})`);
  }
 }
 private async runDeadlines() {
  await this.closeElapsedCompletionWindows();
  if (this.stopping) return;
  try {
   await this.prisma.$queryRaw`SELECT tnm_private.send_due_class_appeal_sla_warnings()`;
  } catch (error) {
   this.logger.error(`Appeal SLA notification worker failed (${databaseErrorCode(error) ?? 'unknown'})`);
  }
  try {
   for (let processed = 0; processed < 20 && !this.stopping; processed++) {
    const [result] = await this.prisma.$queryRaw<Array<{ written: number }>>`
     SELECT tnm_private.finalize_due_teaching_appeals() AS written`;
     if (!result?.written) break;
   }
  } catch (error) {
   this.logger.error(`Teaching appeal deadline worker failed (${databaseErrorCode(error) ?? 'unknown'})`);
  }
   await this.cleanExpiredAppealEvidence();
 }
 private async bind(tx:Prisma.TransactionClient,actor:AuthPrincipal,lessonId?:string){
  // A dropped connection to the pooler can outlive Prisma's client deadline.
  // Release participant locks on abandoned transactions without changing the pooled session.
  await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true),
    set_config('idle_in_transaction_session_timeout',
      CASE WHEN current_setting('idle_in_transaction_session_timeout')='0'
        THEN '15s' ELSE current_setting('idle_in_transaction_session_timeout') END,true)`;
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
    if(disputing||action==='dispute-evidence'){
     const [window]=await tx.$queryRaw<Array<{data:object|null}>>`
      SELECT tnm_private.lesson_completion_window(${actor.userId}::uuid,${id}::uuid) AS data`;
     if(window?.data){
      const body=input as {operationId:string;expectedRevision?:number;assessment?:string;action?:string;reason?:string;evidenceIds?:string[];evidenceId?:string};
      if(body.expectedRevision===undefined)throw new BadRequestException('Appeal revision is required');
      if(disputing){
       const appeal={operationId:body.operationId,expectedRevision:body.expectedRevision,reason:body.assessment,evidenceIds:body.evidenceIds};
       const [result]=await tx.$queryRaw<Array<{data:CompletionCommandResult}>>`
        SELECT tnm_private.submit_early_teaching_appeal(${actor.userId}::uuid,${actor.sessionId}::uuid,${id}::uuid,${JSON.stringify(appeal)}::jsonb) AS data`;
       if(!result?.data)throw new ServiceUnavailableException('Teaching appeal result is unavailable');
       return result.data;
      }
      const appeal=await this.canonicalAppeal(tx,actor,null,id);
      if(!appeal)throw new NotFoundException('Appeal not found');
      if(!body.action||body.evidenceId!==undefined)throw new BadRequestException('Appeal response or reconsideration is required');
      return this.canonicalCommand(tx,actor,appeal.id,body.action,{
       operationId:body.operationId,expectedRevision:body.expectedRevision,reason:body.reason,evidenceIds:body.evidenceIds,
      });
     }
     const suppliedCanonicalFields='expectedRevision' in input&&input.expectedRevision!==undefined;
     if(suppliedCanonicalFields)throw new ConflictException({code:'COMPLETION_WINDOW_UNAVAILABLE',message:'The lesson has no established completion window'});
    }
    if(action==='review'&&'decision' in input&&(input.decision==='approve'||input.decision==='decline')){
     const [window]=await tx.$queryRaw<Array<{data:object|null}>>`
      SELECT tnm_private.lesson_completion_window(${actor.userId}::uuid,${id}::uuid) AS data`;
     if(window?.data){
      if(!('expectedRevision' in input)||input.expectedRevision===undefined){
       throw new BadRequestException('Completion window revision is required');
      }
      const [confirmation]=await tx.$queryRaw<Array<{data:CompletionCommandResult}>>`
       SELECT tnm_private.confirm_lesson_teaching(${actor.userId}::uuid,${actor.sessionId}::uuid,${id}::uuid,${JSON.stringify(input)}::jsonb) AS data`;
      if(!confirmation?.data)throw new ServiceUnavailableException('Teaching confirmation result is unavailable');
      return confirmation.data;
     }
     if(input.decision==='decline'||('expectedRevision' in input&&input.expectedRevision!==undefined)||
       ('tutorOnTime' in input&&input.tutorOnTime!==undefined)||
       ('tutorTaughtFullDuration' in input&&input.tutorTaughtFullDuration!==undefined)){
      throw new ConflictException({code:'COMPLETION_WINDOW_UNAVAILABLE',message:'The lesson has no established completion window'});
     }
    }
    await this.assertFunded(tx,actor,id,disputing);
    const [r]=await tx.$queryRaw<Array<{data:CompletionCommandResult}>>`
     SELECT tnm_private.lesson_workflow(${actor.userId}::uuid,${id}::uuid,${action},${JSON.stringify(input)}::jsonb) AS data`;
    if(!r?.data)throw new ServiceUnavailableException({code:'LESSON_WORKFLOW_UNAVAILABLE',message:'Lesson workflow result is unavailable'});
    return r.data;
   });
  },{maxWait:5000,timeout:15000}));
 }
 private async canonicalAppeal(tx:Prisma.TransactionClient,actor:AuthPrincipal,caseId:string|null,lessonId:string|null){
  const [result]=await tx.$queryRaw<Array<{data:CanonicalTeachingAppeal|null}>>`
   SELECT tnm_private.canonical_teaching_appeal_read(${actor.userId}::uuid,${caseId}::uuid,${lessonId}::uuid) AS data`;
  return result?.data??null;
 }
 private async canonicalCommand(tx:Prisma.TransactionClient,actor:AuthPrincipal,caseId:string,action:string,input:object){
  const [result]=await tx.$queryRaw<Array<{data:CompletionCommandResult}>>`
   SELECT tnm_private.canonical_teaching_appeal_mutate(${actor.userId}::uuid,${actor.sessionId}::uuid,${caseId}::uuid,${action},${JSON.stringify(input)}::jsonb) AS data`;
  if(!result?.data)throw new ServiceUnavailableException('Teaching appeal result is unavailable');
  return result.data;
 }
 async resolveDispute(actor:AuthPrincipal,id:string,input:DisputeResolveDto){
  const {action,outcome,...body}=input;
  if(!action){
   if(outcome!=='release'&&outcome!=='refund')throw new BadRequestException('An explicit canonical appeal decision is required');
   const d=await this.dispute(actor,id);
   if(d.canonicalAppeal?.id===id)throw new BadRequestException('An explicit canonical appeal decision is required');
   return this.command(actor,d.lessonId,'resolve',{operationId:input.operationId,outcome:input.outcome,reason:input.reason,disputeId:id});
  }
  this.payments.assertEnabled();
  return this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
   const appeal=await this.canonicalAppeal(tx,actor,id,null);
   if(!appeal)throw new NotFoundException('Appeal not found');
   await this.bind(tx,actor,appeal.lessonId);
   const canonicalOutcomes = { release:'completed', refund:'not_completed', verified:'attendance_verified', rejected:'attendance_rejected' } as const;
   const decision = outcome && (outcome in canonicalOutcomes ? canonicalOutcomes[outcome as keyof typeof canonicalOutcomes] : outcome);
   const payload={...body,...(decision?{outcome:decision}:{})};
   const receiptInput={...payload,caseId:id,action:'appeal.'+action};
   return withMutationReceipt(tx,{userId:actor.userId,kind:'lesson.workflow',input:receiptInput},async()=>{
    if(!await this.canonicalAppeal(tx,actor,id,appeal.lessonId))throw new NotFoundException('Appeal not found');
   },()=>this.canonicalCommand(tx,actor,id,action,payload));
  },{maxWait:5000,timeout:15000}));
 }
 async completion(actor:AuthPrincipal,id:string,appealCaseId?:string){
  this.payments.assertEnabled();
  return this.payments.run(()=>retryLessonRead(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);
   const [access]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT tnm_private.lesson_workflow_access(${actor.userId}::uuid,${id}::uuid) AS allowed`;
   if(!access?.allowed)throw new NotFoundException('Lesson not found');
   if(appealCaseId&&!await this.canonicalAppeal(tx,actor,appealCaseId,id))throw new NotFoundException('Appeal not found');
   const [legacy]=await tx.$queryRaw<Array<{
    status:string|null; report:string|null; submitted_at:Date|null;
    assessment: {decision:string;assessment:string;rating:number|null;created_at:string}|null;
    dispute: {id:string;status:string;reason:string;created_at:string}|null;
    decision: {outcome:string;reason:string;created_at:string}|null;
    evidence: Array<Omit<EvidenceMetadata,'uploaded_at'> & {uploaded_at:string|null}>;
   }>>`
    WITH target AS (SELECT ${id}::uuid AS lesson_id, ${actor.userId}::uuid AS actor_id)
    SELECT c.status,c.report,c.submitted_at,
      (SELECT to_jsonb(a) FROM (SELECT decision,assessment,rating,created_at
        FROM tnm_private.lesson_completion_assessments WHERE lesson_id=t.lesson_id) a) AS assessment,
      CASE WHEN d0.id IS NOT NULL THEN jsonb_build_object(
        'id',d0.id,'status',d0.status,'reason',d0.reason,'created_at',d0.created_at) END AS dispute,
      (SELECT to_jsonb(r) FROM (SELECT outcome,reason,created_at
        FROM tnm_private.lesson_dispute_decisions WHERE dispute_id=d0.id) r) AS decision,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'status',e.status,'sha256',e.sha256,
        'size_bytes',e.size_bytes,'mime_type',e.mime_type,'uploaded_at',e.uploaded_at,'purpose',e.purpose,
        'ownedByMe',e.owner_user_id=t.actor_id) ORDER BY e.created_at,e.id)
        FROM (SELECT id,status,sha256,size_bytes,mime_type,uploaded_at,purpose,owner_user_id,created_at
          FROM tnm_private.lesson_evidence WHERE lesson_id=t.lesson_id AND purpose<>'appeal'
          ORDER BY created_at,id LIMIT 20) e),'[]'::jsonb) AS evidence
    FROM target t
    LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=t.lesson_id
    LEFT JOIN tnm_private.lesson_disputes d0 ON d0.lesson_id=t.lesson_id`;
   const appealEvidence=appealCaseId ? await tx.$queryRaw<EvidenceMetadata[]>`
     SELECT * FROM tnm_private.appeal_case_evidence_metadata(${actor.userId}::uuid,${appealCaseId}::uuid,${id}::uuid)` : [];
   const evidence=[...(legacy?.evidence??[]).map(row=>({...row,uploaded_at:row.uploaded_at===null?null:new Date(row.uploaded_at)})),...appealEvidence];
   const assessment=legacy?.assessment ? {...legacy.assessment,created_at:new Date(legacy.assessment.created_at)} : null;
   const decision=legacy?.decision ? {...legacy.decision,created_at:new Date(legacy.decision.created_at)} : null;
   const dispute=legacy?.dispute ? {...legacy.dispute,created_at:new Date(legacy.dispute.created_at),decision} : null;
   const [state]=await tx.$queryRaw<Array<{
    escrow:{id:string;status:string;amount_minor:string}|null; financial_window:object|null; completion_window:object|null;
    teaching_outcome:object|null; canonical_appeal:CanonicalTeachingAppeal|null; lesson_rating:{canWrite:boolean;review:object|null}|null;
   }>>`
    WITH target AS (SELECT ${actor.userId}::uuid AS actor_id,${id}::uuid AS lesson_id),
    completion_context AS MATERIALIZED (
      SELECT actor_id,lesson_id,tnm_private.lesson_completion_window(actor_id,lesson_id) AS completion_window FROM target
    )
    SELECT tnm_private.lesson_completion_escrow(actor_id,lesson_id) AS escrow,
      tnm_private.lesson_financial_window(actor_id,lesson_id) AS financial_window,completion_window,
      CASE WHEN completion_window IS NOT NULL THEN tnm_private.lesson_teaching_confirmation_state(actor_id,lesson_id) END AS teaching_outcome,
      CASE WHEN completion_window IS NOT NULL THEN tnm_private.canonical_teaching_appeal_read(actor_id,NULL::uuid,lesson_id) END AS canonical_appeal,
      CASE WHEN ${actor.role==='learner'}::boolean THEN tnm_private.learner_lesson_rating_state(actor_id,lesson_id) END AS lesson_rating
    FROM completion_context`;
   const [attendance]=await tx.$queryRaw<Array<{data:object}>>`SELECT tnm_private.lesson_attendance_summary(${actor.userId}::uuid,${id}::uuid) AS data`;
   return {lessonId:id,status:legacy?.status??'scheduled',report:legacy?.report??null,submittedAt:legacy?.submitted_at??null,
    evidence,assessment,dispute,canonicalAppeal:state?.canonical_appeal??null,escrow:state?.escrow??null,
    financialWindow:state?.financial_window??null,completionWindow:state?.completion_window??null,
    teachingOutcome:state?.teaching_outcome??null,attendance:attendance?.data??null,
    ...(actor.role==='learner'?{lessonRating:state?.lesson_rating??null}:{})};
  },{maxWait:5000,timeout:15000})));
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
    const [teaching] = await tx.$queryRaw<Array<{data:{outcome:string|null}|null}>>`
      SELECT tnm_private.lesson_teaching_confirmation_state(${actor.userId}::uuid,${id}::uuid) AS data`;
    const frozen = teaching?.data ? teaching.data.outcome !== null : lesson.completion_status !== null;
    if(actor.role!=='tutor'||!['in_person','online'].includes(lesson.format)||!['scheduled','in_progress'].includes(lesson.status)||frozen)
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
 private async appealEvidenceCommand(actor:AuthPrincipal,lessonId:string,caseId:string,action:'reserve'|'prepare'|'record',id:string,
   image?:ReturnType<typeof evidenceImage>,etag?:string){
  this.payments.assertEnabled();
  return this.payments.run(async()=>{
   try {
    return await this.prisma.$transaction(async tx=>{
     await this.bind(tx,actor,lessonId);
     const [result]=await tx.$queryRaw<Array<{data:CompletionCommandResult}>>`
       SELECT tnm_private.appeal_evidence_intake(${actor.userId}::uuid,${actor.sessionId}::uuid,${lessonId}::uuid,
         ${caseId}::uuid,${action},${id}::uuid,${image?.sha256??null},${image?.size??null}::integer,${etag??null}) AS data`;
     if(!result?.data?.evidenceId)throw new ServiceUnavailableException('Appeal evidence intake is unavailable');
     return result.data;
    });
   } catch (error) {
    // Translate appeal errors before PaymentsService applies its finance defaults.
    switch(databaseErrorCode(error)){
     case 'TF001': throw new BadRequestException({code:'INVALID_APPEAL_EVIDENCE',message:'Use new and valid evidence for this appeal'});
     case 'TF002': case 'TF003': throw new NotFoundException('Appeal evidence not found');
     case 'TF004': case '23505': case '40001': case '40P01': case 'P2034':
      throw new ConflictException({code:'APPEAL_EVIDENCE_STATE_CHANGED',message:'The evidence or appeal state has changed'});
     default: throw error;
    }
   }
  });
 }
 reserveAppealEvidence(actor:AuthPrincipal,lessonId:string,caseId:string,operationId:string){
  this.storageConfig();
  return this.appealEvidenceCommand(actor,lessonId,caseId,'reserve',operationId);
 }
 private async cleanExpiredAppealEvidence(){
  if(this.stopping)return;
  try {
   const rows=await this.prisma.$queryRaw<Array<{id:string}>>`SELECT id FROM tnm_private.claim_expired_appeal_evidence()`;
   await Promise.all(rows.map(async ({id})=>{
    try {
     const response=await this.storage(`object/${this.bucket}`,{method:'DELETE',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({prefixes:[`appeals/${id}.png`]})});
     await response.body?.cancel();
     if(!response.ok)return;
     const check=await this.storage(`object/authenticated/${this.bucket}/appeals/${id}.png`,{method:'HEAD'});
     await check.body?.cancel();
     if(check.status===404)await this.prisma.$queryRaw`SELECT tnm_private.complete_expired_appeal_evidence(${id}::uuid)`;
    } catch (error) {
     this.logger.error(`Appeal evidence object cleanup failed (${databaseErrorCode(error)??'unknown'})`);
    }
   }));
  } catch (error) {
   this.logger.error(`Appeal evidence cleanup worker failed (${databaseErrorCode(error)??'unknown'})`);
  }
 }
 private async uploadAppealEvidence(actor:AuthPrincipal,id:string,evidenceId:string,caseId:string,file:{buffer:Buffer;mimetype:string}){
  if(file.mimetype!=='image/png')throw new BadRequestException({code:'INVALID_EVIDENCE_IMAGE',message:'PNG content type required'});
  const image=evidenceImage(file.buffer);
  const intake=await this.appealEvidenceCommand(actor,id,caseId,'prepare',evidenceId,image);
  if(intake.evidenceStatus==='ready')return intake;
  const unavailable=()=>new ServiceUnavailableException({code:'EVIDENCE_STORAGE_UNCONFIRMED',message:'Upload could not be confirmed'});
  const bucket=await this.storage(`bucket/${this.bucket}`,{method:'GET'});
  if(!bucket.ok){await bucket.body?.cancel();throw unavailable();}
  const bucketInfo=await bucket.json().catch(()=>null) as {id?:unknown;public?:unknown}|null;
  if(bucketInfo?.id!==this.bucket||bucketInfo.public!==false)throw unavailable();
  const path=`appeals/${intake.evidenceId}.png`;
  const upload=await this.storage(`object/${this.bucket}/${path}`,{
   method:'POST',headers:{'Content-Type':'image/png','x-upsert':'false'},body:new Uint8Array(image.buffer),
  });
  await upload.body?.cancel();
  const readPath=`object/authenticated/${this.bucket}/${path}`;
  const head=await this.storage(readPath,{method:'HEAD'});
  await head.body?.cancel();
  const etag=head.headers.get('etag');
  if(!head.ok||!etag||etag.length>256||Number(head.headers.get('content-length'))!==image.size)throw unavailable();
  const read=await this.storage(readPath,{method:'GET',headers:{'If-Match':etag}});
  const reader=read.body?.getReader();
  if(!read.ok||!reader||read.headers.get('etag')!==etag){await reader?.cancel();throw unavailable();}
  let offset=0;
  try {
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    const end=offset+value.length;
    if(end>image.size||!image.buffer.subarray(offset,end).equals(value))throw unavailable();
    offset=end;
   }
  } catch {throw unavailable();}
  finally {await reader.cancel().catch(()=>undefined);}
  if(offset!==image.size)throw unavailable();
  return this.appealEvidenceCommand(actor,id,caseId,'record',evidenceId,image,etag);
 }
 async upload(actor:AuthPrincipal,id:string,evidenceId:string,file?:{buffer:Buffer;mimetype:string},captureNonce?:string,caseId?:string){
  if(!file)throw new BadRequestException('Image file required');
  if(caseId)return this.uploadAppealEvidence(actor,id,evidenceId,caseId,file);
  const row=await this.evidence(actor,id,evidenceId);
  if(row.owner_user_id!==actor.userId||row.purpose==='appeal')throw new NotFoundException('Evidence not found');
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
 async signedEvidence(actor:AuthPrincipal,id:string,evidenceId:string,variant:'original'|'watermark'='watermark',canonicalCaseId?:string){
  this.payments.assertEnabled();
  const row=await this.payments.run(()=>this.prisma.$transaction(async tx=>{
   await this.bind(tx,actor,id);const [r]=await tx.$queryRaw<Array<{data:{object_path:string;watermark_object_path?:string|null}|null}>>`
    SELECT CASE WHEN ${canonicalCaseId??null}::uuid IS NOT NULL THEN
      tnm_private.canonical_class_appeal_evidence(${actor.userId}::uuid,${canonicalCaseId??null}::uuid,${evidenceId}::uuid)
    ELSE coalesce(tnm_private.canonical_teaching_appeal_evidence(${actor.userId}::uuid,${id}::uuid,${evidenceId}::uuid),
      tnm_private.lesson_evidence_access(${actor.userId}::uuid,${id}::uuid,${evidenceId}::uuid)) END AS data`;
    if(!r?.data)throw new NotFoundException('Evidence not found');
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
    WITH cases AS (
     SELECT id,lesson_id,status,reason,created_at,false AS attention_required FROM tnm_private.lesson_disputes
     UNION ALL SELECT * FROM tnm_private.canonical_teaching_appeal_queue(${actor.userId}::uuid)
    )
    SELECT * FROM cases WHERE (${q.status??null}::text IS NULL OR status=${q.status??null})
    AND (${range?.gte??null}::timestamptz IS NULL OR created_at>=${range?.gte??null}::timestamptz)
    AND (${range?.lte??null}::timestamptz IS NULL OR created_at<=${range?.lte??null}::timestamptz)
    ORDER BY attention_required DESC,CASE WHEN ${q.order}='asc' THEN created_at END ASC,CASE WHEN ${q.order}='desc' THEN created_at END DESC,
     CASE WHEN ${q.order}='asc' THEN id END ASC,CASE WHEN ${q.order}='desc' THEN id END DESC
    LIMIT ${q.limit+1} OFFSET ${(q.page-1)*q.limit}`;
   return pageResult(rows,q);
  }));
 }
 async dispute(actor:AuthPrincipal,id:string){
  const {lessonId,canonical}=await this.prisma.$transaction(async tx=>{await this.bind(tx,actor);const canonical=await this.canonicalAppeal(tx,actor,id,null);if(canonical)return {lessonId:canonical.lessonId,canonical};const [r]=await tx.$queryRaw<Array<{lesson_id:string}>>`SELECT lesson_id FROM tnm_private.lesson_disputes WHERE id=${id}::uuid`;if(!r)throw new NotFoundException('Dispute not found');return {lessonId:r.lesson_id,canonical:null};});
  const result=await this.completion(actor,lessonId,canonical?.id);
  return canonical?{...result,canonicalAppeal:canonical}:result;
 }
}
