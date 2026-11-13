import { NotFoundException } from '@nestjs/common';
import request from 'supertest';
import { afterAll,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getStorageToken,ThrottlerStorageService } from '@nestjs/throttler';
import { CompletionService } from '../src/lessons/completion.service.js';
import { createReadTestApp,OTHER_ID , READ_CONTEXT_HEADERS} from './read-test-app.js';
describe('Completion, dispute and earnings HTTP boundary contracts',()=>{
 let h:Awaited<ReturnType<typeof createReadTestApp>>;
 const command=vi.fn().mockRejectedValue(new NotFoundException());
 beforeAll(async()=>{h=await createReadTestApp();vi.spyOn(h.app.get(CompletionService),'command').mockImplementation(command);});
 afterAll(async()=>{vi.restoreAllMocks();await h?.app.close();});
 beforeEach(()=>{h.identity.role='learner';h.identity.identity_verification_status='verified';h.identity.status='active';vi.clearAllMocks();h.app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();});
 const post=(path:string,body:object)=>request(h.app.getHttpServer()).post(`/api/${path}`).set('Authorization','Bearer valid').set(READ_CONTEXT_HEADERS).send(body);
 it.each(['learner','tutor','super_admin'])('does not imply adjudication permission for %s',async role=>{h.identity.role=role;await post(`admin/finance/disputes/${OTHER_ID}/resolve`,{operationId:randomUUID(),outcome:'release',reason:'A complete but unauthorized decision'}).expect(403);expect(command).not.toHaveBeenCalled();});
 it.each([
  {},{operationId:randomUUID(),report:'A detailed lesson report for validation',evidenceIds:[]},
  {operationId:randomUUID(),report:'A detailed lesson report for validation',evidenceIds:[OTHER_ID,OTHER_ID]},
  {operationId:randomUUID(),report:'A detailed lesson report for validation',evidenceIds:['invalid-uuid']},
  {operationId:randomUUID(),report:'A detailed lesson report for validation',evidenceIds:[OTHER_ID],completed:true},
 ])('rejects missing proof and forged completion fields',async body=>{h.identity.role='tutor';await post(`lessons/${OTHER_ID}/completion-submit`,body).expect(400);expect(command).not.toHaveBeenCalled();});
 it('maps an explicit dispute reason onto the existing confirmation workflow',async()=>{const body={operationId:randomUUID(),reason:'The agreed outcome needs evidence review'};await post(`lessons/${OTHER_ID}/disputes`,body).expect(404);expect(command).toHaveBeenCalledWith(expect.objectContaining({role:'learner'}),OTHER_ID,'dispute',{operationId:body.operationId,assessment:body.reason});});
 it.each([{decision:'approve',assessment:'too short'},{decision:'settle',assessment:'A sufficiently long assessment'},{decision:'approve',assessment:'A sufficiently long assessment',rating:0},{decision:'approve',assessment:'A sufficiently long assessment',amountMinor:'1'}])('rejects invalid assessments and client financial authority',async body=>{await post(`lessons/${OTHER_ID}/completion-review`,{operationId:randomUUID(),...body}).expect(400);expect(command).not.toHaveBeenCalled();});
});
