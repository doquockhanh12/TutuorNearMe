import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import { EkycUploadGrantService } from './ekyc-upload-grant.service.js';
import { authRequestScope } from '../auth/auth-scope.js';

const id = '11111111-1111-4111-8111-111111111111';
const authId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
const verificationId = '44444444-4444-4444-8444-444444444444';
const nonce = '55555555-5555-4555-8555-555555555555';
const transactionId = '66666666-6666-4666-8666-666666666666';
const key = randomBytes(32).toString('base64');
const proxyKey = randomBytes(32).toString('base64');
const active = { userId: id, authUserId: authId, sessionId, role: 'learner', expiresAt: Math.floor(Date.now() / 1000) + 7200 };

function harness() {
  const entries: Record<string, string> = {
    EKYC_UPLOAD_GRANT_SIGNING_KEY: key,
    EKYC_PROXY_AUTH_SECRET: proxyKey,
    EKYC_UPLOAD_GRANT_TTL_SECONDS: '300',
    EKYC_DOCUMENT_UPLOAD_GATEWAY_URL: 'https://document-upload.example.test',
  };
  const config = { get: vi.fn((name: string) => entries[name]) };
  const identity = { getVerificationChallenge: vi.fn().mockResolvedValue({ verificationId, challengeNonce: nonce }),
    getVerificationStatus: vi.fn().mockResolvedValue({ verificationStatus: 'in_progress',
      session: { verificationId, documentCompleted: false } }) };
  const verification = { bindTransaction: vi.fn().mockResolvedValue(undefined), captureIntent: vi.fn().mockResolvedValue({}) };
  const transport = { request: vi.fn().mockResolvedValue({ transactionId, tag: nonce }) };
  const sessions = { resolveAccountPrincipal: vi.fn(async (_identity:unknown,expiresAt:number)=>({...active,expiresAt,context:transactionId,grantId:nonce,loginMethod:'email_password',credentialRevision:'1',grantRevision:'1'})) };
  const users = { findAccountByAuthUserId: vi.fn().mockResolvedValue({ id, role: 'learner', status: 'active' }) };
  const service = new EkycUploadGrantService(config as never, identity as never,
    verification as never, transport as never, sessions as never, users as never);
  return { service, entries, identity, verification, transport, sessions, users };
}

async function grant(h: ReturnType<typeof harness>) {
  const issued = await h.service.issue(active as never, verificationId, nonce,
    new Date(Date.now() + 600_000).toISOString());
  expect(issued.serviceUrl).toBe('https://document-upload.example.test');
  expect(issued.httpHeaders['X-Kyc-Verification-Id']).toBe(verificationId);
  return issued.httpHeaders.Authorization;
}

function headers(token: string, path = '/api/v2/transaction/start') {
  return { internalKey: proxyKey, authorization: token, verificationId,
    uploadMethod: 'POST', uploadPath: path };
}

describe('Document upload auth, source-only', () => {
  it('binds the exact canonical account principal inside a verified internal proxy request for transactional revalidation', async () => {
    const h=harness(),token=await grant(h);
    await authRequestScope.run({},async()=>{
      await h.service.authorize(headers(token));
      const principal=authRequestScope.getStore()?.principal;
      expect(principal).toMatchObject({userId:id,authUserId:authId,sessionId,context:transactionId,grantId:nonce});
      expect(principal?.expiresAt).toBeLessThanOrEqual(Math.floor(Date.now()/1000)+300);
      expect(principal).not.toHaveProperty('authTransport');
    });
    expect(authRequestScope.getStore()).toBeUndefined();
  });
  it('issues a short-lived dedicated grant and authenticates start without parsing a package', async () => {
    const h = harness(); const token = await grant(h);
    await expect(h.service.authorize(headers(token))).resolves.toBeUndefined();
    expect(h.sessions.resolveAccountPrincipal).toHaveBeenCalledWith({ accountId: id, authUserId: authId, sessionId },expect.any(Number));
    expect(h.users.findAccountByAuthUserId).toHaveBeenCalledWith(id, authId);
    expect(h.verification.bindTransaction).not.toHaveBeenCalled();
    expect(h.transport.request).not.toHaveBeenCalled();
    expect(token).not.toContain('app-jwt');
  });
  it('binds only an existing transaction owned by the same challenge', async () => {
    const h = harness(); const token = await grant(h);
    await h.service.authorize(headers(token, `/api/v2/transaction/${transactionId}`));
    expect(h.transport.request).toHaveBeenCalledWith('REGULA_DOCUMENT_URL', `/api/v2/transaction/${transactionId}`);
    expect(h.verification.bindTransaction).toHaveBeenCalledWith(id, verificationId, 'document', transactionId);
  });
  it('does not authorize the other role of the same Auth UID', async () => {
    const h = harness(), token = await grant(h);
    h.users.findAccountByAuthUserId.mockResolvedValue({ id: randomUUID(), role: 'tutor', status: 'active' });
    await expect(h.service.authorize(headers(token))).rejects.toMatchObject({ status: 403 });
    expect(h.verification.bindTransaction).not.toHaveBeenCalled();
    expect(h.identity.getVerificationChallenge).not.toHaveBeenCalled();
  });
  it('rejects cross-transaction substitution and leaves binding untouched', async () => {
    const h = harness(); const token = await grant(h);
    h.transport.request.mockResolvedValue({ transactionId, tag: randomUUID() });
    await expect(h.service.authorize(headers(token, `/api/v2/transaction/${transactionId}`))).rejects.toMatchObject({ status: 403 });
    expect(h.verification.bindTransaction).not.toHaveBeenCalled();
  });
  it('rejects wrong internal proxy secret, non-POST routes, invalid paths and wrong verification ID', async () => {
    const h = harness(); const token = await grant(h);
    await expect(h.service.authorize({ ...headers(token), internalKey: createHash('sha256').update('wrong').digest('base64') })).rejects.toMatchObject({ status: 401 });
    await expect(h.service.authorize({ ...headers(token), uploadMethod: 'GET' })).rejects.toMatchObject({ status: 401 });
    await expect(h.service.authorize({ ...headers(token), verificationId: nonce })).rejects.toMatchObject({ status: 401 });
    await expect(h.service.authorize(headers(token, '/api/v2/transaction/../admin'))).rejects.toMatchObject({ status: 403 });
    expect(h.verification.bindTransaction).not.toHaveBeenCalled();
  });
  it('rejects logged-out sessions, suspended accounts and a rotated challenge', async () => {
    const h = harness(); const token = await grant(h);
    h.sessions.resolveAccountPrincipal.mockRejectedValueOnce(new Error('revoked'));
    await expect(h.service.authorize(headers(token))).rejects.toThrow('revoked');
    h.users.findAccountByAuthUserId.mockResolvedValueOnce({ id, role: 'learner', status: 'locked' });
    await expect(h.service.authorize(headers(token))).rejects.toMatchObject({ status: 403 });
    h.identity.getVerificationChallenge.mockResolvedValueOnce({ verificationId, challengeNonce: randomUUID() });
    await expect(h.service.authorize(headers(token))).rejects.toMatchObject({ status: 403 });
  });
  it('fails closed without signing configuration or valid configured TTL', async () => {
    const h = harness(); delete h.entries.EKYC_UPLOAD_GRANT_SIGNING_KEY;
    await expect(h.service.issue(active as never, verificationId, nonce, new Date(Date.now() + 600000).toISOString()))
      .rejects.toMatchObject({ status: 503 });
    h.entries.EKYC_UPLOAD_GRANT_SIGNING_KEY = key;
    h.entries.EKYC_UPLOAD_GRANT_TTL_SECONDS = '999999';
    await expect(h.service.issue(active as never, verificationId, nonce, new Date(Date.now() + 600000).toISOString()))
      .rejects.toMatchObject({ status: 503 });
  });
  it('requires independent signing/internal secrets before issuing grants', async () => {
    const h = harness();
    delete h.entries.EKYC_PROXY_AUTH_SECRET;
    await expect(grant(h)).rejects.toMatchObject({ status: 503 });
    h.entries.EKYC_PROXY_AUTH_SECRET = key;
    await expect(grant(h)).rejects.toMatchObject({ status: 503 });
  });
  it.each(['completed', 'processing', 'expired'])('blocks further uploads when document capture is %s', async state => {
    const h = harness(), token = await grant(h);
    h.identity.getVerificationStatus.mockResolvedValue({ verificationStatus: state === 'completed' ? 'in_progress' : state,
      session: { verificationId, documentCompleted: state === 'completed' } });
    await expect(h.service.authorize(headers(token, `/api/v2/transaction/${transactionId}`)))
      .rejects.toMatchObject({ status: 403, response: { code: 'KYC_UPLOAD_SESSION_CLOSED' } });
    expect(h.transport.request).not.toHaveBeenCalled();
    expect(h.verification.bindTransaction).not.toHaveBeenCalled();
  });
  it('caps grant expiry to the authenticated JWT and never issues an expired grant', async () => {
    const h = harness(), expiry = Math.floor(Date.now() / 1000) + 20;
    const result = await h.service.issue({ ...active, expiresAt: expiry } as never, verificationId, nonce,
      new Date(Date.now() + 600_000).toISOString());
    expect(Date.parse(result.grantExpiresAt)).toBe(expiry * 1000);
    await expect(h.service.issue({ ...active, expiresAt: expiry - 40 } as never, verificationId, nonce,
      new Date(Date.now() + 600_000).toISOString())).rejects.toMatchObject({ status: 401 });
  });
  it.each(['expired', 'missing_exp', 'wrong_audience', 'future', 'overlong', 'bad_signature'])('rejects %s grants before database or provider access', async mode => {
    const h = harness(), now = Math.floor(Date.now() / 1000);
    const jwt = new SignJWT({ authSub: authId, sessionId, verificationId, challengeNonce: nonce,
      phase: 'document', scope: 'document:start document:upload' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setSubject(id).setJti(randomUUID())
      .setIssuer('tutornearme-ekyc-upload')
      .setAudience(mode === 'wrong_audience' ? 'somewhere-else' : 'regula-document-upload-proxy')
      .setIssuedAt(now).setNotBefore(mode === 'future' ? now + 30 : now);
    if (mode !== 'missing_exp') jwt.setExpirationTime(mode === 'expired' ? now - 1 : now + (mode === 'overlong' ? 601 : 300));
    const token = await jwt.sign(mode === 'bad_signature' ? randomBytes(32) : Buffer.from(key, 'base64'));
    await expect(h.service.authorize(headers(`Bearer ${token}`))).rejects.toMatchObject({ status: 401 });
    expect(h.sessions.resolveAccountPrincipal).not.toHaveBeenCalled();
    expect(h.transport.request).not.toHaveBeenCalled();
  });
});

describe('Scoped Face gateway grant',()=>{
  it('rejects structured identity claims rather than coercing arrays into UUID strings',async()=>{
    const h=harness(),now=Math.floor(Date.now()/1000);
    const token=await new SignJWT({authSub:[authId],sessionId,verificationId,challengeNonce:nonce,phase:'face',scope:'face:start face:upload'})
      .setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer('tutornearme-ekyc-upload').setAudience('regula-face-upload-proxy')
      .setSubject(id).setJti(randomUUID()).setIssuedAt(now).setNotBefore(now).setExpirationTime(now+300).sign(Buffer.from(key,'base64'));
    await expect(h.service.authorizeFace(headers(`Bearer ${token}`,'/api/v2/liveness'))).rejects.toMatchObject({status:401});
    expect(h.sessions.resolveAccountPrincipal).not.toHaveBeenCalled();
    expect(h.verification.captureIntent).not.toHaveBeenCalled();
  });
  it('isolates Face and Document JWTs and verifies active challenge',async()=>{
    const h=harness(), g=await h.service.issueFace(active as never,verificationId,nonce,new Date(Date.now()+600000).toISOString());
    const req=headers(g.httpHeaders.Authorization,'/api/v2/liveness');
    await expect(h.service.authorizeFace(req)).resolves.toBeUndefined();
    expect(h.verification.captureIntent).toHaveBeenCalledWith(id,verificationId,'face');
    await expect(h.service.authorize(req)).rejects.toMatchObject({status:401});
    await expect(h.service.authorizeFace({...req,uploadPath:'/api/v2/transaction/start'})).rejects.toMatchObject({status:403});
    const doc=await grant(h);
    await expect(h.service.authorizeFace(headers(doc,'/api/v2/liveness'))).rejects.toMatchObject({status:401});
    h.identity.getVerificationChallenge.mockResolvedValue({verificationId,challengeNonce:randomUUID()});
    await expect(h.service.authorizeFace(req)).rejects.toMatchObject({status:403});
  });
});
