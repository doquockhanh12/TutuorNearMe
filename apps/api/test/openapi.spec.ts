import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { RequestMethod, type DynamicModule, type Type } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe,expect,it } from 'vitest';
import { addResponseContracts } from './openapi-responses.mjs';

const httpMethods = new Set(['GET','POST','PUT','PATCH','DELETE']);
const pathParts = (value: string | string[] = '') => Array.isArray(value) ? value : [value];

async function mountedOperations() {
  const { AppModule } = await import('../src/app.module.js');
  const pending: unknown[] = [AppModule];
  const visited = new Set<unknown>();
  const keys: string[] = [];
  for (const entry of pending) {
    const resolved = await entry as Type | DynamicModule;
    if (visited.has(resolved)) continue;
    visited.add(resolved);
    const dynamic = typeof resolved === 'object' ? resolved : undefined;
    const module = dynamic?.module ?? resolved;
    pending.push(...(Reflect.getMetadata(MODULE_METADATA.IMPORTS,module) ?? []),...(dynamic?.imports ?? []));
    const controllers: Type[] = [...(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS,module) ?? []),...(dynamic?.controllers ?? [])];
    for (const controller of controllers) {
      if (Reflect.getMetadata('swagger/apiExcludeController',controller)?.[0] === true) continue;
      const prefixes = pathParts(Reflect.getMetadata(PATH_METADATA,controller));
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (typeof handler !== 'function'||Reflect.getMetadata('swagger/apiExcludeEndpoint',handler)?.disable) continue;
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA,handler)];
        if (!httpMethods.has(method)) continue;
        for (const prefix of prefixes) for (const suffix of pathParts(Reflect.getMetadata(PATH_METADATA,handler))) {
          const route = `/api/${prefix}/${suffix}`.replace(/\/{2,}/g,'/').replace(/\/$/,'').replace(/:([\w]+)/g,'{$1}');
          keys.push(`${method} ${route}`);
        }
      }
    }
  }
  return keys;
}

const addedContracts=[
  ['TutorDocumentsController_remove','TutorCredentialDeletion'],
  ['AttendanceAppealsController_noShowRead','LessonNoShowSummary'],
  ['AttendanceAppealsController_intent','LessonNoShowEvidenceIntent'],
  ['AttendanceAppealsController_noShowAppeal','LessonNoShowAdjudication'],
  ['AttendanceAppealsController_appeal','LessonAttendanceAdjudication'],
  ['AttendanceDecisionsController_noShowEvidence','SignedLessonEvidence'],
  ['AttendanceDecisionsController_noShow','LessonNoShowAdjudication'],
  ['AttendanceDecisionsController_read','AdminLessonAttendanceCase'],
  ['AttendanceDecisionsController_evidence','SignedLessonEvidence'],
  ['AttendanceDecisionsController_decide','LessonAttendanceAdjudication'],
  ['TutorClassEvaluationController_read','TutorClassEvaluation'],
  ['AdminClassEvaluationController_evaluate','TutorClassEvaluation'],
  ['AppealsController_eligibleIssues','EligibleAppealIssues'],
  ['AppealsController_list','Appeals'],['AppealsController_detail','Appeal'],
  ['AppealsController_create','CreatedAppeal'],['AppealsController_respond','CreatedAppealResponse'],
] as const;

describe('Response mapping source helper',()=>{
  const document={components:{schemas:{} as Record<string,any>},paths:Object.fromEntries(addedContracts.map(([operationId])=>[
    `/contract/${operationId}`,{get:{operationId,responses:{'200':{description:'Success'}}}},
  ]))};
  addResponseContracts(document);
  it.each(addedContracts)('maps %s to its concrete %s response', (operationId,schema)=>{
    expect(document.paths[`/contract/${operationId}`].get.responses['200']).toMatchObject({
      content:{'application/json':{schema:{$ref:`#/components/schemas/${schema}`}}},
    });
    expect(document.components.schemas).toHaveProperty(schema);
  });
  it('keeps private Admin attendance coordinates out of participant no-show summaries and general Appeals',()=>{
    const schemas=document.components.schemas;
    expect(schemas.AdminLessonAttendanceCase.properties.events.items.properties).toHaveProperty('latitude');
    expect(schemas.AdminLessonAttendanceCase.properties.events.items.properties).toHaveProperty('longitude');
    for(const name of ['LessonNoShowSummary','Appeal','Appeals','CreatedAppeal','CreatedAppealResponse']) {
      expect(JSON.stringify(schemas[name])).not.toMatch(/"(?:latitude|longitude|object_path|storage_key|document_number_ciphertext)"/);
    }
    expect(schemas.LessonNoShowEvidenceIntent.required).toEqual(['lessonId','evidenceId','objectPath','status']);
    expect(schemas.CreatedAppealResponse.properties.evidence.items.properties).not.toHaveProperty('id');
  });
  it('describes class evaluation and separates official Rank, projection and Tutor Rewards',()=>{
    const fields=document.components.schemas.TutorClassEvaluation.properties;
    expect(fields.evaluationId.nullable).toBe(true);
    expect(fields.averageRating).toMatchObject({type:'number',nullable:true,minimum:1,maximum:10});
    expect(fields.evaluationComplete.type).toBe('boolean');
    expect(fields.assessmentStatus.enum).toEqual(['pending_financial_closeout','pending_class_maturity','pending_evidence_review','ready_for_admin','finalized']);
    expect(fields.rankEligible).toMatchObject({type:'boolean',nullable:true});
    expect(fields.badgeAssessment.properties.friendly.enum).toEqual(['passed','failed','no_data','pending']);
    expect(fields.penaltyPosted.enum).toEqual([false]);
    expect(fields.noShowPenaltyNumeratorMinor.type).toBe('string');
    expect(fields.noShowPenaltyDenominator.enum).toEqual(['10000']);
    expect(fields.noShowPenaltyBeneficiaryUserId.format).toBe('uuid');
    expect(fields.noShowPenaltyExactAmountMinor.nullable).toBe(true);
    expect(fields.rankPolicy.properties.contractWeeks.enum).toEqual([4]);
    expect(fields.rankPolicy.properties.failureWithProgress.enum).toEqual(['reset_progress']);
    expect(fields.rankProjection.properties.reconciliationRequired.type).toBe('boolean');
    expect(fields.rankProjection.properties.totalQualifiedWeeks).toEqual({type:'integer'});
    expect(fields.rankProjection.properties.projectedTotalQualifiedWeeks).toMatchObject({type:'integer',nullable:true});
    expect(fields.rankProjection.properties).not.toHaveProperty('annualReward');
    expect(fields).not.toHaveProperty('annualRewardPolicy');
    const rewards = document.components.schemas.TutorRewardsStatus.properties;
    expect(rewards.policy.properties.livePayoutEnabled.enum).toEqual([false]);
    expect(rewards.pool.properties).toHaveProperty('legacyEntitlementReconciliationRequired');
    expect(document.components.schemas.Request.properties).not.toHaveProperty('availabilityWarnings');
  });
});

describe('Generated OpenAPI source contract',()=>{
  const api=JSON.parse(readFileSync(new URL('../../../docs/api/openapi.json',import.meta.url),'utf8'));
  it('documents exclusive Super Admin settings and audit and read-only Finance fee snapshots',()=>{
    expect(api.paths['/api/admin/audit']).toBeUndefined();
    const settings=api.paths['/api/super-admin/settings'];
    expect(settings.get['x-roles']).toEqual(['super_admin']);
    expect(settings.patch['x-roles']).toEqual(['super_admin']);
    const input=settings.patch.requestBody.content['application/json'].schema;
    expect(input.required).toEqual(['platformFeeBps','revision','reason']);
    expect(input.additionalProperties).toBe(false);
    expect(input.properties.platformFeeBps).toMatchObject({type:'integer',minimum:0,maximum:10000});
    const audit=api.paths['/api/super-admin/audit'];
    expect(Object.keys(audit)).toEqual(['get']);
    expect(audit.get['x-roles']).toEqual(['super_admin']);
    expect(audit.get.parameters.filter((p:{in:string})=>p.in==='query').map((p:{name:string})=>p.name))
      .toEqual(['page','limit','actorId','actorRole','action','entityType','entityId','from','to']);
    expect(api.components.schemas.AdminClassReconciliation.properties.data.items.properties.platform_fee_bps_snapshot)
      .toMatchObject({type:'integer',nullable:true});
  });
  it('matches mounted AppModule operations and keeps response schemas resolvable',async()=>{
    const rebuilt = structuredClone(api);
    addResponseContracts(rebuilt);
    expect(api.components.schemas.TutorClassEvaluation).toEqual(rebuilt.components.schemas.TutorClassEvaluation);
    const operations:string[]=[];
    for(const [path,item] of Object.entries(api.paths))for(const method of ['get','post','put','patch','delete']) {
      if(!item||typeof item!=='object'||!(method in item))continue;
      const operation=Reflect.get(item,method);operations.push(`${method.toUpperCase()} ${path}`);
      const pathParameters=(operation.parameters??[]).filter(p=>p.in==='path'&&p.required).map(p=>p.name).sort();
      expect(pathParameters,`${method.toUpperCase()} ${path} path parameters`).toEqual([...path.matchAll(/\{([^}]+)\}/g)].map(m=>m[1]).sort());
      for(const [status,response] of Object.entries(operation.responses)) {
        if(!response||typeof response!=='object')throw new Error('Response metadata missing');
        if(status==='204'){expect(Reflect.get(response,'content')).toBeUndefined();continue;}
        expect(Reflect.get(response,'content')).toBeTruthy();
      }
    }
    const controllerRoutes=await mountedOperations();
    expect(new Set(controllerRoutes).size).toBe(controllerRoutes.length);
    expect(operations.sort()).toEqual(controllerRoutes.sort());
    const refs=[...JSON.stringify(api).matchAll(/"\$ref":"#\/components\/schemas\/([^"/]+)"/g)].map(match=>match[1]);
    for(const ref of refs)expect(api.components.schemas).toHaveProperty(ref);
  }, 30_000);
  it('exports all scoped media JSON contracts, without advertising the retired registration endpoints',()=>{
    const operations = Object.fromEntries(Object.values(api.paths).flatMap(item=>Object.values(item as Record<string,any>))
      .map(operation=>[operation.operationId,operation]));
    const expected = {
      CredentialReviewController_claim:'CredentialReviewTask', CredentialReviewController_current:'CredentialReviewTask',
      CredentialReviewController_decide:'CredentialReviewDecision', CredentialPublicationController_publish:'TutorCredential',
      PublishedCredentialsController_list:'PublishedTutorCredentials', TutorVideosController_list:'TutorVideos',
      TutorVideosController_createUploadIntent:'TutorVideoIntent', TutorVideosController_confirm:'TutorVideo',
      TutorVideosController_publish:'TutorVideo', TutorVideosController_remove:'TutorVideoRemoval',
      TutorPublishedVideosController_list:'PublishedTutorVideos', TutorVideoReviewsController_claim:'TutorVideoReviewTask',
      TutorVideoReviewsController_current:'TutorVideoReviewTask', TutorVideoReviewsController_decide:'TutorVideoReviewDecision',
    };
    for (const [id,schema] of Object.entries(expected)) {
      const status=id==='TutorVideosController_createUploadIntent'?'201':'200';
      expect(operations[id].responses[status].content['application/json'].schema.$ref).toBe(`#/components/schemas/${schema}`);
      expect(operations[id].security).toContainEqual({bearer:[]});
    }
    expect(operations.CredentialReviewController_current.responses['200'].description).toContain('body is empty');
    expect(operations.TutorVideoReviewsController_current.responses['200'].description).toContain('body is empty');
    expect(operations.TutorVideosController_confirm.responses['422'].description).toContain('VIDEO_CONTENT_INVALID');
    expect(api.components.schemas.PublishedTutorCredentials.properties.data.items.properties).not.toHaveProperty('fileName');
    expect(api.components.schemas.PublishedTutorVideos.properties.data.items.properties).not.toHaveProperty('fileName');
    expect(api.components.schemas.PublishedTutorVideos.properties.data.items.properties).not.toHaveProperty('canRemove');
    expect(api.components.schemas.TutorVideoReviewTask.properties.video.properties).not.toHaveProperty('title');
    for (const role of ['learner','tutor','csrf']) expect(api.paths[`/api/auth/register/${role}`]).toBeUndefined();
  });
  it('documents private binary media and separates complete, partial and unsatisfiable video ranges',()=>{
    const avatar=['/api/users/me/avatar/content','/api/users/{userId}/avatar/content'];
    const certificate=['/api/tutors/me/documents/{id}/content','/api/admin/tutor-credentials/reviews/{taskId}/evidence',
      '/api/tutors/{tutorId}/documents/{id}/content'];
    const video=['/api/tutors/me/videos/{id}/access','/api/tutors/{tutorId}/videos/{id}/access',
      '/api/admin/tutor-videos/reviews/{taskId}/access'];
    for(const [paths,types] of [[avatar,['image/jpeg','image/png']],[certificate,['application/pdf','image/jpeg','image/png']],
      [video,['video/mp4','video/webm']]])for(const path of paths){
      const operation=api.paths[path].get;
      const response=operation.responses['200'];
      expect(operation.security).toContainEqual({bearer:[]});
      expect(Object.keys(response.content).sort()).toEqual(types);
      for (const type of types) expect(response.content[type].schema).toEqual({type:'string',format:'binary'});
      expect(response.headers['Cache-Control'].schema.enum).toEqual(['private, no-store']);
      if(certificate.includes(path))expect(response.headers['Content-Security-Policy'].schema.enum).toEqual(["default-src 'none'; sandbox"]);
      if(video.includes(path)){
        expect(operation.parameters).toContainEqual(expect.objectContaining({in:'header',name:'Range',required:false}));
        expect(operation.responses['206'].headers).toHaveProperty('Content-Range');
        expect(operation.responses['206'].content).toEqual(response.content);
        expect(operation.responses['416']).toMatchObject({headers:{'Content-Range':expect.anything()},
          content:{'application/json':{schema:{$ref:'#/components/schemas/ApiError'}}}});
      }
      if(path.startsWith('/api/admin/'))expect(operation.parameters).toContainEqual(expect.objectContaining({in:'query',name:'leaseToken',required:true}));
    }
  });
  it('documents whole-course pre-match funding and explicit Learner payment consent',()=>{
    const fund=api.paths['/api/requests/{requestId}/fund'].post;
    expect(fund['x-roles']).toEqual(['learner']);
    expect(fund.description).toContain('100%');
    expect(api.components.schemas.RequestTuitionFunding.properties.amountMinor.type).toBe('string');
    expect(api.components.schemas.LearnerFundingConsentDto.required).toEqual(expect.arrayContaining(['operationId','paymentConsent']));
    expect(api.components.schemas.LearnerFundingConsentDto.properties.paymentConsent.enum).toEqual([true]);
    expect(api.paths['/api/wallet/me/escrows'].post.deprecated).toBe(true);
    expect(api.paths['/api/wallet/me/escrows'].post.responses).not.toHaveProperty('201');
  });
  it('documents separate owner support intake, private PNG evidence and the read-only Admin queue',()=>{
    const owner='/api/post-settlement-support',admin='/api/admin/post-settlement-support';
    const create=api.paths[owner].post, append=api.paths[`${owner}/{id}/evidence`].post;
    for(const operation of [create,append,api.paths[owner].get,api.paths[`${owner}/{id}`].get,api.paths[`${owner}/{id}/evidence/{evidenceId}`].get]) {
      expect(operation['x-roles']).toEqual(['learner','tutor']);
      expect(operation.description).toContain('business or limited session');
    }
    expect(create.requestBody.content['application/json'].schema.$ref).toBe('#/components/schemas/CreateSupportCaseDto');
    expect(api.components.schemas.CreateSupportCaseDto).toMatchObject({required:['operationId','requestId','content'],additionalProperties:false});
    expect(create.responses['201'].content['application/json'].schema.$ref).toBe('#/components/schemas/PostSettlementSupportReceipt');
    expect(append.parameters.filter((p:{name:string;in:string})=>p.in==='query'&&p.name==='operationId')).toEqual([
      expect.objectContaining({required:true,schema:expect.objectContaining({format:'uuid',pattern:expect.stringContaining('-4')})}),
    ]);
    expect(append.requestBody.content['multipart/form-data'].schema.$ref).toBe('#/components/schemas/UploadSupportEvidenceDto');
    expect(api.components.schemas.UploadSupportEvidenceDto).toMatchObject({required:['file'],additionalProperties:false});
    expect(append.responses['201'].content['application/json'].schema.$ref).toBe('#/components/schemas/PostSettlementSupportEvidence');
    for(const suffix of ['', '/{id}', '/{id}/evidence/{evidenceId}']) {
      expect(Object.keys(api.paths[admin+suffix])).toEqual(['get']);
      expect(api.paths[admin+suffix].get['x-roles']).toEqual(['admin']);
    }
    for(const base of [owner,admin]) {
      const download=api.paths[`${base}/{id}/evidence/{evidenceId}`].get.responses['200'];
      expect(download.content).toEqual({'image/png':{schema:{type:'string',format:'binary'}}});
      expect(download.headers['Cache-Control'].schema.example).toBe('private, no-store');
      expect(download.headers['Content-Disposition'].schema.example).toBe('attachment; filename="evidence.png"');
    }
  });
  it('keeps Admin, Super Admin and Wallet roles separate and documents fail-closed identity approval',()=>{
    expect(api.paths['/api/admin/dashboard'].get['x-roles']).toEqual(['admin']);
    expect(api.paths['/api/super-admin/admins'].get['x-roles']).toEqual(['super_admin']);
    expect(api.paths['/api/wallet/me'].get['x-roles']).toEqual(['learner','tutor']);
    expect(api.paths['/api/admin/identity/{id}/approve'].post.responses).not.toHaveProperty('201');
    expect(api.paths['/api/admin/identity/{id}/approve'].post.responses).not.toHaveProperty('200');
    expect(api.components.schemas.AdminIdentity.properties).not.toHaveProperty('storage_key');
    expect(api.components.schemas.AdminIdentity.properties).not.toHaveProperty('document_number_ciphertext');
  });
  it('documents sandbox financial operations and provider signature authentication explicitly',()=>{
    expect(api.paths['/api/payments/webhooks/provider'].post.security).toEqual([{providerTimestamp:[],providerSignature:[]}]);
    expect(api.paths['/api/payout-requests'].post['x-roles']).toEqual(['tutor']);
    expect(api.paths['/api/wallet/me/escrows'].post['x-roles']).toEqual(['learner']);
    expect(api.paths['/api/wallet/me/earnings'].get['x-roles']).toEqual(['tutor']);
    expect(api.paths['/api/admin/finance/disputes/{id}/resolve'].post['x-roles']).toEqual(['admin']);
    expect(api.paths['/api/wallet/me/escrows/{id}/settle'].post.responses).not.toHaveProperty('201');
    expect(api.components.schemas.CompletionSubmitDto.required).toEqual(expect.arrayContaining(['operationId','report','evidenceIds']));
    expect(api.components.schemas.SandboxOperation.properties.amountMinor.type).toBe('string');
    expect(api.components.schemas.SandboxOperation.properties).not.toHaveProperty('providerSecret');
    expect(api.paths['/api/payments/intents'].post.description).toContain('Staging uses the simulator');
    expect(api.paths['/api/payments/webhooks/payos'].post.security).toEqual([]);
    expect(api.paths['/api/payments/intents'].post.responses['201'].content['application/json'].schema.anyOf)
      .toEqual(expect.arrayContaining([{$ref:'#/components/schemas/PaymentTopup'}]));
  });
  it('pins strict immutable creation, safe text/review DTOs and real secure-cookie contract',()=>{
    expect(api.components.schemas.CreateMessageDto).toMatchObject({additionalProperties:false,required:['operationId','text']});
    expect(api.components.schemas.StartIdentityDto).toMatchObject({additionalProperties:false,required:['operationId']});
    expect(api.components.schemas.ApplyToClassDto.required).toContain('operationId');
    expect(api.components.schemas.CreateClassDto.properties).not.toHaveProperty('allowNegotiation');
    expect(api.components.securitySchemes.cookieAuth.name).toBe('__Host-tnm_access');
    expect(api.paths['/api/classes'].post.requestBody.content['application/json'].schema).toEqual({$ref:'#/components/schemas/CreateClassDto'});
    expect(api.paths['/api/classes'].post['x-roles']).toEqual(['learner']);
    expect(api.components.schemas.CompleteLessonDto.required).toContain('operationId');
    expect(api.components.schemas.UpdateLessonNotesDto.required).toEqual(expect.arrayContaining(['operationId','privateNote','expectedRevision']));
    expect(api.components.schemas.Lesson.properties).not.toHaveProperty('privateNote');
    expect(api.components.schemas.PrivateNoteUpdated.properties).not.toHaveProperty('privateNote');
    expect(api.components.schemas.CreateClassDto.properties).toHaveProperty('educationLevelIds');
    expect(api.components.schemas.TutorProfile.properties.user_addresses).toMatchObject({ type:'object', nullable:true });
    expect(api.components.schemas.TutorAvailability.properties.slots.items.properties.session_minutes_snapshot.nullable).toBe(true);
    expect(api.components.schemas.Lesson.properties.education_level_ids_snapshot).toMatchObject({type:'array',items:{format:'uuid'}});
    expect(api.components.schemas.Request.properties).not.toHaveProperty('availabilityWarnings');
    expect(api.components.schemas.Class.properties.request_id).toMatchObject({type:'string',format:'uuid',nullable:true});
    expect(api.components.schemas.TutorDetail.properties.users_tutor_profiles_user_idTousers.properties.id).toMatchObject({format:'uuid'});
    expect(api.components.schemas.TutorDiscovery.properties.data.items.properties.users_tutor_profiles_user_idTousers.properties).not.toHaveProperty('id');
    expect(api.paths['/api/tutors/me/subjects/{subjectId}'].patch.responses).not.toHaveProperty('200');
  });
  it('documents offering detail and bookmarks without private location fields',()=>{
    expect(api.paths['/api/tutors/{tutorId}/offerings/{offeringId}'].get.responses['200'].content['application/json'].schema)
      .toEqual({$ref:'#/components/schemas/OfferingDetail'});
    expect(api.paths['/api/users/me/saved-offerings'].get.responses['200'].content['application/json'].schema)
      .toEqual({$ref:'#/components/schemas/SavedOfferings'});
    const discovery=api.components.schemas.TutorDiscovery.properties.data.items;
    expect(discovery.properties.offeringId).toMatchObject({format:'uuid'});
    expect(discovery.properties.tutor_offerings).toMatchObject({minItems:1,maxItems:1});
    expect(api.components.schemas.Offering.properties).toHaveProperty('schedule');
    expect(api.components.schemas.Offering.properties).toHaveProperty('tutor_offering_skill_levels');
    expect(api.components.schemas.Class.properties).toHaveProperty('schedule');
    expect(api.components.schemas.Class.properties).toHaveProperty('class_post_skill_levels');
    for(const name of ['OfferingDetail','TutorDiscovery','SavedOfferings']) {
      expect(JSON.stringify(api.components.schemas[name])).not.toMatch(/"(?:latitude|longitude|address_line|storage_key)"/);
    }
    expect(api.components.schemas.SavedOfferings.properties.data.items.properties.offeringId).toMatchObject({format:'uuid'});
  });
  it('separates queued scheduling receipts from confirmed acceptance and retires shared availability',()=>{
    for(const path of ['/api/requests/{requestId}/accept','/api/classes/{classId}/applications/{applicationId}/accept']) {
      expect(api.paths[path].post.responses['200'].content['application/json'].schema).toEqual({$ref:'#/components/schemas/SchedulingReceipt'});
    }
    expect(api.paths['/api/requests/{requestId}/scheduling'].get.operationId).toBe('ClassesController_schedulingStatus');
    expect(api.paths['/api/requests/{requestId}/scheduling'].get.responses['200'].content['application/json'].schema)
      .toEqual({$ref:'#/components/schemas/SchedulingReceipt'});
    expect(api.components.schemas.SchedulingReceipt.properties.status.enum).toEqual(['queued','processing','completed','failed']);
    expect(api.paths['/api/commercial-offers/{offerId}/accept'].post.responses['200'].content['application/json'].schema)
      .toEqual({$ref:'#/components/schemas/OfferAcceptance'});
    expect(api.components.schemas.OfferAcceptance.oneOf).toHaveLength(2);
    for(const path of ['/api/tutors/me/availability','/api/tutors/{tutorId}/availability']) {
      const operation=api.paths[path].get;
      expect(operation.deprecated).toBe(true);
      expect(operation.responses).not.toHaveProperty('200');
      expect(operation.responses['410'].content['application/json'].schema).toEqual({$ref:'#/components/schemas/ApiError'});
    }
    expect(api.components.schemas.CreateClassDto.required).toContain('schedule');
    expect(api.components.schemas.CreateClassDto.properties).not.toHaveProperty('slots');
    expect(api.components.schemas.CreateClassRequestDto.properties).toHaveProperty('scheduleSlotIds');
    expect(api.components.schemas.CreateClassRequestDto.properties).not.toHaveProperty('availabilitySlotIds');
  });
  it('documents HERE search limits, null estimates and private location boundaries',()=>{
    for(const path of ['/api/tutors','/api/classes']) {
      const operation=api.paths[path].get;
      const radius=operation.parameters.find((p: {name:string})=>p.name==='maxDistanceKm');
      expect(radius.schema).toMatchObject({type:'number',minimum:0.1,maximum:200});
      expect(operation.parameters.find((p: {name:string})=>p.name==='sort').schema.enum).toContain('distance_asc');
      expect(operation.responses['422'].content['application/json'].schema).toEqual({$ref:'#/components/schemas/ApiError'});
    }
    for(const item of [api.components.schemas.TutorDiscovery.properties.data.items,api.components.schemas.Class]) {
      expect(item.properties.distanceKm).toMatchObject({type:'number',nullable:true});
      expect(item.properties.travelMinutes).toMatchObject({type:'integer',nullable:true});
      expect(JSON.stringify(item)).not.toMatch(/"(?:latitude|longitude|address_line|address_id)"/);
    }
  });
  it('documents private attendance capture, class-end financial windows and ten-point ratings',()=>{
    expect(api.paths['/api/lessons/{id}/attendance'].post.responses['200'].content['application/json'].schema)
      .toEqual({$ref:'#/components/schemas/LessonAttendance'});
    expect(api.paths['/api/lessons/{id}/attendance/evidence/upload-intent'].post.responses['201'].content['application/json'].schema)
      .toEqual({$ref:'#/components/schemas/AttendanceCapture'});
    expect(api.components.schemas.LessonAttendanceDto.required).toEqual(expect.arrayContaining(['operationId','captureId','captureNonce']));
    const completion=api.components.schemas.LessonCompletion.properties;
    expect(completion.financialWindow.properties.settlementPolicy.enum).toEqual(['class_end_plus_24_hours']);
    expect(completion.attendance.properties.events.items.properties.distanceM).toMatchObject({type:'number',nullable:true});
    expect(completion.attendance.properties).toHaveProperty('lateSeconds');
    expect(JSON.stringify(completion.attendance)).not.toMatch(/"(?:latitude|longitude|accuracyM|object_path)"/);
    expect(api.components.schemas.CompletionReviewDto.properties.rating).toMatchObject({minimum:1,maximum:10});
    expect(api.components.schemas.Reviews.properties.data.items.properties.rating).toMatchObject({minimum:1,maximum:10});
    expect(completion.assessment.properties.rating).toMatchObject({minimum:1,maximum:10});
  });
});
