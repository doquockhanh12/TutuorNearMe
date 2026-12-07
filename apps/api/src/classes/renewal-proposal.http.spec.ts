import 'reflect-metadata';
import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard.js';
import { ClassesController } from './classes.controller.js';
import { ClassesService } from './classes.service.js';
import { ClassCreationGuard } from './class-creation.guard.js';
import { ChatV2Guard } from '../messaging/chat-v2.guard.js';

// HTTP admission only; the service double does not establish database effects.
describe('renewal proposal HTTP admission',()=>{
 let app:INestApplication;const account=randomUUID(),session=randomUUID(),original=randomUUID(),proposal=randomUUID();
 const service={createRenewalProposal:vi.fn(),acceptRenewalProposal:vi.fn(),readRenewalProposal:vi.fn(),listRenewalProposals:vi.fn()};
 const body=()=>({operationId:randomUUID(),format:'online',feePerSessionMinor:'175000',sessions:Array.from({length:4},(_,i)=>({startsAt:new Date(Date.UTC(2035,0,1+7*i,10)).toISOString(),endsAt:new Date(Date.UTC(2035,0,1+7*i,11)).toISOString()}))});
 beforeAll(async()=>{
  const module=await Test.createTestingModule({controllers:[ClassesController],providers:[{provide:ClassesService,useValue:service}]})
   .overrideGuard(IdentityVerificationGuard).useValue({canActivate:()=>true})
   .overrideGuard(ClassCreationGuard).useValue({canActivate:()=>true})
   .overrideGuard(ChatV2Guard).useValue({canActivate:()=>false}).compile();
  app=module.createNestApplication();app.useGlobalGuards({canActivate(context){
   const req=context.switchToHttp().getRequest<AuthenticatedRequest>();
   if(!req.headers['x-role'])throw new UnauthorizedException();
   req.auth={userId:account,authUserId:account,sessionId:session,role:String(req.headers['x-role']) as 'learner'|'tutor',expiresAt:Math.floor(Date.now()/1000)+60};return true;
  }},new RolesGuard(new Reflector()));await app.init();
 });
 beforeEach(()=>{vi.clearAllMocks();service.createRenewalProposal.mockResolvedValue({status:'pending',classCreated:false,fundingStatus:'unavailable'});service.acceptRenewalProposal.mockResolvedValue({status:'counterparty_consented',classCreated:false,fundingStatus:'unavailable'});});
 afterAll(async()=>{await app?.close();});
 it('admits participant roles and rejects unrelated roles',async()=>{
  await request(app.getHttpServer()).post(`/requests/${original}/renewal-proposals`).send(body()).expect(401);
  await request(app.getHttpServer()).post(`/requests/${original}/renewal-proposals`).set('x-role','admin').send(body()).expect(403);
  await request(app.getHttpServer()).post(`/renewal-proposals/${proposal}/accept`).set('x-role','admin').send({operationId:randomUUID()}).expect(403);
  const response=await request(app.getHttpServer()).post(`/requests/${original}/renewal-proposals`).set('x-role','learner').send(body()).expect(201);
  expect(response.body).toMatchObject({classCreated:false,fundingStatus:'unavailable'});expect(response.headers['cache-control']).toBe('private, no-store');
  await request(app.getHttpServer()).post(`/renewal-proposals/${proposal}/accept`).set('x-role','tutor').send({operationId:randomUUID()}).expect(200);
  await request(app.getHttpServer()).post(`/requests/${original}/renewal-proposals`).set('x-role','tutor').send(body()).expect(201);
  await request(app.getHttpServer()).post(`/renewal-proposals/${proposal}/accept`).set('x-role','learner').send({operationId:randomUUID(),addressConfirmed:true}).expect(200);
 });
 it('rejects malformed sessions and extra terms before service dispatch',async()=>{
  const invalid={...body(),unexpected:'1'};
  await request(app.getHttpServer()).post(`/requests/${original}/renewal-proposals`).set('x-role','learner').send(invalid).expect(400);
  await request(app.getHttpServer()).post(`/requests/${original}/renewal-proposals`).set('x-role','learner').send({...body(),sessions:[{startsAt:'bad',endsAt:'bad'}]}).expect(400);
  expect(service.createRenewalProposal).not.toHaveBeenCalled();
 });
});
