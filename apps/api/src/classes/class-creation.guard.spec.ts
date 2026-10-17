import { Test } from '@nestjs/testing';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { ClassCreationGuard } from './class-creation.guard.js';

describe('Creation identity guard routing (unit boundary)',()=>{
  const identity={canActivate:vi.fn(async()=>false)};
  let guard:ClassCreationGuard;
  beforeEach(async()=>{
    vi.clearAllMocks();
    const module=await Test.createTestingModule({providers:[ClassCreationGuard,
      {provide:IdentityVerificationGuard,useValue:identity}]}).compile();
    guard=module.get(ClassCreationGuard);
  });
  it('permits only explicit Tutor draft setup without the identity gate',async()=>{
    const context=new ExecutionContextHost([{auth:{role:'tutor'},body:{status:'draft'}}]);
    expect(await guard.canActivate(context)).toBe(true);expect(identity.canActivate).not.toHaveBeenCalled();
  });
  it.each([
    {role:'learner',body:{status:'draft'}},
    {role:'tutor',body:{status:'active'}},
    {role:'tutor',body:{}},
    {role:'admin',body:{status:'draft'}},
  ])('retains the identity gate for $role / $body',async({role,body})=>{
    const context=new ExecutionContextHost([{auth:{role},body}]);
    expect(await guard.canActivate(context)).toBe(false);expect(identity.canActivate).toHaveBeenCalledExactlyOnceWith(context);
  });
});
