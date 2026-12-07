import { CompletionService } from '../src/lessons/completion.service.js';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { MessagingService } from '../src/messaging/messaging.service.js';
import { LessonsService } from '../src/lessons/lessons.service.js';
import { getStorageToken, ThrottlerStorageService } from '@nestjs/throttler';
import { createReadTestApp, OTHER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';

// HTTP unit contracts; real ownership, SQL rollback and concurrency use disposable DB tests.
describe('Phase 1–2 conversation, invitation and private-note HTTP contracts',()=>{
  let h:Awaited<ReturnType<typeof createReadTestApp>>;
  let start:MockInstance<MessagingService['start']>;
  let invite:MockInstance<MessagingService['invite']>;
  let notes:MockInstance<LessonsService['notes']>;
  let update:MockInstance<LessonsService['updateNotes']>;
  let complete:MockInstance<CompletionService['command']>;
  let terminate:MockInstance<MessagingService['terminateInvitation']>;
  const startInput=()=>({operationId:randomUUID(),counterpartyUserId:OTHER_ID});
  const inviteInput=()=>({operationId:randomUUID(),offeringId:OTHER_ID,format:'online',scheduleSlotIds:[OTHER_ID]});
  const noteInput=()=>({operationId:randomUUID(),privateNote:'Private tutor observation',expectedRevision:'0'});
  const call=(method:'post'|'patch'|'get',path:string,input?:object)=>{
    const req=request(h.app.getHttpServer())[method](`/api/${path}`).set('Authorization','Bearer valid').set(READ_CONTEXT_HEADERS);
    return input===undefined ? req : req.send(input);
  };
  beforeAll(async()=>{
    h=await createReadTestApp({ chatV2: true });
    const messaging=h.app.get(MessagingService),lessons=h.app.get(LessonsService);
    start=vi.spyOn(messaging,'start').mockRejectedValue(new NotFoundException());
    invite=vi.spyOn(messaging,'invite').mockRejectedValue(new NotFoundException());
    notes=vi.spyOn(lessons,'notes').mockRejectedValue(new NotFoundException());
    update=vi.spyOn(lessons,'updateNotes').mockRejectedValue(new NotFoundException());
    complete=vi.spyOn(h.app.get(CompletionService),'command').mockRejectedValue(new NotFoundException());
    terminate=vi.spyOn(messaging,'terminateInvitation').mockRejectedValue(new NotFoundException());
  });
  afterAll(async()=>{vi.restoreAllMocks();await h?.app.close();});
  beforeEach(()=>{
    h.identity.role='tutor';h.identity.status='active';h.identity.identity_verification_status='verified';vi.clearAllMocks();
    // Reset only this unit application's local request budget; production limits stay unchanged.
    h.app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
  });

  it.each([
    ['post','conversations',startInput()],['post',`conversations/${OTHER_ID}/invitations`,inviteInput()],
    ['get',`lessons/${OTHER_ID}/notes`,undefined],['patch',`lessons/${OTHER_ID}/notes`,noteInput()],
    ['post',`lessons/${OTHER_ID}/complete`,{operationId:randomUUID()}],
  ] as const)('%s %s requires authentication',async(method,path,input)=>{
    const req=request(h.app.getHttpServer())[method](`/api/${path}`);
    await (input===undefined ? req : req.send(input)).expect(401);
    expect(start).not.toHaveBeenCalled();expect(invite).not.toHaveBeenCalled();expect(notes).not.toHaveBeenCalled();expect(update).not.toHaveBeenCalled();
  });
  it('private notes are inaccessible to Learner/Admin, with active Tutor read before KYC',async()=>{
    for(const role of ['learner','admin']){
      h.identity.role=role;
      await call('get',`lessons/${OTHER_ID}/notes`).expect(403);
      await call('patch',`lessons/${OTHER_ID}/notes`,noteInput()).expect(403);
    }
    expect(notes).not.toHaveBeenCalled();expect(update).not.toHaveBeenCalled();
    h.identity.role='tutor';h.identity.identity_verification_status='unverified';
    await call('get',`lessons/${OTHER_ID}/notes`).expect(404);expect(notes).toHaveBeenCalledOnce();
    await call('patch',`lessons/${OTHER_ID}/notes`,noteInput()).expect(403);expect(update).not.toHaveBeenCalled();
  });
  it('conversation initiation and invitations require exact KYC and Tutor-only invitation role',async()=>{
    for(const state of ['unverified','pending','rejected']){
      h.identity.identity_verification_status=state;
      for(const [path,input] of [['conversations',startInput()],[`conversations/${OTHER_ID}/invitations`,inviteInput()]] as const){
        const result=await call('post',path,input).expect(403);expect(result.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
      }
    }
    expect(start).not.toHaveBeenCalled();expect(invite).not.toHaveBeenCalled();
    h.identity.identity_verification_status='verified';h.identity.role='learner';
    await call('post',`conversations/${OTHER_ID}/invitations`,inviteInput()).expect(403);
    await call('post','conversations',startInput()).expect(404);expect(start).toHaveBeenCalledOnce();
    h.identity.role='tutor';await call('post',`conversations/${OTHER_ID}/invitations`,inviteInput()).expect(404);expect(invite).toHaveBeenCalledOnce();
  });
  it.each([
    {},{operationId:randomUUID(),privateNote:'note',expectedRevision:0},
    {operationId:randomUUID(),privateNote:'note',expectedRevision:'-1'},
    {operationId:randomUUID(),privateNote:'note',expectedRevision:'01'},
    {operationId:randomUUID(),privateNote:'x'.repeat(5001),expectedRevision:'0'},
    {operationId:randomUUID(),privateNote:'note',expectedRevision:'0',teachingNote:'public'},
    {operationId:randomUUID(),privateNote:'note',expectedRevision:'0',updatedBy:OTHER_ID},
  ])('rejects invalid or unauthorized note fields %j',async input=>{
    await call('patch',`lessons/${OTHER_ID}/notes`,input).expect(400);expect(update).not.toHaveBeenCalled();
  });
  it('accepts plain-text and explicit clearing note input without extra disclosure fields',async()=>{
    await call('patch',`lessons/${OTHER_ID}/notes`,{...noteInput(),privateNote:''}).expect(404);
    expect(update).toHaveBeenCalledOnce();
  });
  it.each([
    {operationId:randomUUID(),format:'online',feePerSessionMinor:'1'},
    {operationId:randomUUID(),format:'online',sourceMessageId:OTHER_ID},
    {operationId:randomUUID(),format:'online',learnerId:OTHER_ID},
    {operationId:randomUUID(),format:'online',scheduleSlotIds:[OTHER_ID,OTHER_ID]},
    {operationId:randomUUID(),format:'negotiated'},
  ])('rejects invitation negotiation or forged source %j',async input=>{
    await call('post',`conversations/${OTHER_ID}/invitations`,input).expect(400);expect(invite).not.toHaveBeenCalled();
  });
  it('rejects arbitrary roles, creator overrides, query injection and malformed IDs',async()=>{
    await call('post','conversations',{...startInput(),role:'parent'}).expect(400);
    await call('post','conversations',{...startInput(),learnerUserId:OTHER_ID}).expect(400);
    await call('post','conversations?counterpartyUserId=other',startInput()).expect(400);
    await call('post','conversations/invalid/invitations',inviteInput()).expect(400);
    await call('get',`lessons/${OTHER_ID}/notes?includeLearner=true`).expect(400);
    expect(start).not.toHaveBeenCalled();expect(invite).not.toHaveBeenCalled();expect(notes).not.toHaveBeenCalled();
  });
  it('completion requires verified participating Tutor and forbids client timestamps/state/price',async()=>{
    for(const role of ['learner','admin']){
      h.identity.role=role;await call('post',`lessons/${OTHER_ID}/complete`,{operationId:randomUUID()}).expect(403);
    }
    h.identity.role='tutor';h.identity.identity_verification_status='unverified';
    await call('post',`lessons/${OTHER_ID}/complete`,{operationId:randomUUID()}).expect(403);
    expect(complete).not.toHaveBeenCalled();h.identity.identity_verification_status='verified';
    for(const input of [{},{operationId:'invalid'},
      {operationId:randomUUID(),completedAt:'2000-01-01T00:00:00Z'},
      {operationId:randomUUID(),status:'completed'},
      {operationId:randomUUID(),feePerSessionMinor:'1'},
      {operationId:randomUUID(),settle:true}]){
      await call('post',`lessons/${OTHER_ID}/complete`,input).expect(400);
    }
    expect(complete).not.toHaveBeenCalled();
    await call('post',`lessons/${OTHER_ID}/complete`,{operationId:randomUUID()}).expect(400);
    await call('post',`lessons/${OTHER_ID}/complete`,{operationId:randomUUID(),report:'Valid completion report from assigned tutor',evidenceIds:[OTHER_ID]}).expect(404);
    expect(complete).toHaveBeenCalledOnce();
  });
  it('pending invitation rejection/cancellation enforce opposite roles and current KYC',async()=>{
    await call('post',`commercial-offers/${OTHER_ID}/reject`,{}).expect(403);
    h.identity.role='learner';await call('post',`commercial-offers/${OTHER_ID}/cancel`,{}).expect(403);
    h.identity.identity_verification_status='unverified';await call('post',`commercial-offers/${OTHER_ID}/reject`,{}).expect(403);
    expect(terminate).not.toHaveBeenCalled();h.identity.identity_verification_status='verified';
    await call('post',`commercial-offers/${OTHER_ID}/reject`,{}).expect(404);
    h.identity.role='tutor';await call('post',`commercial-offers/${OTHER_ID}/cancel`,{}).expect(404);
    expect(terminate).toHaveBeenCalledTimes(2);
  });
  it('pending invitation exits reject identity/state/financial overrides',async()=>{
    for(const input of [{learnerId:OTHER_ID},{status:'accepted'},{refundMinor:'1'},{declinedAt:'2000-01-01T00:00:00Z'}]){
      await call('post',`commercial-offers/${OTHER_ID}/cancel`,input).expect(400);
    }
    expect(terminate).not.toHaveBeenCalled();
  });
});
