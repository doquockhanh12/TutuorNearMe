import request from 'supertest';
import { UnauthorizedException } from '@nestjs/common';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ACCOUNT_HEADERS,ACCOUNT_ID,AUTH_USER_ID,CONTEXT_ID,FRONTEND_ORIGIN,NEW_TOKENS,SESSION_ID,createAuthTestApp,validAccountRow } from './auth-test-app.js';

type Harness=Awaited<ReturnType<typeof createAuthTestApp>>;
let harness:Harness;
const ACCESS_COOKIE='tnm_access_dev=valid-access';
const LOGIN_PAYLOAD={email:'learner@example.com',password:'example-password'};
const operationId='66666666-6666-4666-8666-666666666666';
const MUTATION_PATH='/api/test-auth/mutation',ADMIN_PATH='/api/test-auth/admin-mutation';
const server=()=>harness.app.getHttpServer();
const bearerPost=(path=MUTATION_PATH)=>request(server()).post(path).set('Authorization','Bearer valid-access').set(ACCOUNT_HEADERS);
async function csrfPair(authenticated=false){
 const response=await request(server()).get(authenticated?'/api/auth/csrf/session':'/api/auth/csrf')
  .set(authenticated?{Cookie:ACCESS_COOKIE,...ACCOUNT_HEADERS}:{});
 expect(response.status).toBe(200);
 const cookie=(response.headers['set-cookie'] as unknown as string[]).find(v=>v.startsWith('tnm_csrf_dev='));
 if(!cookie)throw new Error('CSRF cookie missing');
 return{cookie:cookie.split(';')[0],token:response.body.csrfToken as string};
}
const browserPost=(path:string,cookie:string,token:string)=>request(server()).post(path).set(ACCOUNT_HEADERS)
 .set('Origin',FRONTEND_ORIGIN).set('Cookie',cookie).set('X-CSRF-Token',token);

// Real Nest guards, CSRF and AccountSessionService binding checks; decoder/provider/DB adapters are mocked.
describe('Auth V5 HTTP security',()=>{
 beforeEach(async()=>{harness=await createAuthTestApp();});
 afterEach(async()=>{await harness?.app.close();vi.restoreAllMocks();});
 describe('Authentication for reads',()=>{
  it('denies unauthenticated requests',async()=>expect((await request(server()).get('/api/auth/me')).status).toBe(401));
  it.each(['cookie','bearer'] as const)('accepts verified %s application sessions and returns pinned context',async transport=>{
   const response=await request(server()).get('/api/auth/me').set(transport==='cookie'?{Cookie:ACCESS_COOKIE}:{Authorization:'Bearer valid-access'});
   expect(response.status).toBe(200);expect(response.body).toEqual({user:{id:ACCOUNT_ID,role:'learner'},context:{accountId:ACCOUNT_ID,context:CONTEXT_ID},accessScope:'business'});
   expect(harness.users.findAccountByAuthUserId).not.toHaveBeenCalled();
   expect(harness.prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('auth_v5_session_lookup');
  });
  it.each(['Bearer invalid-access','Bearer raw-supabase-access','Basic abc','Bearer one two'])('rejects invalid/raw/malformed credentials (%s)',async authorization=>{
   expect((await request(server()).get('/api/auth/me').set('Authorization',authorization)).status).toBe(401);
  });
  it('rejects mixed Bearer and Cookie before JWT decoding',async()=>{
   expect((await request(server()).get('/api/auth/me').set('Authorization','Bearer valid-access').set('Cookie',ACCESS_COOKIE)).status).toBe(401);
   expect(harness.verifier.verifyAccessToken).not.toHaveBeenCalled();
  });
  it('rejects unknown or suspended accounts removed by the authoritative account lookup',async()=>{
   harness.prisma.$queryRaw.mockResolvedValue([]);expect((await request(server()).get('/api/auth/me').set('Cookie',ACCESS_COOKIE)).status).toBe(401);
  });
  it('rejects unauthorized application roles',async()=>{
   harness.prisma.$queryRaw.mockResolvedValue([{...validAccountRow,role:'superuser'}]);
   expect((await request(server()).get('/api/auth/me').set('Cookie',ACCESS_COOKIE)).status).toBe(401);
  });
  it('does not return JWT from /me',async()=>{
   const response=await request(server()).get('/api/auth/me').set('Cookie',ACCESS_COOKIE);
   expect(response.status).toBe(200);expect(response.body.tokens).toBeUndefined();
   expect(response.body.accessToken).toBeUndefined();expect(response.body.refreshToken).toBeUndefined();expect(response.headers['cache-control']).toBe('no-store');
  });
 });
 describe('Bearer protected mutations and account context',()=>{
  it('allows a verified Bearer POST without CSRF',async()=>{
   const response=await bearerPost().send({});expect(response.status).toBe(200);
   expect(response.body).toEqual({accepted:true,userId:ACCOUNT_ID,role:'learner',transport:'bearer'});expect(harness.mutations).toHaveBeenCalledOnce();
  });
  it('rejects POST without credentials',async()=>{expect((await request(server()).post(MUTATION_PATH).set(ACCOUNT_HEADERS).send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();});
  it('rejects an invalid Bearer POST',async()=>{expect((await request(server()).post(MUTATION_PATH).set(ACCOUNT_HEADERS).set('Authorization','Bearer invalid-access').send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();});
  it('rejects mixed Cookie and Bearer on POST',async()=>{expect((await bearerPost().set('Cookie',ACCESS_COOKIE).send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();});
  it.each([{Origin:'https://evil.example'},{'Sec-Fetch-Site':'cross-site'}])('rejects foreign browser metadata (%#)',async headers=>{
   expect((await bearerPost().set(headers).send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();
  });
  it('rejects suspended users before mutation',async()=>{harness.prisma.$queryRaw.mockResolvedValue([]);expect((await bearerPost().send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();});
  it('rejects missing account context on business routes',async()=>{expect((await request(server()).post(MUTATION_PATH).set('Authorization','Bearer valid-access').send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();});
  it.each([{'X-Account-Id':AUTH_USER_ID},{'X-Account-Context':SESSION_ID}])('rejects stale or forged account context (%#)',async headers=>{
   expect((await bearerPost().set(headers).send({})).status).toBe(409);expect(harness.mutations).not.toHaveBeenCalled();
  });
 });
 describe('Session revocation and validity',()=>{
  it('allows an active V5 account session without admitting an upstream session',async()=>{
   expect((await bearerPost().send({})).status).toBe(200);expect(harness.sessionRecords.findUnique).toHaveBeenCalledWith({where:{id:SESSION_ID}});expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects a revoked session with a valid JWT',async()=>{harness.sessionRecords.findUnique.mockResolvedValueOnce(null);expect((await bearerPost().send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();});
  it.each(['account_id','auth_user_id','grant_id','method','context_id','credential_revision','grant_revision'])('rejects changed authoritative %s',async field=>{
   harness.prisma.$queryRaw.mockResolvedValue([{...validAccountRow,[field]:'foreign-or-revoked'}]);expect((await bearerPost().send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();
  });
  it('rejects expired application claims',async()=>{
   harness.verifier.verifyAccessToken.mockRejectedValueOnce(new UnauthorizedException('Expired token'));
   expect((await bearerPost().send({})).status).toBe(401);expect(harness.mutations).not.toHaveBeenCalled();
  });
  it('fails closed when account session database lookup fails',async()=>{
   harness.prisma.$queryRaw.mockRejectedValue(new Error('private database details'));const response=await bearerPost().send({});
   expect(response.status).toBe(503);expect(JSON.stringify(response.body)).not.toContain('private');expect(harness.mutations).not.toHaveBeenCalled();
  });
  it('rejects the next request after session revocation',async()=>{
   expect((await bearerPost().send({})).status).toBe(200);harness.prisma.$queryRaw.mockResolvedValue([]);
   expect((await bearerPost().send({})).status).toBe(401);expect(harness.mutations).toHaveBeenCalledOnce();
  });
  it('rejects revoked Cookie sessions as well as Bearer',async()=>{harness.prisma.$queryRaw.mockResolvedValue([]);expect((await request(server()).get('/api/auth/me').set('Cookie',ACCESS_COOKIE)).status).toBe(401);});
 });
 describe('Cookie CSRF protected mutations',()=>{
  it('requires CSRF even with a valid access cookie',async()=>{expect((await request(server()).post(MUTATION_PATH).set(ACCOUNT_HEADERS).set('Origin',FRONTEND_ORIGIN).set('Cookie',ACCESS_COOKIE).send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();});
  it('accepts a session-bound CSRF pair',async()=>{
   const {cookie,token}=await csrfPair(true);const response=await browserPost(MUTATION_PATH,`${ACCESS_COOKIE}; ${cookie}`,token).send({});expect(response.status).toBe(200);expect(response.body.transport).toBe('cookie');expect(harness.mutations).toHaveBeenCalledOnce();
  });
  it('rejects anonymous CSRF on an authenticated mutation',async()=>{const {cookie,token}=await csrfPair();expect((await browserPost(MUTATION_PATH,`${ACCESS_COOKIE}; ${cookie}`,token).send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();});
  it('rejects missing Origin with valid CSRF',async()=>{const {cookie,token}=await csrfPair(true);expect((await request(server()).post(MUTATION_PATH).set(ACCOUNT_HEADERS).set('Cookie',`${ACCESS_COOKIE}; ${cookie}`).set('X-CSRF-Token',token).send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();});
  it('rejects an incorrect CSRF token',async()=>{const {cookie}=await csrfPair(true);expect((await browserPost(MUTATION_PATH,`${ACCESS_COOKIE}; ${cookie}`,'invalid-csrf').send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();});
 });
 describe('Role-based access control',()=>{
  it('rejects learner access to admin mutation',async()=>expect((await bearerPost(ADMIN_PATH).send({})).status).toBe(403));
  it('allows an active admin from the account database',async()=>{harness.prisma.$queryRaw.mockResolvedValue([{...validAccountRow,role:'admin'}]);const response=await bearerPost(ADMIN_PATH).send({});expect(response.status).toBe(200);expect(response.body.role).toBe('admin');});
  it('rejects admin access to learner-only mutation',async()=>{harness.prisma.$queryRaw.mockResolvedValue([{...validAccountRow,role:'admin'}]);expect((await bearerPost().send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();});
  it('does not expose business APIs to Super Admin',async()=>{harness.prisma.$queryRaw.mockResolvedValue([{...validAccountRow,role:'super_admin'}]);expect((await bearerPost().send({})).status).toBe(403);expect(harness.mutations).not.toHaveBeenCalled();});
 });
 describe('Website and native authentication lifecycle',()=>{
  it('issues an HttpOnly CSRF cookie without caching',async()=>{const response=await request(server()).get('/api/auth/csrf');expect(response.status).toBe(200);expect(response.headers['cache-control']).toBe('no-store');expect(String(response.headers['set-cookie'])).toContain('HttpOnly');expect(response.body.csrfToken).toEqual(expect.any(String));});
  it.each(['missing-origin','foreign-origin','missing-csrf','cross-site'])('rejects invalid browser login %s',async failure=>{
   const {cookie,token}=await csrfPair();const req=request(server()).post('/api/auth/login').set('Cookie',cookie);
   if(failure!=='missing-origin')req.set('Origin',failure==='foreign-origin'?'https://evil.example':FRONTEND_ORIGIN);
   if(failure!=='missing-csrf')req.set('X-CSRF-Token',token);
   if(failure==='cross-site')req.set('Sec-Fetch-Site','cross-site');
   expect((await req.send(LOGIN_PAYLOAD)).status).toBe(403);expect(harness.accounts.login).not.toHaveBeenCalled();
  });
  it('does not bypass public login CSRF using Bearer',async()=>{expect((await request(server()).post('/api/auth/login').set('Authorization','Bearer valid-access').set('Origin',FRONTEND_ORIGIN).send(LOGIN_PAYLOAD)).status).toBe(403);expect(harness.accounts.login).not.toHaveBeenCalled();});
  it('logs in without returning raw tokens in the browser',async()=>{
   const {cookie,token}=await csrfPair();const response=await browserPost('/api/auth/login',cookie,token).send(LOGIN_PAYLOAD);
   expect(response.status).toBe(200);expect(response.body.user).toEqual({id:ACCOUNT_ID,role:'learner'});expect(response.body.tokens).toBeUndefined();expect(String(response.headers['set-cookie'])).toContain('HttpOnly');expect(harness.sessions.signInWithPassword).not.toHaveBeenCalled();
  });
  it('returns only application tokens to explicitly native login',async()=>{const response=await request(server()).post('/api/auth/login').set('X-TNM-Client','native').send(LOGIN_PAYLOAD);expect(response.status).toBe(200);expect(response.body.tokens).toEqual(NEW_TOKENS);expect(response.headers['set-cookie']).toBeUndefined();});
  it.each(['Cookie','Origin','Sec-Fetch-Site','Sec-Fetch-Mode','Sec-Fetch-Dest'])('native login cannot mix browser %s',async header=>{expect((await request(server()).post('/api/auth/login').set('X-TNM-Client','native').set(header,'browser').send(LOGIN_PAYLOAD)).status).toBe(403);expect(harness.accounts.login).not.toHaveBeenCalled();});
  it('rejects extra ownership/status fields in login DTO',async()=>{const {cookie,token}=await csrfPair();expect((await browserPost('/api/auth/login',cookie,token).send({...LOGIN_PAYLOAD,ownerId:ACCOUNT_ID})).status).toBe(400);expect(harness.accounts.login).not.toHaveBeenCalled();});
  it('requires a refresh cookie',async()=>{const {cookie,token}=await csrfPair();expect((await browserPost('/api/auth/refresh',cookie,token).send({operationId})).status).toBe(401);expect(harness.accounts.refresh).not.toHaveBeenCalled();});
  it('refreshes with anonymous CSRF and the current refresh cookie',async()=>{const {cookie,token}=await csrfPair();const response=await browserPost('/api/auth/refresh',`${cookie}; tnm_refresh_dev=${NEW_TOKENS.refreshToken}`,token).send({operationId});expect(response.status).toBe(200);expect(harness.accounts.refresh).toHaveBeenCalledWith(NEW_TOKENS.refreshToken,operationId,{accountId:ACCOUNT_ID,context:CONTEXT_ID});expect(response.body.csrfToken).toBeTruthy();});
  it('logs out and clears cookies',async()=>{const {cookie,token}=await csrfPair(true);const response=await browserPost('/api/auth/logout',`${ACCESS_COOKIE}; ${cookie}`,token).send({});expect(response.status).toBe(204);expect(harness.accounts.revoke).toHaveBeenCalledOnce();expect(String(response.headers['set-cookie'])).toContain('tnm_access_dev=;');expect(String(response.headers['set-cookie'])).toContain('tnm_refresh_dev=;');expect(String(response.headers['set-cookie'])).toContain('tnm_csrf_dev=;');});
  it('does not revoke sessions without authentication or CSRF',async()=>{expect((await request(server()).post('/api/auth/logout').set('Origin',FRONTEND_ORIGIN).set('Cookie',`tnm_refresh_dev=${NEW_TOKENS.refreshToken}`).send({})).status).toBe(401);expect(harness.accounts.revoke).not.toHaveBeenCalled();});
 });
});
