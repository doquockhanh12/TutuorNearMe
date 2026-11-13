import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import { describe,expect,it,vi } from 'vitest';
import { CsrfGuard } from './csrf.guard.js';
import { NATIVE_AUTH_KEY } from './native-auth.decorator.js';
import { SIGNED_SMS_HOOK_KEY } from './otp/sms-hook-signature.js';

function harness(headers:Record<string,string>={},metadata?:string,method='POST',principal?:object){
 const handler=()=>{};if(metadata)Reflect.defineMetadata(metadata,true,handler);
 const request={method,get:(name:string)=>headers[name.toLowerCase()],cookies:{},auth:principal};
 const ctx={getType:()=>'http',getHandler:()=>handler,switchToHttp:()=>({getRequest:()=>request})} as unknown as ExecutionContext;
 const service={verify:vi.fn().mockReturnValue(false)};
 return{guard:new CsrfGuard(new ConfigService({NODE_ENV:'development',FRONTEND_URL:'http://localhost:5173'}),service as never),ctx,service};
}
describe('V5 CSRF native and signed-hook boundaries',()=>{
 it('allows only a decorated native Auth operation with no browser credentials or metadata',()=>{
  const h=harness({'x-tnm-client':'native'},NATIVE_AUTH_KEY);expect(h.guard.canActivate(h.ctx)).toBe(true);expect(h.service.verify).not.toHaveBeenCalled();
 });
 it.each(['cookie','origin','sec-fetch-site','sec-fetch-mode','sec-fetch-dest'])(
  'native marker cannot bypass CSRF when %s is present',header=>{
   const h=harness({'x-tnm-client':'native',[header]:'browser'},NATIVE_AUTH_KEY);expect(()=>h.guard.canActivate(h.ctx)).toThrow();
  });
 it('native marker never exempts an ordinary business mutation',()=>{
  const h=harness({'x-tnm-client':'native'});expect(()=>h.guard.canActivate(h.ctx)).toThrow();
 });
 it('an Authorization header without a verified principal is not a CSRF exemption',()=>{
  const h=harness({authorization:'Bearer forged'});expect(()=>h.guard.canActivate(h.ctx)).toThrow();
 });
 it('signed SMS-hook exemption is bound to its decorated POST handler, not a request header',()=>{
  const signed=harness({},SIGNED_SMS_HOOK_KEY);expect(signed.guard.canActivate(signed.ctx)).toBe(true);
  const h=harness({'x-signed-sms-hook':'true'});expect(()=>h.guard.canActivate(h.ctx)).toThrow();
  const put=harness({},SIGNED_SMS_HOOK_KEY,'PUT');expect(()=>put.guard.canActivate(put.ctx)).toThrow();
 });
 it('verified Bearer transport rejects browser cookies and cross-site requests',()=>{
  const bare=harness({},undefined,'POST',{authTransport:'bearer'});expect(bare.guard.canActivate(bare.ctx)).toBe(true);
  const deniedHeaders:Record<string,string>[]=[{cookie:'anything'},{'sec-fetch-site':'cross-site'},{origin:'https://foreign.invalid'}];
  for(const headers of deniedHeaders){
   const h=harness(headers,undefined,'POST',{authTransport:'bearer'});expect(()=>h.guard.canActivate(h.ctx)).toThrow();
  }
 });
});
