import { offlineLocationProviders } from './location-fixture.js';
import { describe, it, expect, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ClassSearchQueryDto } from '../src/classes/dto/class-search-query.dto.js';
import { ClassesReadService } from '../src/classes/classes-read.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { Test } from '@nestjs/testing';
import { TutorDiscoveryQueryDto } from '../src/tutors/discovery/tutor-discovery-query.dto.js';
import { LearnersService } from '../src/learners/learners.service.js';
const id='11111111-1111-4111-8111-111111111111';
describe('backend-driven class query boundary',()=>{
  it('bounds address history and retrieves an older default only through its owner',async()=>{
    const history=Array.from({length:20},(_,index)=>({id:`recent-${index}`,label:null,address_line:'Synthetic'}));
    const findProfile=vi.fn().mockResolvedValue({id,default_address_id:'older-default',user_addresses:history});
    const findAddress=vi.fn().mockResolvedValue({id:'older-default',label:null,address_line:'Synthetic current address'});
    const module=await Test.createTestingModule({providers:[...offlineLocationProviders(),LearnersService,{provide:PrismaService,useValue:{public_users:{findFirst:findProfile},user_addresses:{findFirst:findAddress}}}]}).compile();
    const result=await module.get(LearnersService).getOwnProfile(id);
    expect(findProfile.mock.calls[0][0].select.user_addresses.take).toBe(20);
    expect(findAddress.mock.calls[0][0].where).toEqual({id:'older-default',user_id:id});
    expect(result.user_addresses).toHaveLength(20);expect(result.user_addresses[0].id).toBe('older-default');
    await module.close();
  });
  it('rejects duplicate discovery UUIDs before querying',async()=>{
    expect((await validate(plainToInstance(TutorDiscoveryQueryDto,{disciplineIds:`${id},${id}`}))).length).toBeGreaterThan(0);
  });
  it.each([{role:'admin'},{sort:'drop table'},{limit:'51'},{disciplineIds:'bad'}, {disciplineIds:`${id},${id}`},{minFee:'1e6'},{format:'hybrid'}])('rejects invalid query %j',async input=>{
    expect((await validate(plainToInstance(ClassSearchQueryDto,input),{whitelist:true,forbidNonWhitelisted:true})).length).toBeGreaterThan(0);
  });
  it('preserves role visibility while applying filters and deterministic price ordering before paging',async()=>{
    const findMany=vi.fn().mockResolvedValue([]);
    const tx={class_posts:{findMany},$executeRaw:vi.fn(),$queryRaw:vi.fn().mockResolvedValue([])};
    const module=await Test.createTestingModule({providers:[...offlineLocationProviders(),ClassesReadService,{provide:PrismaService,useValue:{$transaction:async(work:(value:typeof tx)=>unknown)=>work(tx)}}]}).compile();
    const service=module.get(ClassesReadService);
    const query=plainToInstance(ClassSearchQueryDto,{page:'2',limit:'1',status:'closed',q:'Algebra',disciplineIds:id,educationLevelIds:id,minFee:'9007199254740993',sort:'price_desc'});
    await service.list({userId:id,authUserId:id,sessionId:id,expiresAt:1,role:'tutor'},query);
    const args=findMany.mock.calls[0][0];
    expect(args.where.AND[0]).toMatchObject({status:'open',moderation_status:'approved'});
    expect(args.where.AND[1]).toMatchObject({status:'closed',discipline_id:{in:[id]},class_listing_prices:{is:{fee_per_session_minor:{gte:9007199254740993n}}}});
    expect(args.skip).toBe(1);expect(args.take).toBe(2);
    expect(args.orderBy).toEqual([{class_listing_prices:{fee_per_session_minor:'desc'}},{created_at:'desc'},{id:'desc'}]);
    await expect(service.list({userId:id,authUserId:id,sessionId:id,expiresAt:1,role:'learner'},plainToInstance(ClassSearchQueryDto,{minFee:'2',maxFee:'1'}))).rejects.toMatchObject({status:400});
    await module.close();
  });
});
