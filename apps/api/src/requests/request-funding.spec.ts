import { describe,expect,it,vi } from 'vitest';
import { RequestsService } from './requests.service.js';
import { RequestsQueryDto } from './requests-query.dto.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';

const actor={userId:'11111111-1111-4111-8111-111111111111',role:'learner'} as AuthPrincipal;
const id='22222222-2222-4222-8222-222222222222';
const funding={requestId:id,fundingStatus:'reserved',amountMinor:'1000000',currency:'VND',sessionCount:5,expiresAt:'2030-01-01T18:00:00Z'};
function fixture(){
  const row={id,status:'pending',fee_per_session_minor:200000n,request_schedule_slots:[],lessons_lessons_request_idTotutoring_requests:[]};
  const tx={tutoring_requests:{findMany:vi.fn().mockResolvedValue([row]),findFirst:vi.fn().mockResolvedValue(row)},
    $executeRaw:vi.fn().mockResolvedValue(1),$queryRaw:vi.fn().mockResolvedValue([{id,funding}])};
  const prisma={$transaction:vi.fn(async(work:(client:typeof tx)=>Promise<unknown>)=>work(tx))};
  return {tx,prisma,service:new RequestsService(prisma as never)};
}
describe('Owned funding read contracts (transaction mocks)',()=>{
  it('batches only this page of authorized IDs under the same snapshot',async()=>{
    const h=fixture();const result=await h.service.list(actor,new RequestsQueryDto());
    expect(result.data[0]).toMatchObject({funding});
    expect(h.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(h.tx.$queryRaw.mock.calls[0][1]).toEqual([id]);
    expect(h.tx.$executeRaw.mock.calls[0][1]).toBe(actor.userId);
    expect(h.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'RepeatableRead',maxWait:5000,timeout:15000});
    expect(h.tx.tutoring_requests.findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({learner_id:actor.userId}),take:21,skip:0}));
  });
  it('does not read or disclose funding for another Learner request',async()=>{
    const h=fixture();h.tx.tutoring_requests.findFirst.mockResolvedValue(null);
    await expect(h.service.detail(actor,id)).rejects.toMatchObject({status:404});
    expect(h.tx.$queryRaw).not.toHaveBeenCalled();
  });
  it('keeps request detail and its authoritative funding summary in one bounded snapshot',async()=>{
    const h=fixture();
    expect(await h.service.detail(actor,id)).toMatchObject({id,funding});
    expect(h.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'RepeatableRead',maxWait:5000,timeout:15000});
    expect(h.tx.tutoring_requests.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id,learner_id:actor.userId}}));
    expect(h.tx.$executeRaw.mock.calls[0][1]).toBe(actor.userId);
  });
  it('does no financial query for an empty page',async()=>{
    const h=fixture();h.tx.tutoring_requests.findMany.mockResolvedValue([]);
    expect((await h.service.list(actor,new RequestsQueryDto())).data).toEqual([]);
    expect(h.tx.$queryRaw).not.toHaveBeenCalled();
  });
  it('fails closed if the reservation migration is absent, instead of inventing unpaid state',async()=>{
    const h=fixture();h.tx.$queryRaw.mockRejectedValue({code:'42883'});
    await expect(h.service.detail(actor,id)).rejects.toMatchObject({status:503});
  });
  it('fails closed if the funding summary omits an authorized request',async()=>{
    const h=fixture();h.tx.$queryRaw.mockResolvedValue([]);
    await expect(h.service.detail(actor,id)).rejects.toMatchObject({status:503});
  });
});
