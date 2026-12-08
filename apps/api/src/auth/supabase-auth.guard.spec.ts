import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { OPTIONAL_LINK_AUTH_KEY } from './native-auth.decorator.js';

const accountId='11111111-1111-4111-8111-111111111111';
const contextId='22222222-2222-4222-8222-222222222222';
const verified={accountId,context:contextId,authUserId:'33333333-3333-4333-8333-333333333333',
  sessionId:'44444444-4444-4444-8444-444444444444',grantId:'55555555-5555-4555-8555-555555555555',
  loginMethod:'email_password',credentialRevision:'1',grantRevision:'1',role:'learner',accessScope:'business',expiresAt:Math.floor(Date.now()/1000)+300};

function harness(headers:Record<string,string>={},path='/api/test',body:unknown={},metadata?:'public'|'link',controller='Test',method='POST') {
  const request={method,originalUrl:path,url:path,path,body,cookies:{tnm_access_dev:'application-token'},
    auth:{userId:'forged'},provisioningAuth:{authUserId:'forged'},get:(name:string)=>headers[name.toLowerCase()]};
  const handler=()=>{};
  if(metadata)Reflect.defineMetadata(IS_PUBLIC_KEY,true,handler);
  if(metadata==='link')Reflect.defineMetadata(OPTIONAL_LINK_AUTH_KEY,true,handler);
  const ctx={getType:()=>'http',getHandler:()=>handler,getClass:()=>({name:controller}),
    switchToHttp:()=>({getRequest:()=>request})} as unknown as ExecutionContext;
  const accounts={authenticate:vi.fn().mockResolvedValue(verified)};
  const guard=new SupabaseAuthGuard(new Reflector(),new ConfigService({NODE_ENV:'development'}),accounts as never);
  return{guard,ctx,request,accounts};
}
const pinned={'x-account-id':accountId,'x-account-context':contextId};
const invalidContexts:Record<string,string>[]=[{}, {'x-account-id':accountId}, {'x-account-context':contextId}, {...pinned,'x-account-id':'invalid'}];

describe('Auth V5 canonical business guard',()=>{
  it('binds exact Account ID/context and live grant revisions from application-session verification',async()=>{
    const h=harness(pinned);
    await expect(h.guard.canActivate(h.ctx)).resolves.toBe(true);
    expect(h.accounts.authenticate).toHaveBeenCalledWith('application-token',{accountId,context:contextId});
    expect(h.request.auth).toMatchObject({userId:accountId,authUserId:verified.authUserId,context:contextId,grantId:verified.grantId});
    expect(h.request.provisioningAuth).toBeUndefined();
  });
  it.each(invalidContexts)(
    'rejects absent/partial/malformed context before database authentication (%#)',async headers=>{
      const h=harness(headers);await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:401});
      expect(h.accounts.authenticate).not.toHaveBeenCalled();
    });
  it('permits only /auth/me bootstrap to omit both context headers',async()=>{
    const h=harness({},'/api/auth/me');await expect(h.guard.canActivate(h.ctx)).resolves.toBe(true);
    expect(h.accounts.authenticate).toHaveBeenCalledWith('application-token',undefined);
  });
  it('does not mistake a child route of /auth/me for bootstrap',async()=>{
    const h=harness({},'/api/auth/me/private');await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:401});
  });
  it('removes forged request principals before public processing',async()=>{
    const h=harness({},'/api/auth/signup',{},'public');await expect(h.guard.canActivate(h.ctx)).resolves.toBe(true);
    expect(h.request.auth).toBeUndefined();expect(h.request.provisioningAuth).toBeUndefined();expect(h.accounts.authenticate).not.toHaveBeenCalled();
  });
  it('a public provider route requires business authentication when intent is link',async()=>{
    const h=harness({},'/api/auth/providers/google/start',{intent:'link'},'link');
    await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:401});
    const allowed=harness(pinned,'/api/auth/providers/google/start',{intent:'link'},'link');
    await expect(allowed.guard.canActivate(allowed.ctx)).resolves.toBe(true);
    expect(allowed.accounts.authenticate).toHaveBeenCalledOnce();
  });
  it.each(['Bearer bad token','Basic abc','Bearer one,two','Bearer '+ 'x'.repeat(8193)])('rejects malformed Authorization (%#)',async authorization=>{
    const h=harness({...pinned,authorization});await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:401});
    expect(h.accounts.authenticate).not.toHaveBeenCalled();
  });
  it('rejects any mixed Cookie/Bearer credentials',async()=>{
    const h=harness({...pinned,authorization:'Bearer valid',cookie:''});
    await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:401});expect(h.accounts.authenticate).not.toHaveBeenCalled();
  });
  it('does not fall back to raw Supabase identity sessions after application-token rejection',async()=>{
    const h=harness(pinned);h.accounts.authenticate.mockRejectedValue(new Error('invalid application JWT'));
    await expect(h.guard.canActivate(h.ctx)).rejects.toThrow('invalid application JWT');expect(h.request.auth).toBeUndefined();
  });
  it('preserves Super Admin route isolation',async()=>{
    const h=harness(pinned,'/api/wallet/me');h.accounts.authenticate.mockResolvedValue({...verified,role:'super_admin'});
    await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:403});
  });
  it.each([
    ['GET','/api/auth/restrictions','AuthController','learner'],
    ['GET','/api/auth/csrf/session','AuthController','learner'],
    ['GET','/api/wallet/me','WalletController','learner'],
    ['GET','/api/appeals/issues?requestId='+accountId,'AppealsController','tutor'],
    ['POST','/api/appeals/'+accountId+'/responses','AppealsController','learner'],
    ['POST','/api/payout-requests','PayoutRequestsController','tutor'],
    ['POST','/api/payout-requests/'+accountId+'/cancel','PayoutRequestsController','tutor'],
  ])('admits a scoped %s %s under the correct controller and role',async(method,path,controller,role)=>{
    const h=harness(pinned,path,{},undefined,controller,method);
    h.accounts.authenticate.mockResolvedValue({...verified,role,accessScope:'limited'});
    await expect(h.guard.canActivate(h.ctx)).resolves.toBe(true);
    expect(h.request.auth).toMatchObject({userId:accountId,accessScope:'limited'});
  });
  it.each([
    ['POST','/api/auth/account/switch','AuthController','learner'],
    ['POST','/api/auth/logout-all','AuthController','learner'],
    ['GET','/api/wallet/me/earnings','WalletController','tutor'],
    ['POST','/api/payments/intents','PaymentsController','learner'],
    ['POST','/api/payout-requests','PayoutRequestsController','learner'],
    ['POST','/api/payout-requests/'+accountId+'/cancel','PayoutRequestsController','learner'],
    ['GET','/api/auth/realtime','AuthRealtimeController','tutor'],
    ['POST','/api/lessons/'+accountId+'/evidence/upload-intent','CompletionController','tutor'],
    ['GET','/api/lessons/'+accountId+'/disputes','CompletionController','learner'],
    ['POST','/api/lessons/'+accountId+'/disputes','CompletionController','tutor'],
    ['POST','/api/lessons/'+accountId+'/attendance/'+accountId+'/appeals','AttendanceAppealsController','tutor'],
    ['GET','/api/appeals','UnrelatedController','learner'],
    ['GET','/api/appeals/../lessons','AppealsController','tutor'],
    ['GET','/api/appeals','AppealsController','admin'],
  ])('denies unmatched limited access for %s %s',async(method,path,controller,role)=>{
    const h=harness(pinned,path,{},undefined,controller,method);
    h.accounts.authenticate.mockResolvedValue({...verified,role,accessScope:'limited'});
    await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:403,response:{code:'AUTH_LIMITED_SCOPE'}});
    expect(h.request.auth).toBeUndefined();
  });
  it.each([
    ['GET','/api/auth/me','AuthController','learner'],
    ['GET','/api/auth/role-policies','RolePoliciesController','learner'],
    ['POST','/api/auth/role-policies/acceptances','RolePoliciesController','tutor'],
    ['POST','/api/auth/onboarding/activate','AuthOnboardingController','tutor'],
    ['PATCH','/api/learners/me/profile','LearnersController','learner'],
    ['GET','/api/tutors/me/profile','TutorsController','tutor'],
    ['GET','/api/catalog/schools','CatalogController','learner'],
    ['POST','/api/identity/verification/document/start','IdentityController','tutor'],
  ])('admits onboarding %s %s for the correct role and controller',async(method,path,controller,role)=>{
    const h=harness(pinned,path,{},undefined,controller,method);
    h.accounts.authenticate.mockResolvedValue({...verified,role,accessScope:'onboarding'});
    await expect(h.guard.canActivate(h.ctx)).resolves.toBe(true);
    expect(h.request.auth).toMatchObject({userId:accountId,accessScope:'onboarding'});
  });
  it.each([
    ['POST','/api/auth/account/switch','AuthController','learner'],
    ['POST','/api/auth/accounts','AuthController','tutor'],
    ['PATCH','/api/learners/me/profile','LearnersController','tutor'],
    ['GET','/api/auth/role-policies','OtherController','learner'],
    ['POST','/api/identity/verification/document/../start','IdentityController','tutor'],
    ['GET','/api/wallet/me','WalletController','tutor'],
    ['GET','/api/auth/realtime','AuthRealtimeController','learner'],
  ])('denies onboarding %s %s outside its role permissions',async(method,path,controller,role)=>{
    const h=harness(pinned,path,{},undefined,controller,method);
    h.accounts.authenticate.mockResolvedValue({...verified,role,accessScope:'onboarding'});
    await expect(h.guard.canActivate(h.ctx)).rejects.toMatchObject({status:403,response:{code:'AUTH_ONBOARDING_SCOPE'}});
    expect(h.request.auth).toBeUndefined();
  });
});
