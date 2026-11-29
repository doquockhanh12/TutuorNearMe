import { BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit,ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { Prisma } from '../generated/prisma/client.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { databaseErrorCode } from '../common/database-error.js';
import { lockActiveActor } from '../common/active-actor.js';
import { PageQueryDto,pageResult,dateRange } from '../common/read-api.js';
import { FinanceQueryDto,ProviderEventDto } from './dto/payment.dto.js';
import type { PayoutQuote } from './payout-remainder.js';
import { payloadHash,providerKey,providerSignature,sandboxEnvironment,verifyProviderSignature } from './sandbox-provider.js';

export interface SandboxOperation {id:string;kind:string;status:string;amountMinor:string;currency:string;lessonId:string|null;sandbox:boolean;namespace:string;createdAt?:Date;}
@Injectable()
export class PaymentsService implements OnModuleInit,OnModuleDestroy {
  readonly enabled:boolean;
  private readonly classLedgerMode:'on'|'off'|'legacy';
  private readonly key:Buffer;
  private readonly callbackPort:number;
  private timer?:ReturnType<typeof setInterval>;private processing=false;
  private expiryTimer?:ReturnType<typeof setInterval>;private expiring=false;
  private settlementTimer?:ReturnType<typeof setInterval>;private settling=false;
  private closeoutMarkerTimer?:ReturnType<typeof setInterval>;private closingMarker=false;
  private classSettlementTimer?:ReturnType<typeof setInterval>;
  private classSettlementRun?:Promise<void>;
  private classSettlementCursor:string|null=null;
  private stoppingClassSettlement=false;
  private readonly logger=new Logger(PaymentsService.name);
  constructor(private readonly prisma:PrismaService,private readonly config:ConfigService){
    this.enabled=sandboxEnvironment(config.get('NODE_ENV'),config.get('SUPABASE_URL'),config.get('DATABASE_URL'));
    const ledgerMode=this.config.get<string>('CLASS_LEDGER_WORKERS');
    if(ledgerMode!==undefined&&ledgerMode!=='on'&&ledgerMode!=='off'){
      throw new Error('CLASS_LEDGER_WORKERS must be on or off');
    }
    this.classLedgerMode=ledgerMode??'legacy';
    this.key=providerKey(config.getOrThrow<string>('CSRF_HMAC_KEY'));
    this.callbackPort=Number(config.get('PORT')??3000);
    if(!Number.isInteger(this.callbackPort)||this.callbackPort<1||this.callbackPort>65535)throw new Error('Invalid sandbox callback port');
  }
  assertEnabled(){if(!this.enabled)throw new ServiceUnavailableException({code:'PAYMENT_PROVIDER_UNAVAILABLE',message:'Sandbox is restricted to the designated Staging backend'});}
  verify(timestamp:unknown,signature:unknown,body:Buffer){this.assertEnabled();return verifyProviderSignature(this.key,timestamp,signature,body);}
  async run<T>(work:()=>Promise<T>):Promise<T>{
    try{return await work();}catch(error){
      if(error instanceof HttpException)throw error;
      const code=databaseErrorCode(error);
      if(code==='P2028')throw new ServiceUnavailableException({code:'PAYMENT_TRANSACTION_UNAVAILABLE',message:'Financial transaction outcome is not confirmed; reload before retrying'},{cause:error});
      if(code==='TF001')throw new BadRequestException({code:'INVALID_FINANCIAL_INPUT',message:'Invalid financial input'});
      if(code==='TF002')throw new ForbiddenException({code:'FINANCIAL_ELIGIBILITY_REQUIRED',message:'Account is not eligible for this sandbox operation'});
      if(code==='TF003')throw new NotFoundException('Financial operation not found');
      if(code==='TF005')throw new ConflictException({code:'INSUFFICIENT_BALANCE',message:'Insufficient available balance'});
      if(code==='TF007')throw new ConflictException({code:'INSUFFICIENT_CONFIRMED_EARNINGS',message:'Insufficient confirmed teaching earnings'});
      // The pre-match funding migration rejects legacy late holds; older databases keep their existing behavior.
      if(code==='TF008')throw new ConflictException({code:'PRE_MATCH_FUNDING_REQUIRED',message:'The entire request fee must be reserved before matching; reload the request funding state'});
      if(code==='TF009')throw new ConflictException({code:'FUNDING_EXPIRED',message:'Request funding has expired; reload the request before continuing'});
      if(code==='TF010')throw new ConflictException({code:'INVALID_REQUEST_STATE',message:'The request cannot be funded or matched in its current state'});
      if(code==='TF011')throw new ConflictException({code:'LESSON_FUNDING_REQUIRED',message:'The lesson requires a valid full-fee escrow'});
      if(code==='TF012')throw new ConflictException({code:'DISPUTE_NOT_ALLOWED',message:'A financial dispute requires a valid held escrow'});
      if(code==='TF013')throw new ConflictException({code:'DISPUTE_WINDOW_CLOSED',message:'The class dispute window has closed'});
      if(code==='TF014')throw new ConflictException({code:'ATTENDANCE_REVIEW_REQUIRED',message:'Attendance anomalies require review before completion can be confirmed'});
      if(code==='TF015')throw new ConflictException({code:'ATTENDANCE_REQUIRED',message:'Record check-in and check-out evidence before submitting completion'});
      if(['TF004','23505','40001','40P01','P2034'].includes(code??''))throw new ConflictException({code:'FINANCIAL_STATE_CONFLICT',message:'Financial state changed or operation already exists'});
      if(['TF006','42501','42883','42P01'].includes(code??''))throw new ServiceUnavailableException({code:'PAYMENT_DATABASE_CAPABILITY_UNAVAILABLE',message:'Sandbox database capabilities are unavailable'},{cause:error});
      throw error;
    }
  }
  private async bind(tx:Prisma.TransactionClient,actor:AuthPrincipal,action?:string,input?:object){
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
    if(action&&input){
      const body=JSON.stringify(input);
      // Existing finance procedures lock counterparties in UUID order before operations/accounts.
      await tx.$queryRaw`SELECT u.id FROM public.users u WHERE u.id=${actor.userId}::uuid OR u.id IN (
        SELECT o.owner_user_id FROM tnm_private.wallet_sandbox_operations o
          WHERE o.id=(${body}::jsonb->>'id')::uuid AND (o.owner_user_id=${actor.userId}::uuid OR o.beneficiary_user_id=${actor.userId}::uuid)
        UNION SELECT o.beneficiary_user_id FROM tnm_private.wallet_sandbox_operations o
          WHERE o.id=(${body}::jsonb->>'id')::uuid AND (o.owner_user_id=${actor.userId}::uuid OR o.beneficiary_user_id=${actor.userId}::uuid)
        UNION SELECT t.user_id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
          WHERE ${action}='hold' AND l.id=(${body}::jsonb->>'lessonId')::uuid AND l.learner_id=${actor.userId}::uuid
      ) ORDER BY u.id FOR UPDATE OF u`;
    }
    await lockActiveActor(tx,actor);
  }
  async command<T extends {operationId:string}>(actor:AuthPrincipal,action:string,input:T,declinedRemainder?:PayoutQuote){
    this.assertEnabled();
    if(action==='settle')throw new ForbiddenException({code:'LEARNER_CONFIRMATION_REQUIRED',message:'Settlement requires a verified learner confirmation or dispute decision'});
    return this.run(()=>this.prisma.$transaction(async tx=>{
      await this.bind(tx,actor,action,input);
      return withMutationReceipt(tx,{userId:actor.userId,kind:`sandbox.finance.${action}`,input},
        async()=>{await tx.$queryRaw`SELECT tnm_private.wallet_sandbox_authorize(${actor.userId}::uuid)::text`;},async()=>{
          const rpcInput = declinedRemainder ? { ...input, amountMinor: declinedRemainder.wholeVnd } : input;
          const [row]=await tx.$queryRaw<Array<{data:SandboxOperation}>>`
            SELECT tnm_private.wallet_sandbox_command(${actor.userId}::uuid,${action},${JSON.stringify(rpcInput)}::jsonb) AS data`;
          return declinedRemainder ? { ...row.data, ...declinedRemainder, donatedVnd: '0' } : row.data;
        });
    },{maxWait:5000,timeout:15000}));
  }
  async list(actor:AuthPrincipal,kind:string,q:FinanceQueryDto){
    this.assertEnabled();const range=dateRange(q);
    return this.run(()=>this.prisma.$transaction(async tx=>{
      await this.bind(tx,actor);
      const rows=await tx.$queryRaw<SandboxOperation[]>`
        SELECT id,kind,status,amount_minor::text AS "amountMinor",currency,lesson_id AS "lessonId",true AS sandbox,namespace,created_at AS "createdAt"
        FROM tnm_private.wallet_sandbox_operations WHERE kind=${kind}
          AND (owner_user_id=${actor.userId}::uuid OR (kind='escrow' AND beneficiary_user_id=${actor.userId}::uuid))
          AND (${q.status??null}::text IS NULL OR status=${q.status??null}::text)
          AND (${range?.gte??null}::timestamptz IS NULL OR created_at>=${range?.gte??null}::timestamptz)
          AND (${range?.lte??null}::timestamptz IS NULL OR created_at<=${range?.lte??null}::timestamptz)
        ORDER BY CASE WHEN ${q.order}='asc' THEN created_at END ASC,CASE WHEN ${q.order}='desc' THEN created_at END DESC,
          CASE WHEN ${q.order}='asc' THEN id END ASC,CASE WHEN ${q.order}='desc' THEN id END DESC
        LIMIT ${q.limit+1} OFFSET ${(q.page-1)*q.limit}`;
      return pageResult(rows,q);
    }));
  }
  async detail(actor:AuthPrincipal,id:string){
    this.assertEnabled();return this.run(()=>this.prisma.$transaction(async tx=>{
      await this.bind(tx,actor);
      const [row]=await tx.$queryRaw<SandboxOperation[]>`SELECT id,kind,status,amount_minor::text AS "amountMinor",currency,
        lesson_id AS "lessonId",true AS sandbox,namespace,created_at AS "createdAt" FROM tnm_private.wallet_sandbox_operations
        WHERE id=${id}::uuid AND (owner_user_id=${actor.userId}::uuid OR beneficiary_user_id=${actor.userId}::uuid)`;
      if(!row)throw new NotFoundException('Financial operation not found');return row;
    }));
  }
  async summary(userId:string,transaction?:Prisma.TransactionClient){
    if(!this.enabled)return null;
    const read=async(tx:Prisma.TransactionClient)=>{
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      const [row]=await tx.$queryRaw<Array<{held:string;payoutPending:string;incoming:string}>>`
        SELECT COALESCE(sum(amount_minor) FILTER(WHERE kind='escrow' AND status IN ('held','disputed') AND owner_user_id=${userId}::uuid),0)::text AS held,
          COALESCE(sum(amount_minor) FILTER(WHERE kind='payout' AND status='pending' AND owner_user_id=${userId}::uuid),0)::text AS "payoutPending",
          COALESCE(sum(amount_minor) FILTER(WHERE kind='escrow' AND status IN ('held','disputed') AND beneficiary_user_id=${userId}::uuid),0)::text AS incoming
        FROM tnm_private.wallet_sandbox_operations
        WHERE owner_user_id=${userId}::uuid OR (kind='escrow' AND beneficiary_user_id=${userId}::uuid)`;
      const [reservation]=await tx.$queryRaw<Array<{held:string}>>`SELECT tnm_private.request_tuition_balance(${userId}::uuid) AS held`;
      if(!reservation||!/^\d+$/.test(reservation.held))throw new ServiceUnavailableException('Request reservation balance unavailable');
      const [actor]=await tx.$queryRaw<Array<{role:string}>>`SELECT role FROM public.users WHERE id=${userId}::uuid`;
      const earnings=actor?.role==='tutor'?(await tx.$queryRaw<Array<{data:object}>>`SELECT tnm_private.tutor_earnings(${userId}::uuid) AS data`)[0].data:null;
      return {...row,held:(BigInt(row.held)+BigInt(reservation.held)).toString(),reservationHeld:reservation.held,
        earnings,enabled:true,provider:'staging_sandbox',warning:'TEST MONEY — NO REAL VALUE'};
    };
    // Reuse the wallet read snapshot; standalone summaries also keep earnings consistent.
    return this.run(()=>transaction?read(transaction):this.prisma.$transaction(read,{isolationLevel:'RepeatableRead'}));
  }
  async earnings(userId:string,q:PageQueryDto){this.assertEnabled();const range=dateRange(q);return this.run(()=>this.prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
    const [row]=await tx.$queryRaw<Array<{data:object}>>`SELECT tnm_private.tutor_earnings(${userId}::uuid) AS data`;
    const rows=await tx.$queryRaw<Array<{id:string;lesson_id:string;amount_minor:string;created_at:Date;lesson_starts_at:Date;subject:string|null;confirmation_status:string}>>`
      SELECT * FROM tnm_private.tutor_earning_history(${userId}::uuid,${q.limit+1}::int,${(q.page-1)*q.limit}::int,${q.order},${range?.gte??null}::timestamptz,${range?.lte??null}::timestamptz)`;
    return {...row.data,...pageResult(rows,q)};
  }));}
  async webhook(event:ProviderEventDto,rawBody:Buffer){
    this.assertEnabled();return this.run(async()=>{
      const [row]=await this.prisma.$queryRaw<Array<{data:object}>>`SELECT tnm_private.wallet_sandbox_event(
        ${event.operationId}::uuid,${event.eventId}::uuid,${payloadHash(rawBody)},${event.status},${event.amountMinor},${event.currency}) AS data`;
      return row.data;
    });
  }
  async process(actor:AuthPrincipal,id:string){
    const operation=await this.detail(actor,id);
    if(!['deposit','payout'].includes(operation.kind))throw new BadRequestException('Provider operation required');
    if(operation.status!=='pending')return operation;
    await this.deliver({id:operation.id,amount:operation.amountMinor,currency:operation.currency});
    return this.detail(actor,id);
  }
  private async deliver(row:{id:string;amount:string;currency:string}){
    const body=Buffer.from(JSON.stringify({eventId:row.id,operationId:row.id,status:'succeeded',amountMinor:row.amount,currency:row.currency}));
    const timestamp=Math.floor(Date.now()/1000).toString();
    const unconfirmed=()=>new ServiceUnavailableException({code:'SANDBOX_PROVIDER_DELIVERY_PENDING',message:'Provider result is not confirmed; retry processing safely'});
    let response:Response;
    try{
      response=await fetch(`http://127.0.0.1:${this.callbackPort}/api/payments/webhooks/provider`,{method:'POST',
        headers:{'Content-Type':'application/json','X-Provider-Timestamp':timestamp,'X-Provider-Signature':providerSignature(this.key,timestamp,body)},
        body:body.toString('utf8'),signal:AbortSignal.timeout(5000)});
    }catch{throw unconfirmed();}
    if(!response.ok)throw unconfirmed();
  }
  onModuleInit(){
    if(this.enabled&&this.config.get('PAYMENTS_SANDBOX_AUTOPROCESS')==='on'){
      this.timer=setInterval(()=>void this.deliverPending(),2500);this.timer.unref();
    }
    // Keep the historical single-Lesson sandbox worker isolated from canonical class settlement.
    if(this.enabled){
      this.settlementTimer=setInterval(()=>void this.settleDueLessons(),60000);this.settlementTimer.unref();
    }
    const legacyClassWorkers=this.classLedgerMode==='legacy'&&this.enabled;
    if(this.classLedgerMode==='on'||legacyClassWorkers){
      this.expiryTimer=setInterval(()=>void this.expireReservations(),60000);this.expiryTimer.unref();
      this.closeoutMarkerTimer=setInterval(()=>void this.markDueClassCloseout(),60000);this.closeoutMarkerTimer.unref();
    }
    if(this.classLedgerMode==='on'||(legacyClassWorkers&&this.config.get('PAYMENTS_SANDBOX_CLASS_SETTLEMENT')==='on')){
      this.classSettlementTimer=setInterval(()=>{
        if(!this.classSettlementRun&&!this.stoppingClassSettlement){
          this.classSettlementRun=this.settleDueClasses().finally(()=>{this.classSettlementRun=undefined;});
        }
      },60000);
      this.classSettlementTimer.unref();
    }
  }
  async onModuleDestroy(){
    if(this.timer)clearInterval(this.timer);
    if(this.expiryTimer)clearInterval(this.expiryTimer);
    if(this.settlementTimer)clearInterval(this.settlementTimer);
    if(this.closeoutMarkerTimer)clearInterval(this.closeoutMarkerTimer);
    this.stoppingClassSettlement=true;
    if(this.classSettlementTimer)clearInterval(this.classSettlementTimer);
    await this.classSettlementRun;
  }
  private async settleDueClasses(){
    try{
      for(let i=0;i<20&&!this.stoppingClassSettlement;i++){
        const after=this.classSettlementCursor;
        const [candidate]=await this.prisma.$transaction(tx=>tx.$queryRaw<Array<{request_id:string}>>`
          SELECT request_id FROM tnm_private.try_settle_next_sandbox_class(${after}::uuid)`,
          {maxWait:5000,timeout:15000});
        this.classSettlementCursor=candidate?.request_id??null;
        if(!candidate)return;
      }
    }catch{
      this.logger.error('Class Ledger settlement scan interrupted; eligible classes remain queued for retry');
    }
  }
  private async markDueClassCloseout(){
    if(this.closingMarker)return;this.closingMarker=true;
    try{
      await this.run(()=>this.prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT tnm_private.finalize_due_class_closeout_marker()`;
      },{maxWait:5000,timeout:15000}));
    }catch{
      this.logger.error('Class closeout marker failed; eligible classes remain queued for retry');
    }finally{this.closingMarker=false;}
  }
  private async settleDueLessons(){
    if(this.settling)return;this.settling=true;
    try{
      await this.run(()=>this.prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT tnm_private.finalize_due_lesson_escrows(20)`;
      },{maxWait:5000,timeout:15000}));
    }catch{
      this.logger.error('Lesson financial closeout failed; held escrows remain queued for retry');
    }finally{this.settling=false;}
  }
  private async expireReservations(){
    if(this.expiring)return;this.expiring=true;
    try{
      await this.run(()=>this.prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT tnm_private.expire_request_tuitions(100)`;
      },{maxWait:5000,timeout:15000}));
    }catch{
      // Do not log database errors, financial identifiers or credentials.
      this.logger.error('Request tuition expiry batch failed; durable reservations remain queued for retry');
    }finally{this.expiring=false;}
  }
  private async deliverPending(){
    if(this.processing)return;this.processing=true;
    try{
      const rows=await this.prisma.$queryRaw<Array<{id:string;amount:string;currency:string}>>`SELECT * FROM tnm_private.wallet_sandbox_pending()`;
      for(const row of rows){
        try { await this.deliver(row); }
        catch { /* The DB lease expires so this operation can retry without blocking other rows. */ }
      }
    }catch{/* Pending durable operations remain retryable; no automatic ledger success is assumed. */}
    finally{this.processing=false;}
  }
}
