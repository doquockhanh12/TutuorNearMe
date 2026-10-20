import { readFileSync } from 'node:fs';
import { describe,expect,it } from 'vitest';

describe('Generated OpenAPI source contract',()=>{
  const api=JSON.parse(readFileSync(new URL('../../../docs/api/openapi.json',import.meta.url),'utf8'));
  it('documents every success/error schema and keeps references resolvable',()=>{
    let count=0;
    for(const item of Object.values(api.paths))for(const method of ['get','post','put','patch','delete']) {
      if(!item||typeof item!=='object'||!(method in item))continue;
      const operation=Reflect.get(item,method);count++;
      for(const [status,response] of Object.entries(operation.responses)) {
        if(!response||typeof response!=='object')throw new Error('Response metadata missing');
        if(status==='204'){expect(Reflect.get(response,'content')).toBeUndefined();continue;}
        expect(Reflect.get(response,'content')).toBeTruthy();
      }
    }
    expect(count).toBe(142);
    const refs=[...JSON.stringify(api).matchAll(/"\$ref":"#\/components\/schemas\/([^"/]+)"/g)].map(match=>match[1]);
    for(const ref of refs)expect(api.components.schemas).toHaveProperty(ref);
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
    expect(api.paths['/api/payments/intents'].post.description).toContain('STAGING SANDBOX ONLY');
  });
  it('pins strict immutable creation, safe text/review DTOs and real secure-cookie contract',()=>{
    expect(api.components.schemas.CreateMessageDto).toMatchObject({additionalProperties:false,required:['operationId','text']});
    expect(api.components.schemas.StartIdentityDto).toMatchObject({additionalProperties:false,required:['operationId']});
    expect(api.components.schemas.ApplyToClassDto.required).toContain('operationId');
    expect(api.components.schemas.CreateClassDto.properties).not.toHaveProperty('allowNegotiation');
    expect(api.components.securitySchemes.cookieAuth.name).toBe('__Host-tnm_access');
    expect(api.paths['/api/classes'].post.requestBody.content['application/json'].schema.oneOf).toHaveLength(2);
    expect(api.components.schemas.CompleteLessonDto.required).toContain('operationId');
    expect(api.components.schemas.UpdateLessonNotesDto.required).toEqual(expect.arrayContaining(['operationId','privateNote','expectedRevision']));
    expect(api.components.schemas.Lesson.properties).not.toHaveProperty('privateNote');
    expect(api.components.schemas.PrivateNoteUpdated.properties).not.toHaveProperty('privateNote');
    expect(api.components.schemas.CreateClassDto.properties).toHaveProperty('educationLevelIds');
    expect(api.components.schemas.TutorProfile.properties.user_addresses).toMatchObject({ type:'object', nullable:true });
    expect(api.components.schemas.TutorAvailability.properties.slots.items.properties.session_minutes_snapshot.nullable).toBe(true);
    expect(api.components.schemas.Lesson.properties.education_level_ids_snapshot).toMatchObject({type:'array',items:{format:'uuid'}});
    expect(api.components.schemas.Request.properties).toHaveProperty('availabilityWarnings');
    expect(api.components.schemas.Class.properties.request_id).toMatchObject({type:'string',format:'uuid',nullable:true});
    expect(api.components.schemas.TutorDetail.properties.users_tutor_profiles_user_idTousers.properties.id).toMatchObject({format:'uuid'});
    expect(api.components.schemas.TutorDiscovery.properties.data.items.properties.users_tutor_profiles_user_idTousers.properties).not.toHaveProperty('id');
    expect(api.paths['/api/tutors/me/subjects/{subjectId}'].patch.responses).not.toHaveProperty('200');
  });
});
