import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe,it,expect } from 'vitest';
import { AdminTutorsQueryDto,AdminReportsQueryDto,AdminTransactionsQueryDto,TutorDecisionDto,ReportDecisionDto } from './admin-query.dto.js';
import { AdminUsersQueryDto } from './users/dto/admin-users-query.dto.js';

const errors=(type:new()=>object,value:object)=>validateSync(plainToInstance(type,value),{whitelist:true,forbidNonWhitelisted:true});
describe('Admin trust-boundary input validation (not Staging HTTP evidence)',()=>{
  it.each([51,0,-1,null,'1 OR 1=1'])('rejects unsafe list limit %s',limit=>{
    expect(errors(AdminUsersQueryDto,{limit})).not.toHaveLength(0);
  });
  it('cannot query privileged accounts or inject a user identity through query fields',()=>{
    expect(errors(AdminUsersQueryDto,{role:'super_admin'})).not.toHaveLength(0);
    expect(errors(AdminUsersQueryDto,{role:'admin'})).not.toHaveLength(0);
    expect(errors(AdminReportsQueryDto,{ownerId:'10000000-0000-4000-8000-000000000001'})).not.toHaveLength(0);
  });
  it('allows only actual moderation and financial states',()=>{
    expect(errors(AdminTutorsQueryDto,{status:'suspended'})).not.toHaveLength(0);
    expect(errors(AdminTransactionsQueryDto,{status:'paid',currency:'vnd'})).not.toHaveLength(0);
    expect(errors(AdminTransactionsQueryDto,{type:'transfer',balance:'30000000'})).not.toHaveLength(0);
    expect(errors(AdminTransactionsQueryDto,{status:'posted',currency:'VND',type:'refund',page:'2',limit:'20'})).toHaveLength(0);
  });
  it('requires an operation ID and cannot mass-assign trusted status/roles',()=>{
    const input={operationId:'10000000-0000-4000-8000-000000000001',status:'approved',reason:'Đã kiểm tra hồ sơ chuyên môn'};
    expect(errors(TutorDecisionDto,input)).toHaveLength(0);
    expect(errors(TutorDecisionDto,{...input,identity_verification_status:'verified'})).not.toHaveLength(0);
    expect(errors(TutorDecisionDto,{status:'approved',reason:input.reason})).not.toHaveLength(0);
    expect(errors(ReportDecisionDto,{...input,status:'resolved',expectedStatus:'resolved'})).not.toHaveLength(0);
  });
});
