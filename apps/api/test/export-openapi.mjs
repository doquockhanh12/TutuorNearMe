// Build first. Metadata export never starts a listener or runs application initialization hooks.
import 'reflect-metadata';
import { ModulesContainer, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AppModule } from '../dist/app.module.js';
import { ROLES_KEY } from '../dist/auth/roles.decorator.js';
import { addResponseContracts } from './openapi-responses.mjs';
import { addAuthV5Contracts } from './openapi-auth-v5.mjs';

const attendanceOnly=process.argv.includes('--attendance-only');
const authOnly=process.argv.includes('--auth-only');
const checkClassLifecycle=process.argv.includes('--check-class-lifecycle');
const classLifecycleOperations=new Set([
  'ClassesController_createRenewal','ClassesController_listRenewals','ClassesController_readRenewal','ClassesController_acceptRenewal',
  'RolePoliciesController_current','RolePoliciesController_accept','LearnersController_getOwnProfile','LearnersController_updateOwnProfile',
  'AdminFinanceController_classReconciliation','WalletController_getWallet','WalletController_earnings',
  'ClassTerminationController_read','ClassTerminationController_request','ClassTerminationController_respond',
  'ClassTerminationController_confirm','ClassTerminationAuditController_audit',
  'AdminRecordsController_classPostModerationQueue','AdminRecordsController_classPostModeration',
  'AdminRecordsController_decideClassPostModeration',
  'CatalogController_getSchools','AdminSchoolCatalogController_list','AdminSchoolCatalogController_create',
  'AdminSchoolCatalogController_update','AdminSchoolCatalogController_archive','LessonsController_updateMeetingUrl',
  'AbsenceNoticesController_list','AbsenceNoticesController_report','AbsenceNoticesController_respond','AbsenceNoticesController_withdraw',
  'ClassAbsenceAdjudicationController_decide','LessonMaterialsController_list','LessonMaterialsController_upload',
  'LessonMaterialsController_download',
  'TutorClassEvaluationController_read','AdminClassEvaluationController_evaluate',
  'AppealsController_acceptDecision',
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
    const controllers=new Set(authOnly?['AuthController','AuthLifecycleController','SupabaseSmsHookController']:['CompletionController','AttendanceAppealsController','AttendanceDecisionsController']);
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
  const publicPaths=new Set(['/api/auth/csrf','/api/auth/login','/api/auth/refresh','/api/auth/password/forgot','/api/auth/password/reset','/api/auth/email/verify']);
  let operations=0;
  for(const [path,item] of Object.entries(document.paths))for(const method of ['get','post','put','patch','delete']) {
    const operation=item[method];if(!operation)continue;operations++;
    const [controllerName,handlerName]=operation.operationId.split('_');
    const controller=controllers.get(controllerName),handler=controller?.prototype[handlerName.replace(/\[\d+\]$/,'')];
    const roles=handler&&(Reflect.getMetadata(ROLES_KEY,handler)??Reflect.getMetadata(ROLES_KEY,controller));
    if(roles)operation['x-roles']=roles;
    const unsafe=method!=='get';
    operation.security=publicPaths.has(path)?[]:[{bearer:[]},{cookieAuth:[],...(unsafe?{csrfToken:[]}: {})}];
    if(path==='/api/auth/refresh')operation.security=[{refreshCookie:[],csrfToken:[]}];
    else if(publicPaths.has(path)&&unsafe)operation.security=[{csrfToken:[]}];
    if(path==='/api/payments/webhooks/provider')operation.security=[{providerTimestamp:[],providerSignature:[]}];
    if(path.startsWith('/api/payments')||path.startsWith('/api/payout-requests')||path.startsWith('/api/wallet/me/escrows'))
      operation.description='STAGING SANDBOX ONLY: designated fixture users, pinned environment, signed raw-body webhook, exact posted ledger, no real bank/provider. Settlement requires evidence plus Learner confirmation or an Admin dispute decision. Tutor payout is limited to attributed confirmed settlement earnings; fixture/top-up and old unconfirmed settlements are excluded. Real-provider contracts remain blocked.';
    operation.description=[operation.description,
      'Ownership and role for protected routes are derived from verified authentication. Requests with DTOs reject unknown fields. Cookie-auth writes require an allowed Origin and X-CSRF-Token; native Bearer transport follows the Auth contract.',
      path.startsWith('/api/auth/register')?'Application provisioning follows Supabase Auth signup. No public Admin registration or client-assigned KYC.':'',
      path.includes('messages')?'Existing active tutoring conversation participants only; text writes. No attachment, realtime or negotiation service.':'',
      path.includes('offerings')?'Owner draft setup before KYC; publication and commerce require verified identity and approved Tutor. Canonical fixed tuition is immutable. Offering education/format filters match one offering.':'',
      path.includes('/invitations')?'Atomic fixed invitation: server custom_offer message and existing commercial-offer transaction; no caller fee or free-form schedule negotiation.':'',
      path.endsWith('/notes')?'Tutor-private plain text only; no Learner/Admin disclosure. Expected revision and operation ID protect writes; receipt excludes note content.':'',
      path.endsWith('/complete')?'Compatibility alias for evidence-backed completion submission. Report and 1–5 uploaded evidence IDs are mandatory; never self-confirms or releases funds.':'',
      path.includes('review')?'Completed owned lesson only for creation; pending moderation. Listing exposes approved reviews only.':'',
      path.includes('applications')&&method==='post'&&!/accept|reject|withdraw/.test(path)?'Creation requires UUIDv4 operationId; actor/key/path/payload replay atomically.':''
    ].filter(Boolean).join('\n\n');
    if(path.endsWith('/settle')){operation.deprecated=true;operation.description+='\nDirect Tutor settlement is disabled: 403 LEARNER_CONFIRMATION_REQUIRED.';delete operation.responses['201'];delete operation.responses['200'];}
    if(path==='/api/wallet/me/escrows'&&method==='post'){
      operation.deprecated=true;operation.description+='\nLate per-lesson funding is blocked by the pre-match migration (409 PRE_MATCH_FUNDING_REQUIRED). Fund the entire pending direct request instead; acceptance only binds that existing hold.';
      delete operation.responses['201'];delete operation.responses['200'];
    }
    if(path==='/api/requests/{requestId}/fund')operation.description+='\nLearner-owned pending direct request only. Explicit action with UUIDv4 operationId reserves 100% of every session in one transaction. Amount comes from canonical tuition and all request slots. No partial hold; expiry is the first session start. Retry the same operation ID after an uncertain result.';
    if((path==='/api/tutors'||path==='/api/classes')&&method==='get')operation.description+='\nHERE road estimates travel from Tutor base to the session-owned Learner default address (Offering search) or the Class Post address (Tutor marketplace only). maxDistanceKm=0.1..200 and sort=distance_asc filter/sort before pagination. Online listings are exempt from radius. Missing coordinates remain null; provider failures never become zero distances. At most200 candidates after SQL prefilter; broader requests return422 DISTANCE_SEARCH_TOO_BROAD. No residential address or private coordinates in search responses. No provider request before user search submission.';
    if(operation.operationId==='ClassesController_acceptApplication'||operation.operationId==='ClassesController_acceptOffer')operation.description+='\nRequires operationId UUIDv4 and paymentConsent=true. Reserves the full four-week tuition and returns a scheduling receipt. The worker confirms all lessons and binds escrow atomically after batch optimization and locked revalidation. Queued is not accepted.';
    if(path.includes('/completion')||path.includes('/evidence')||path.includes('/finance/disputes'))operation.description+='\nPrivate evidence, immutable assessment, DB-clock eligibility and participant/Admin authorization. No automatic approval on silence. Ratings are quality feedback, not forfeiture rules. Signed image access expires in 60 seconds.';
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
    if(path.includes('/attendance'))operation.description+='\nIn-person Tutor attendance only: private validated PNG, location/accuracy, server timestamp and full held escrow. Capture may remain review_required; it is not automatic verification or settlement. Summaries omit private coordinates.';
    for(const status of [400,401,403,404,409,410,413,429,500,502,503])operation.responses[status]={description:`Safe API error ${status}`,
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
    console.log(`Verified ${operations} class lifecycle OpenAPI operations`);
  } else {
  if(attendanceOnly||authOnly){
    const used=new Set();
    const visit=value=>{if(!value||typeof value!=='object')return;for(const [key,item] of Object.entries(value)){if(key==='$ref'&&typeof item==='string'&&item.startsWith('#/components/schemas/')){const name=item.split('/').at(-1);if(!used.has(name)){used.add(name);visit(document.components.schemas[name]);}}else visit(item);}};
    visit(document.paths);document.components.schemas=Object.fromEntries(Object.entries(document.components.schemas).filter(([name])=>used.has(name)));
  }
  const output=new URL(authOnly?'../../../docs/api/auth-v5.openapi.json':attendanceOnly?'../../../docs/api/attendance.openapi.json':'../../../docs/api/openapi.json',import.meta.url);
  mkdirSync(new URL('../../../docs/api/',import.meta.url),{recursive:true});
  writeFileSync(output,JSON.stringify(document,null,2)+'\n');
  const rows=[];
  for(const [path,item] of Object.entries(document.paths))for(const method of ['get','post','put','patch','delete']) {
    const operation=item[method];if(!operation)continue;
    rows.push(`| \`${method.toUpperCase()} ${path}\` | \`${operation.operationId}\` | ${(operation['x-roles']||[]).join(', ')||'See controller/guards'} | Source contract only; runtime evidence recorded separately |`);
  }
  if(!attendanceOnly&&!authOnly)writeFileSync(new URL('../../../docs/api/PRODUCTION_ENDPOINT_INVENTORY.md',import.meta.url),
    `# Current source endpoint inventory\n\nGenerated from NestJS/OpenAPI metadata: ${operations} operations. Generation does not connect to the database or start the API. Source presence does not imply a deployed production flow. Business authority: [canonical API specification](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Current implementation evidence and pending integration gates: [spec conformance audit](SPEC_CONFORMANCE_AUDIT.md).\n\n| Method and route | NestJS operation ID | Role | Status |\n|---|---|---|---|\n${rows.join('\n')}\n`);
  console.log(`OpenAPI exported: ${operations} operations, ${Object.keys(document.components.schemas).length} schemas; ${fileURLToPath(output)}`);
  }
} finally {await app.close();}
