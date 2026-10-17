import {describe,it,expect} from 'vitest';import {plainToInstance} from 'class-transformer';import {validateSync} from 'class-validator';
import {ConfigService} from '@nestjs/config';import {Test} from '@nestjs/testing';import {PrismaService} from '../prisma/prisma.service.js';
import {PaymentsService} from './payments.service.js';import {CreatePaymentDto,FinanceQueryDto,ProviderEventDto} from './dto/payment.dto.js';
const errors=(type:new()=>object,value:object)=>validateSync(plainToInstance(type,value),{whitelist:true,forbidNonWhitelisted:true});
describe('Wallet DTO trust boundaries',()=>{
 it.each(['0','-1','1.5','1e5','01'])('rejects noncanonical integer money %s',amountMinor=>{
   expect(errors(CreatePaymentDto,{operationId:'10000000-0000-4000-8000-000000000001',amountMinor,currency:'VND'})).not.toHaveLength(0);
 });
 it('does not accept monetary floats, client-assigned states or an arbitrary currency',()=>{
   const input={operationId:'10000000-0000-4000-8000-000000000001',amountMinor:'1000',currency:'VND'};
   expect(errors(CreatePaymentDto,input)).toHaveLength(0);
   expect(errors(CreatePaymentDto,{...input,amountMinor:1000})).not.toHaveLength(0);
   expect(errors(CreatePaymentDto,{...input,status:'succeeded'})).not.toHaveLength(0);
   expect(errors(CreatePaymentDto,{...input,currency:'USD'})).not.toHaveLength(0);
 });
 it('bounds pagination and requires a complete signed-event DTO independently of HMAC validation',()=>{
   expect(errors(FinanceQueryDto,{limit:51})).not.toHaveLength(0);
   expect(errors(FinanceQueryDto,{status:'any'})).not.toHaveLength(0);
   expect(errors(ProviderEventDto,{status:'succeeded'})).not.toHaveLength(0);
 });
 it('rejects a callback port that could turn a loopback URL into an external host',async()=>{
   const module=Test.createTestingModule({providers:[PaymentsService,{provide:PrismaService,useValue:{}},
     {provide:ConfigService,useValue:new ConfigService({NODE_ENV:'development',SUPABASE_URL:'https://axluynjbepziayabjlnv.supabase.co',DATABASE_URL:'postgresql://tnm_backend.axluynjbepziayabjlnv:unused@aws-1.pooler.supabase.com/postgres',CSRF_HMAC_KEY:Buffer.alloc(32).toString('base64url'),PORT:'3000@external.invalid'})}]});
   await expect(module.compile()).rejects.toThrow('Invalid sandbox callback port');
 });
});
