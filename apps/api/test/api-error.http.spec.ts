import { BadRequestException, Controller, Get, ForbiddenException, Logger, Param, ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiErrorFilter } from '../src/common/api-error.filter.js';

@Controller('errors')
class ErrorsController {
  @Get('private') privateFailure() { throw new Error('secret-token-canary SELECT cccd FROM identity'); }
  @Get('policy') policy() { throw new ForbiddenException({code:'IDENTITY_VERIFICATION_REQUIRED',message:'Identity verification is required'}); }
  @Get('retry') retry() { throw Object.assign(new Error('private SQL statement'),{code:'P2010',meta:{code:'40001'}}); }
  @Get('adapter/:code') adapter(@Param('code') code: string) { throw { code: 'P2010', meta: {
    driverAdapterError: { cause: { originalCode: code, originalMessage: 'secret-canary SELECT private_table' } },
  } }; }
  @Get('password') password() { throw new BadRequestException({ code: 'INVALID_NEW_PASSWORD', message: 'New password does not meet the password requirements' }); }
  @Get('cleanup') cleanup() { throw new ServiceUnavailableException({code:'AUTH_SESSION_CLEANUP_UNCONFIRMED',message:'private-value-canary'}); }
  @Get('nfc/:code') nfc(@Param('code') code: string) { throw new ServiceUnavailableException({ code, message: 'private-certificate-path-canary', sealed: 'private-proof-canary' }); }
  @Get('cleanup-state') cleanupState() { throw new ServiceUnavailableException({ code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED',
    passwordUpdate: 'not_started', operationErrorCode: 'AUTH_SESSION_VALIDATION_UNAVAILABLE',
    sessionCleanup: { local: 'not_confirmed', upstream: 'confirmed' }, token: 'private-canary' },
    { cause: new ServiceUnavailableException({ code: 'AUTH_SESSION_VALIDATION_UNAVAILABLE', stage: 'session_lookup' },
      { cause: Object.assign(new Error('secret-canary SELECT private_table'), { code: 'XX000' }) }) }); }
  @Get('revocation') revocation() { throw new ServiceUnavailableException({localRevocation:'committed',upstreamRevocation:{status:'not_confirmed',reason:'upstream_unavailable'},token:'secret-token-canary'}); }
  @Get('provisioning-reconciliation') provisioningReconciliation() { throw new ServiceUnavailableException({
    code:'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED', message:'private SQL SELECT provisioning_secrets',
    retryable:false, databaseUrl:'secret-database-url',
  }); }
  @Get('untrusted-5xx-code') untrusted5xxCode() { throw new ServiceUnavailableException({
    code:'ARBITRARY_PRIVATE_FAILURE_CODE', message:'private SQL SELECT credentials', retryable:true,
  }); }
  @Get('provider-delivery-pending') providerDeliveryPending() { throw new ServiceUnavailableException({
    code:'SANDBOX_PROVIDER_DELIVERY_PENDING', message:'private-canary SELECT provider_credentials', token:'secret-canary',
  }); }
}
describe('Safe unified API errors over HTTP',()=>{
  let app:INestApplication;
  beforeAll(async()=>{ const module=await Test.createTestingModule({controllers:[ErrorsController]}).compile();
    app=module.createNestApplication();app.useGlobalFilters(new ApiErrorFilter());await app.init(); });
  afterAll(async()=>{await app.close();});
  it('never exposes raw SQL, stack or credentials on an unexpected failure',async()=>{
    const result=await request(app.getHttpServer()).get('/errors/private').expect(500);
    expect(result.body).toMatchObject({statusCode:500,code:'INTERNAL_ERROR',message:'Service temporarily unavailable'});
    expect(JSON.stringify(result.body)).not.toMatch(/canary|cccd|SELECT|stack/);
    expect(result.body.requestId).toMatch(/^[0-9a-f-]{36}$/);expect(result.headers['cache-control']).toBe('no-store');
  });
  it('retains policy codes and safe existing HTTP error fields',async()=>{
    expect((await request(app.getHttpServer()).get('/errors/policy').expect(403)).body)
      .toMatchObject({statusCode:403,error:'Forbidden',code:'IDENTITY_VERIFICATION_REQUIRED'});
  });
  it('treats malformed JSON as invalid input without exposing the supplied body',async()=>{
    const result=await request(app.getHttpServer()).get('/errors/private').set('Content-Type','application/json').send('{"private":"canary"').expect(400);
    expect(result.body.code).toBe('INVALID_INPUT');expect(JSON.stringify(result.body)).not.toContain('canary');
  });
  it('maps concurrency errors to a retry conflict without exposing SQL',async()=>{
    const result=await request(app.getHttpServer()).get('/errors/retry').expect(409);
    expect(result.body.code).toBe('CONFLICT');expect(JSON.stringify(result.body)).not.toContain('private');
  });
  it.each(['23505','23P01','40001','40P01'])('maps Prisma adapter SQLSTATE %s over HTTP without diagnostic details',async code=>{
    const result=await request(app.getHttpServer()).get(`/errors/adapter/${code}`).expect(409);
    expect(result.body).toMatchObject({statusCode:409,error:'Conflict',code:'CONFLICT'});
    expect(Object.keys(result.body).sort()).toEqual(['statusCode','error','code','message','requestId'].sort());
    expect(JSON.stringify(result.body)).not.toMatch(/secret|SELECT|driverAdapterError|P2010/);
  });
  it('returns a stable invalid-new-password envelope without classifying it as authentication failure',async()=>{
    const result=await request(app.getHttpServer()).get('/errors/password').expect(400);
    expect(result.body).toMatchObject({statusCode:400,error:'Bad Request',code:'INVALID_NEW_PASSWORD'});
    expect(result.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
  it.each(['KYC_NFC_TRUST_NOT_CONFIGURED','KYC_NFC_VERIFIER_UNAVAILABLE','KYC_NFC_VERIFIER_TIMEOUT','KYC_NFC_VERIFIER_BUSY','KYC_NFC_STORAGE_INTEGRITY'])('exposes safe NFC classification %s without private evidence', async code => {
    const result = await request(app.getHttpServer()).get('/errors/nfc/' + code).expect(503);
    expect(result.body.code).toBe(code); expect(result.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(result.body)).not.toMatch(/canary|certificate-path|sealed/);
  });
  it.each(['VIDEO_PROCESSING_PENDING','VIDEO_PLAYBACK_CAPACITY','VIDEO_PROCESSING_FAILED'])('preserves bounded media recovery code %s without technical details', async code => {
    const result = await request(app.getHttpServer()).get('/errors/nfc/' + code).expect(503);
    expect(result.body.code).toBe(code);
    expect(JSON.stringify(result.body)).not.toMatch(/canary|certificate-path|sealed/);
    if(code!=='VIDEO_PROCESSING_FAILED')expect(result.headers['retry-after']).toBe('2');
    if(code==='VIDEO_PROCESSING_PENDING')expect(result.body.message).toContain('same operationId');
  });
  it('exposes the allowlisted provisioning reconciliation contract without arbitrary 5xx details', async () => {
    const result = await request(app.getHttpServer()).get('/errors/provisioning-reconciliation').expect(503);
    expect(result.body).toMatchObject({
      statusCode:503,
      code:'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED',
      message:'Provisioning state requires administrator review and reconciliation before retrying',
      retryable:false,
    });
    expect(result.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(result.body)).not.toMatch(/private|SELECT|credentials|databaseUrl/);
  });
  it('redacts arbitrary 5xx codes and messages, even when retryable is supplied', async () => {
    const result = await request(app.getHttpServer()).get('/errors/untrusted-5xx-code').expect(503);
    expect(result.body).toMatchObject({
      statusCode:503,
      code:'SERVICE_UNAVAILABLE',
      message:'Service temporarily unavailable',
    });
    expect(result.body.retryable).toBeUndefined();
    expect(JSON.stringify(result.body)).not.toMatch(/ARBITRARY|private|SELECT|credentials/);
  });
  it('preserves the safe provider pending classification for same-payment retry without provider details', async () => {
    const result = await request(app.getHttpServer()).get('/errors/provider-delivery-pending').expect(503);
    expect(result.body).toMatchObject({code:'SANDBOX_PROVIDER_DELIVERY_PENDING',
      message:'Provider result is not confirmed; reload or retry processing the same payment'});
    expect(result.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(result.body)).not.toMatch(/private|canary|SELECT|credentials|token/);
  });
  it('reports uncertain Auth completion and confirmed local revocation without tokens',async()=>{
    expect((await request(app.getHttpServer()).get('/errors/cleanup').expect(503)).body.message).toContain('may have completed');
    const result=await request(app.getHttpServer()).get('/errors/revocation').expect(503);
    expect(result.body).toMatchObject({localRevocation:'committed',upstreamRevocation:{status:'not_confirmed',reason:'upstream_unavailable'}});
    expect(JSON.stringify(result.body)).not.toContain('canary');
  });
  it('exposes only allowlisted operation state and logs safe diagnostic codes with requestId', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    try {
      const result = await request(app.getHttpServer()).get('/errors/cleanup-state').expect(503);
      expect(result.body).toMatchObject({ passwordUpdate: 'not_started', operationErrorCode: 'AUTH_SESSION_VALIDATION_UNAVAILABLE',
        sessionCleanup: { local: 'not_confirmed', upstream: 'confirmed' } });
      const serialized = JSON.stringify(logged.mock.calls);
      expect(serialized).toContain(result.body.requestId);
      expect(serialized).toContain('XX000');
      expect(serialized).toContain('session_lookup');
      expect(serialized + JSON.stringify(result.body)).not.toMatch(/canary|SELECT|private_table|stack/);
    } finally { logged.mockRestore(); }
  });
});
