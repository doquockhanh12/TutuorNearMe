import { BadRequestException,ForbiddenException,ServiceUnavailableException } from '@nestjs/common';
import { describe,expect,it,vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { AdminDataService } from './admin-data.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto } from '../common/read-api.js';

const actor:AuthPrincipal={userId:'10000000-0000-4000-8000-000000000001',authUserId:'10000000-0000-4000-8000-000000000002',sessionId:'10000000-0000-4000-8000-000000000003',role:'admin',expiresAt:2000000000};
async function setup(){
  const tx={$queryRaw:vi.fn().mockResolvedValue([{role:'admin',status:'active'}]),$executeRaw:vi.fn().mockResolvedValue(1)};
  const transaction=vi.fn().mockImplementation(async work=>work(tx));
  const module=await Test.createTestingModule({providers:[AdminDataService,{provide:PrismaService,useValue:{$transaction:transaction}}]}).compile();
  return {service:module.get(AdminDataService),tx,transaction};
}

describe('Admin database boundary (unit evidence, not a DB permission test)',()=>{
  it('rejects a non-Admin before opening a database transaction',async()=>{
    const {service,transaction}=await setup();
    await expect(service.run({...actor,role:'super_admin'},async()=>null)).rejects.toBeInstanceOf(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rechecks the locked active actor before executing any work',async()=>{
    const {service,tx}=await setup();const work=vi.fn();
    tx.$queryRaw.mockResolvedValueOnce([{role:'admin',status:'suspended'}]);
    await expect(service.run(actor,work)).rejects.toBeInstanceOf(ForbiddenException);
    expect(work).not.toHaveBeenCalled();expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('binds the actor within a bounded transaction before reads',async()=>{
    const {service,tx,transaction}=await setup();
    await expect(service.run(actor,async()=>{expect(tx.$executeRaw).toHaveBeenCalled();return 'result';})).resolves.toBe('result');
    expect(transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'RepeatableRead',maxWait:2000,timeout:10000});
  });
  it.each(['42501','42883'])('fails closed for missing SQL capability %s without exposing the database error',async code=>{
    const {service}=await setup();
    const error=await service.run(actor,async()=>{throw {meta:{driverAdapterError:{cause:{originalCode:code}}}};}).catch(error=>error);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getResponse()).toEqual({code:'ADMIN_DATABASE_CAPABILITY_UNAVAILABLE',message:'Reviewed Admin database capabilities are not available'});
  });
  it('maps invalid function input to 400 and preserves original HTTP conflicts',async()=>{
    const {service}=await setup();
    await expect(service.run(actor,async()=>{throw {code:'22023'};})).rejects.toBeInstanceOf(BadRequestException);
    const forbidden=new ForbiddenException('Restricted');
    await expect(service.run(actor,async()=>{throw forbidden;})).rejects.toBe(forbidden);
  });
  it('rejects unsupported history sorting instead of silently ignoring it',async()=>{
    const {service,transaction}=await setup();const query=new PageQueryDto();query.order='asc';
    expect(()=>service.history(actor,'users',actor.userId,query)).toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
