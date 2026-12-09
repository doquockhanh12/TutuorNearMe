// Build first. Metadata export never starts a listener or runs application initialization hooks.
import 'reflect-metadata';
import { ModulesContainer, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AppModule } from '../dist/app.module.js';
import { IS_PUBLIC_KEY } from '../dist/auth/public.decorator.js';
import { ROLES_KEY } from '../dist/auth/roles.decorator.js';
import { addResponseContracts } from './openapi-responses.mjs';
import { addAuthV5Contracts } from './openapi-auth-v5.mjs';

const attendanceOnly=process.argv.includes('--attendance-only');
const authOnly=process.argv.includes('--auth-only');
const outputArgument=process.argv.find(arg=>arg.startsWith('--output='))?.slice('--output='.length);
const updateArchitecture=process.argv.includes('--update-architecture');
const checkClassLifecycle=updateArchitecture||process.argv.includes('--check-class-lifecycle');
const architectureRoutes=new Set([
  '/api/lessons/{lessonId}/materials',
  '/api/lessons/{lessonId}/materials/{assignmentId}/submissions',
  '/api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}',
  '/api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}/download',
  '/api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}/grade',
  '/api/auth/login','/api/auth/refresh','/api/auth/me','/api/auth/onboarding/activate','/api/auth/realtime','/api/payments/intents',
  '/api/payments/{id}','/api/payments/{id}/process','/api/payments/webhooks/payos',
  '/api/post-settlement-support/{id}','/api/admin/post-settlement-support/{id}',
  '/api/admin/post-settlement-support/{id}/legal-instructions',
  '/api/admin/post-settlement-support/{id}/legal-instructions/{instructionId}/review',
  '/api/tutor/classes/{requestId}/evaluation','/api/admin/tutor-evaluations/classes/{requestId}/evaluate',
  '/api/tutor/rewards','/api/tutor/rewards/cycles/{cycleId}','/api/admin/tutor-rewards','/api/charity-fund/balance',
  '/api/admin/tutor-rewards/tutors/{tutorId}','/api/admin/tutor-rewards/tutors/{tutorId}/courses/{courseId}/decisions',
  '/api/super-admin/settings','/api/super-admin/audit','/api/admin/finance','/api/admin/finance/class-reconciliation',
]);
const classLifecycleOperations=new Set([
  'ClassesController_createRenewal','ClassesController_listRenewals','ClassesController_readRenewal','ClassesController_acceptRenewal',
  'RolePoliciesController_current','RolePoliciesController_accept','LearnersController_getOwnProfile','LearnersController_updateOwnProfile',
  'AdminFinanceController_classReconciliation','WalletController_getWallet','WalletController_earnings',
  'ClassTerminationController_read','ClassTerminationController_request','ClassTerminationController_respond',
  'ClassTerminationController_confirm','ClassTerminationAuditController_audit','ClassTerminationAuditController_verifyLegal',
  'AdminRecordsController_classPostModerationQueue','AdminRecordsController_classPostModeration',
  'AdminRecordsController_decideClassPostModeration',
  'AdminRecordsController_offeringModerationQueue','AdminRecordsController_offeringModeration',
  'AdminRecordsController_decideOfferingModeration','ClassPostReportsController_report',
  'ClassesReadController_detail','ClassesController_createOffering','OfferingsController_detail','OfferingsController_publish',
  'TutorDiscoveryController_offeringDetail','OfferingReportsController_report',
  'CatalogController_getSchools','AdminSchoolCatalogController_list','AdminSchoolCatalogController_create',
  'AdminSchoolCatalogController_update','AdminSchoolCatalogController_archive','LessonsController_updateMeetingUrl',
  'AdminEducationContentController_list','AdminEducationContentController_update',
  'AbsenceNoticesController_list','AbsenceNoticesController_report','AbsenceNoticesController_respond','AbsenceNoticesController_withdraw',
  'ClassAbsenceAdjudicationController_decide','LessonMaterialsController_list','LessonMaterialsController_upload',
  'LessonMaterialsController_download','LessonMaterialsController_submitHomework',
  'LessonMaterialsController_listHomework','LessonMaterialsController_downloadHomework',
  'LessonMaterialsController_replaceHomework','LessonMaterialsController_deleteHomework',
  'LessonMaterialsController_saveHomeworkGrade',
  'TutorClassEvaluationController_read','AdminClassEvaluationController_evaluate',
  'TutorRewardsController_status','TutorRewardsController_cycle','AdminTutorRewardsController_status',
  'AdminTutorRewardsController_queue','AdminTutorRewardsController_decide',
  'CharityFundController_balance',
  'SuperAdminController_settings','SuperAdminController_updateSettings','SuperAdminController_audit','AdminFinanceController_summary',
  'AppealsController_create','AppealsController_eligibleIssues','AppealsController_acceptDecision','CompletionController_attendanceIntent',
  'PostSettlementSupportController_create','PostSettlementSupportController_list','PostSettlementSupportController_detail',
  'PostSettlementSupportController_append','PostSettlementSupportController_download',
  'AdminPostSettlementSupportController_list','AdminPostSettlementSupportController_detail','AdminPostSettlementSupportController_download',
  'AdminPostSettlementSupportController_proposeLegal','AdminPostSettlementSupportController_reviewLegal',
  'AuthController_login','AuthController_refresh','AuthController_getMe','AuthOnboardingController_activate','AuthRealtimeController_stream',
  'PaymentsController_create','PaymentsController_list','PaymentsController_detail','PaymentsController_process','PaymentsController_payosWebhook',
]);
const dist=new URL('../dist/',import.meta.url);
const models=[];
for(const file of readdirSync(dist,{recursive:true}).filter(file=>file.endsWith('dto.js')||file.endsWith('read-api.js'))) {
  const module=await import(new URL(file.replaceAll('\\','/'),dist).href);
  models.push(...Object.values(module).filter(value=>typeof value==='function'&&value.name.endsWith('Dto')));
}
const app=await NestFactory.create(AppModule,{logger:false});
try {
  const controllers=new Map();
  for(const module of app.get(ModulesContainer).values())for(const wrapper of module.controllers.values()){
    if(wrapper.metatype)controllers.set(wrapper.metatype.name,wrapper.metatype);
  }
  app.setGlobalPrefix('api');
  const config=new DocumentBuilder().setTitle('TutorNearMe API').setVersion('current')
    .setDescription('Source contract; local automatic verification is recorded separately. Production deployment/provider acceptance is not implied.')
    .addBearerAuth().addCookieAuth('__Host-tnm_access',{type:'apiKey',in:'cookie'},'cookieAuth')
    .addCookieAuth('__Secure-tnm_refresh',{type:'apiKey',in:'cookie'},'refreshCookie')
    .addApiKey({type:'apiKey',in:'header',name:'X-Provider-Timestamp'},'providerTimestamp')
    .addApiKey({type:'apiKey',in:'header',name:'X-Provider-Signature'},'providerSignature')
    .addApiKey({type:'apiKey',in:'header',name:'X-CSRF-Token'},'csrfToken').build();
  const document=SwaggerModule.createDocument(app,config,{extraModels:models});
  if(checkClassLifecycle){
    document.paths=Object.fromEntries(Object.entries(document.paths).map(([path,item])=>[
      path,Object.fromEntries(Object.entries(item).filter(([,operation])=>classLifecycleOperations.has(operation.operationId))),
    ]).filter(([,item])=>Object.keys(item).length));
  }
  if(attendanceOnly||authOnly){
    const controllers=new Set(authOnly?['AuthController','AuthLifecycleController','AuthOnboardingController','AuthRealtimeController','SupabaseSmsHookController']:['CompletionController','AttendanceAppealsController','AttendanceDecisionsController']);
    document.paths=Object.fromEntries(Object.entries(document.paths).map(([path,item])=>[path,Object.fromEntries(Object.entries(item).filter(([,operation])=>controllers.has(operation.operationId?.split('_')[0]))) ]).filter(([,item])=>Object.keys(item).length));
  }
  document.components.schemas.ApiError={type:'object',required:['statusCode','error','code','message','requestId'],properties:{
    statusCode:{type:'integer'},error:{type:'string'},code:{type:'string'},requestId:{type:'string',format:'uuid'},
    message:{oneOf:[{type:'string'},{type:'array',items:{type:'string'}}]},localRevocation:{type:'string'},
    upstreamRevocation:{type:'object',properties:{status:{type:'string'},reason:{type:'string'}}},
    passwordUpdate:{type:'string',enum:['not_started','rejected','confirmed','unknown']},
    operationErrorCode:{type:'string'},
    sessionCleanup:{type:'object',required:['local','upstream'],additionalProperties:false,properties:{
      local:{type:'string',enum:['confirmed','not_enabled','not_confirmed']},
      upstream:{type:'string',enum:['confirmed','not_confirmed']}}}
  }};
  if(document.components.schemas.ResetPasswordDto)document.components.schemas.ResetPasswordDto.oneOf=[
    {required:['tokenHash'],not:{required:['recoveryAccessToken']}},
    {required:['recoveryAccessToken'],not:{required:['tokenHash']}}
  ];
  const publicPaths=new Set(['/api/auth/csrf','/api/auth/login','/api/auth/refresh','/api/auth/password/forgot','/api/auth/password/reset','/api/auth/email/verify','/api/payments/webhooks/payos']);
  let operations=0;
  for(const [path,item] of Object.entries(document.paths))for(const method of ['get','post','put','patch','delete']) {
    const operation=item[method];if(!operation)continue;operations++;
    const [controllerName,handlerName]=operation.operationId.split('_');
    const controller=controllers.get(controllerName),handler=controller?.prototype[handlerName.replace(/\[\d+\]$/,'')];
    const roles=handler&&(Reflect.getMetadata(ROLES_KEY,handler)??Reflect.getMetadata(ROLES_KEY,controller));
    const publicCatalog=controllerName==='CatalogController'&&method==='get'&&handler&&Reflect.getMetadata(IS_PUBLIC_KEY,handler)===true;
    if(roles)operation['x-roles']=roles;
    for(const [,name] of path.matchAll(/\{([^}]+)\}/g)) {
      operation.parameters??=[];
      if(!operation.parameters.some(parameter=>parameter.in==='path'&&parameter.name===name))
        operation.parameters.push({name,in:'path',required:true,schema:{type:'string'}});
    }
    const unsafe=method!=='get';
    operation.security=publicCatalog||publicPaths.has(path)?[]:[{bearer:[]},{cookieAuth:[],...(unsafe?{csrfToken:[]}: {})}];
    if(path==='/api/auth/refresh')operation.security=[{refreshCookie:[],csrfToken:[]}];
    else if(publicPaths.has(path)&&unsafe)operation.security=[{csrfToken:[]}];
    if(path==='/api/payments/webhooks/provider')operation.security=[{providerTimestamp:[],providerSignature:[]}];
    if(path==='/api/payments/webhooks/payos'){
      operation.security=[];
      operation.description='Merchant callback. The payOS SDK verifies the signature in the payload before the API accepts a durable receipt. Acknowledgement does not confirm a Ledger credit.';
    } else if(/^PaymentsController_(create|list|detail|process)$/.test(operation.operationId)){
      operation.description='Environment-scoped deposit. Staging uses the simulator. Isolated real-money operation requires an explicit API and DB opt-in. New checkout additionally requires real class funding and external payouts to be ready. The backend credits the Ledger after signed payOS readback and exact receipt verification. Processing an existing real intent reconciles status and never creates a new checkout.';
    } else if(path.startsWith('/api/payments')||path.startsWith('/api/payout-requests')||path.startsWith('/api/wallet/me/escrows')){
      operation.description='Staging sandbox operation for designated fixtures. No real bank movement. Tutor payout is limited to attributed confirmed settlement earnings. External payout remains blocked.';
    }
    operation.description=[operation.description,
      'Ownership and role for protected routes are derived from verified authentication. Requests with DTOs reject unknown fields. Cookie-auth writes require an allowed Origin and X-CSRF-Token; native Bearer transport follows the Auth contract.',
      path.startsWith('/api/auth/register')?'Application provisioning follows Supabase Auth signup. No public Admin registration or client-assigned KYC.':'',
      path.includes('messages')?'Existing active tutoring conversation participants only; text writes. No attachment, realtime or negotiation service.':'',
      path.includes('offerings')?'Owner draft setup before KYC; publication and commerce require verified identity and approved Tutor. Canonical fixed tuition is immutable. Offering education/format filters match one offering.':'',
      path.includes('/invitations')?'Atomic fixed invitation: server custom_offer message and existing commercial-offer transaction; no caller fee or free-form schedule negotiation.':'',
      path.endsWith('/notes')?'Tutor-private plain text only; no Learner/Admin disclosure. Expected revision and operation ID protect writes; receipt excludes note content.':'',
      path==='/api/lessons/{lessonId}/complete'?'Compatibility alias for evidence-backed completion submission. Report and 1–5 uploaded evidence IDs are mandatory; never self-confirms or releases funds.':'',
      /^ReviewsController_/.test(operation.operationId)?'Completed owned lesson only for creation; pending moderation. Listing exposes approved reviews only.':'',
      path.includes('applications')&&method==='post'&&!/accept|reject|withdraw/.test(path)?'Creation requires UUIDv4 operationId; actor/key/path/payload replay atomically.':''
    ].filter(Boolean).join('\n\n');
    if(operation.operationId==='CompletionController_attendanceIntent'){
      operation.description+='\n\nPass the optional groupRevision from Lesson detail to assert the current attendance group. An outdated revision returns 409 ATTENDANCE_GROUP_CHANGED.';
    }
    if(operation.operationId==='AppealsController_create'){
      operation.description+='\n\nFor learning_material or financial_calculation, use the sourceId, issueId and revision returned by GET /api/appeals/issues. Independent material decisions can correct the grade only. Confirmed calculation discrepancies go to Finance reconciliation.';
    }
    if(path.endsWith('/settle')){operation.deprecated=true;operation.description+='\nDirect Tutor settlement is disabled: 403 LEARNER_CONFIRMATION_REQUIRED.';delete operation.responses['201'];delete operation.responses['200'];}
    if(path==='/api/wallet/me/escrows'&&method==='post'){
      operation.deprecated=true;operation.description+='\nLate per-lesson funding is blocked by the pre-match migration (409 PRE_MATCH_FUNDING_REQUIRED). Fund the entire pending direct request instead; acceptance only binds that existing hold.';
      delete operation.responses['201'];delete operation.responses['200'];
    }
    if(path==='/api/requests/{requestId}/fund')operation.description+='\nLearner-owned pending direct request only. Explicit action with UUIDv4 operationId reserves 100% of every session in one transaction. Amount comes from canonical tuition and all request slots. No partial hold; expiry is the first session start. Retry the same operation ID after an uncertain result.';
    if((path==='/api/tutors'||path==='/api/classes')&&method==='get')operation.description+='\nHERE road estimates travel from Tutor base to the session-owned Learner default address (Offering search) or the Class Post address (Tutor marketplace only). maxDistanceKm=0.1..200 and sort=distance_asc filter/sort before pagination. Online listings are exempt from radius. Missing coordinates remain null; provider failures never become zero distances. At most200 candidates after SQL prefilter; broader requests return422 DISTANCE_SEARCH_TOO_BROAD. No residential address or private coordinates in search responses. No provider request before user search submission.';
    if(operation.operationId==='ClassesController_acceptApplication'||operation.operationId==='ClassesController_acceptOffer')operation.description+='\nRequires operationId UUIDv4 and paymentConsent=true. Reserves the full four-week tuition and returns a scheduling receipt. The worker confirms all lessons and binds escrow atomically after batch optimization and locked revalidation. Queued is not accepted.';
    if(!path.includes('/post-settlement-support')&&operation.operationId!=='CredentialReviewController_evidence'&&(path.includes('/completion')||path.includes('/evidence')||path.includes('/finance/disputes')))operation.description+='\nPrivate evidence, immutable assessment, DB-clock eligibility and participant/Admin authorization. No automatic approval on silence. Ratings are quality feedback, not forfeiture rules. Signed image access expires in 60 seconds.';
    operation.responses??={};
    if(operation.operationId==='TutorsController_patchOwnSubject') {
      delete operation.responses['200'];
      operation.description+='\n\nLegacy subject relation has no editable fields. Owned empty PATCH returns 400 EMPTY_TUTOR_SUBJECT_UPDATE; tuition/duration belong to offerings. Unknown subject returns 404.';
    }
    if(path.includes('availability')) {
      operation.deprecated=true;operation.description+='\nGlobal Tutor availability is retired (410). Each Offering owns independent recurring proposals; only confirmed lessons occupy the official timetable.';
      delete operation.responses['200'];delete operation.responses['201'];
      operation.responses['410']={description:'Global availability retired; use Offering schedules'};
    }
    if(path==='/api/requests' || path.includes('/applications') || path.includes('/offerings') || path==='/api/classes')operation.description+='\nWeekly proposals are independent of official lessons. The server expands exactly four consecutive weekly occurrences. Acceptance requires all tuition funded and a durable per-Tutor 1000 ms batch; every Tutor/Learner commitment is revalidated before atomic confirmation. Missing trusted routing fails closed.';
    const attendanceReviewQueue=operation.operationId==='AttendanceDecisionsController_reviewQueue';
    if(attendanceReviewQueue){
      operation.description='Lists attendance events awaiting an Admin decision. The paginated response contains lesson and event identifiers, the captured time and a lesson label. Evidence and GPS stay in the scoped case read.';
      operation.responses['200'].headers={'Cache-Control':{schema:{type:'string',enum:['private, no-store']}}};
    } else if(path.includes('/attendance'))operation.description+='\nIn-person Tutor attendance only: private validated PNG, location/accuracy, server timestamp and full held escrow. Capture may remain review_required; it is not automatic verification or settlement. Summaries omit private coordinates.';
    const fundBalance=operation.operationId==='CharityFundController_balance';
    if(fundBalance){
      operation.description='Reads the current posted VND balance of the segregated Staging charity ledger account. Requires an authenticated App Session with business access. An unavailable source returns 503.';
      operation.responses['200'].headers={'Cache-Control':{schema:{type:'string',enum:['private, no-store']}}};
    }
    if(publicCatalog)operation.description='Public read of the active catalog used by Website filters. The response contains catalog fields only.';
    const errorStatuses=publicCatalog?[400,429,500,503]:fundBalance||attendanceReviewQueue?[400,401,403,429,500,503]:[400,401,403,404,409,410,413,429,500,502,503];
    for(const status of errorStatuses)operation.responses[status]={description:`Safe API error ${status}`,
      content:{'application/json':{schema:{$ref:'#/components/schemas/ApiError'}}}};
    if((path==='/api/tutors'||path==='/api/classes')&&method==='get')operation.responses[422]={description:'Distance candidate set exceeds the safe search bound; refine filters',content:{'application/json':{schema:{$ref:'#/components/schemas/ApiError'}}}};
    if(path==='/api/classes'&&method==='post')operation.requestBody={required:true,content:{'application/json':{
      schema:{$ref:'#/components/schemas/CreateClassDto'}
    }}};
    if(operation.operationId==='CompletionController_capture'||operation.operationId==='CompletionController_upload'){
      operation.parameters??=[];operation.parameters.push({in:'header',name:'X-Capture-Nonce',required:operation.operationId==='CompletionController_capture',schema:{type:'string',format:'uuid'},description:'Required for attendance camera evidence; bound to the owning Tutor, lesson and five-minute capture session.'});
    }
    if(path.endsWith('/content')&&path.includes('/evidence/'))operation.requestBody={required:true,content:{'multipart/form-data':{schema:{type:'object',required:['file'],additionalProperties:false,properties:{file:{type:'string',format:'binary',description:'RGB/RGBA non-interlaced PNG, at most 5 MiB and 4 million pixels; actual bytes validated.'}}}}}};
  }
  for(const schema of Object.values(document.components.schemas))if(schema.type==='object'&&schema.properties)schema.additionalProperties=false;
  if(document.components.schemas.LearnerFundingConsentDto?.properties?.paymentConsent)
    document.components.schemas.LearnerFundingConsentDto.properties.paymentConsent={type:'boolean',enum:[true]};
  addAuthV5Contracts(document);
  addResponseContracts(document);
  if(checkClassLifecycle){
    if(operations!==classLifecycleOperations.size)throw new Error('Class lifecycle contract selection is incomplete');
    if(updateArchitecture){
    const output=outputArgument?pathToFileURL(outputArgument):new URL('../../../docs/api/openapi.json',import.meta.url);
      const existing=JSON.parse(readFileSync(output,'utf8'));
      delete existing.paths['/api/admin/audit'];
      const copyRefs=value=>{
        if(!value||typeof value!=='object')return;
        for(const [key,item] of Object.entries(value)){
          if(key==='$ref'&&typeof item==='string'&&item.startsWith('#/components/schemas/')){
            const name=item.split('/').at(-1);
            if(seen.has(name))continue;
            seen.add(name);
            const schema=document.components.schemas[name];
            if(!schema)throw new Error(`Missing architecture schema ${name}`);
            existing.components.schemas[name]=schema;
            copyRefs(schema);
          }else copyRefs(item);
        }
      };
      const seen=new Set();
      for(const path of architectureRoutes){
        const generated=document.paths[path];
        if(!generated)throw new Error(`Missing architecture route ${path}`);
        existing.paths[path]={...existing.paths[path],...generated};
        copyRefs(generated);
      }
      writeFileSync(output,JSON.stringify(existing,null,2)+'\n');
    }
    console.log(`Verified ${operations} class lifecycle OpenAPI operations`);
  } else {
  if(attendanceOnly||authOnly){
    const used=new Set();
    const visit=value=>{if(!value||typeof value!=='object')return;for(const [key,item] of Object.entries(value)){if(key==='$ref'&&typeof item==='string'&&item.startsWith('#/components/schemas/')){const name=item.split('/').at(-1);if(!used.has(name)){used.add(name);visit(document.components.schemas[name]);}}else visit(item);}};
    visit(document.paths);document.components.schemas=Object.fromEntries(Object.entries(document.components.schemas).filter(([name])=>used.has(name)));
  }
  const output=outputArgument?pathToFileURL(outputArgument):new URL(authOnly?'../../../docs/api/auth-v5.openapi.json':attendanceOnly?'../../../docs/api/attendance.openapi.json':'../../../docs/api/openapi.json',import.meta.url);
  mkdirSync(new URL('../../../docs/api/',import.meta.url),{recursive:true});
  writeFileSync(output,JSON.stringify(document,null,2)+'\n');
  const rows=[];
  for(const [path,item] of Object.entries(document.paths))for(const method of ['get','post','put','patch','delete']) {
    const operation=item[method];if(!operation)continue;
    rows.push(`| \`${method.toUpperCase()} ${path}\` | \`${operation.operationId}\` | ${(operation['x-roles']||[]).join(', ')||'See controller/guards'} | Source contract only; runtime evidence recorded separately |`);
  }
  if(!attendanceOnly&&!authOnly&&!outputArgument)writeFileSync(new URL('../../../docs/api/PRODUCTION_ENDPOINT_INVENTORY.md',import.meta.url),
    `# Current source endpoint inventory\n\nGenerated from NestJS/OpenAPI metadata: ${operations} operations. Generation does not connect to the database or start the API. Source presence does not imply a deployed production flow. Business authority: [canonical API specification](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Current implementation evidence and pending integration gates: [spec conformance audit](SPEC_CONFORMANCE_AUDIT.md).\n\n| Method and route | NestJS operation ID | Role | Status |\n|---|---|---|---|\n${rows.join('\n')}\n`);
  console.log(`OpenAPI exported: ${operations} operations, ${Object.keys(document.components.schemas).length} schemas; ${fileURLToPath(output)}`);
  }
} finally {await app.close();}
