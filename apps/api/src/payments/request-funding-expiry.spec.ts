import { afterEach,describe,expect,it,vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { PaymentsService } from './payments.service.js';

function fixture(environment='test',authUrl='https://gxplhjprdiomwdrmjwge.supabase.co',enableClassSettlement=false,ledgerMode?:string){
  const query=vi.fn().mockResolvedValue([{expired:1}]);
  const settlement=vi.fn().mockResolvedValue([{finalized:0}]);
  const marker=vi.fn().mockResolvedValue([{finalized:0}]);
  const classSettlement=vi.fn().mockResolvedValue([]);
  const dispatch=(parts:TemplateStringsArray,...parameters:unknown[])=>parts.join('').includes('try_settle_next_sandbox_class')
    ?classSettlement(...parameters):parts.join('').includes('finalize_due_lesson_escrows')
      ?settlement(parts):parts.join('').includes('finalize_due_class_closeout_marker')?marker(parts):query(parts);
  const prisma={$queryRaw:vi.fn(dispatch),$transaction:vi.fn(async(work:(tx:{$queryRaw:typeof dispatch})=>Promise<unknown>)=>work({$queryRaw:dispatch}))};
  const service=new PaymentsService(prisma as never,new ConfigService({NODE_ENV:environment,
    SUPABASE_URL:authUrl,
    DATABASE_URL:'postgresql://tnm_backend.gxplhjprdiomwdrmjwge:unused@aws-1.pooler.supabase.com/postgres',
    PAYMENTS_SANDBOX_CLASS_SETTLEMENT:enableClassSettlement?'on':'off',
    CLASS_LEDGER_WORKERS:ledgerMode,
    CSRF_HMAC_KEY:Buffer.alloc(32).toString('base64url')}));
  return {service,query,settlement,marker,classSettlement,prisma};
}
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
describe('Autonomous pending tuition expiry worker (transaction mocks)',()=>{
  it('runs bounded batches without an HTTP request and stops on shutdown',async()=>{
    vi.useFakeTimers();const h=fixture();h.service.onModuleInit();
    expect(h.query).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledOnce();
    expect(h.settlement).toHaveBeenCalledOnce();
    expect(h.prisma.$queryRaw.mock.calls.some(([parts])=>parts.join('').includes('finalize_due_lesson_escrows(20)'))).toBe(true);
    expect(h.marker).toHaveBeenCalledOnce();
    expect(h.query.mock.calls[0][0].join('')).toContain('expire_request_tuitions(100)');
    await h.service.onModuleDestroy();await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledOnce();
  });
  it.each([['production','https://gxplhjprdiomwdrmjwge.supabase.co'],['test','https://unrelated.invalid']])('does no work in environment=%s Auth=%s',async(env,url)=>{
    vi.useFakeTimers();const h=fixture(env,url);h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(120000);expect(h.query).not.toHaveBeenCalled();await h.service.onModuleDestroy();
  });
  it('retries failed batches at the next interval, without logging database details',async()=>{
    vi.useFakeTimers();const log=vi.spyOn(Logger.prototype,'error').mockImplementation(()=>{});
    const h=fixture();h.query.mockRejectedValueOnce(new Error('private SQL credentials'));
    h.service.onModuleInit();await vi.advanceTimersByTimeAsync(120000);await h.service.onModuleDestroy();
    expect(h.query).toHaveBeenCalledTimes(2);expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain('private SQL');
  });
  it('does not overlap slow batches',async()=>{
    vi.useFakeTimers();const h=fixture();let finish!:()=>void;
    h.query.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
    h.service.onModuleInit();await vi.advanceTimersByTimeAsync(120000);
    expect(h.query).toHaveBeenCalledOnce();finish();await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledTimes(2);await h.service.onModuleDestroy();
  });
  it('retries marker failures independently of legacy settlement',async()=>{
    vi.useFakeTimers();const log=vi.spyOn(Logger.prototype,'error').mockImplementation(()=>{});
    const h=fixture();h.marker.mockRejectedValueOnce(new Error('private database detail'));
    h.service.onModuleInit();await vi.advanceTimersByTimeAsync(120000);await h.service.onModuleDestroy();
    expect(h.marker).toHaveBeenCalledTimes(2);expect(h.settlement).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain('private database detail');
  });
  it('scans across held classes only when the designated staging worker is opted in',async()=>{
    vi.useFakeTimers();
    const disabled=fixture();
    const enabled=fixture('test','https://gxplhjprdiomwdrmjwge.supabase.co',true);
    const production=fixture('production','https://gxplhjprdiomwdrmjwge.supabase.co',true);
    enabled.classSettlement.mockResolvedValueOnce([{request_id:'first'}]).mockResolvedValueOnce([{request_id:'second'}]);
    for(const h of [disabled,enabled,production]) h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60000);
    expect(disabled.classSettlement).not.toHaveBeenCalled();
    expect(production.classSettlement).not.toHaveBeenCalled();
    expect(enabled.classSettlement.mock.calls).toEqual([[null],['first'],['second']]);
    for(const h of [disabled,enabled,production]) await h.service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60000);
    expect(enabled.classSettlement).toHaveBeenCalledTimes(3);
  });
  it('runs the canonical class ledger with the sandbox provider disabled',async()=>{
    vi.useFakeTimers();
    const h=fixture('test','https://unrelated.invalid',false,'on');
    expect(h.service.enabled).toBe(false);
    expect(()=>h.service.assertEnabled()).toThrow();
    h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledOnce();
    expect(h.marker).toHaveBeenCalledOnce();
    expect(h.classSettlement).toHaveBeenCalledWith(null);
    expect(h.settlement).not.toHaveBeenCalled();
    await h.service.onModuleDestroy();
  });
  it('lets explicit off supersede the legacy class flags without changing the legacy Lesson worker',async()=>{
    vi.useFakeTimers();
    const h=fixture('test','https://gxplhjprdiomwdrmjwge.supabase.co',true,'off');
    h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).not.toHaveBeenCalled();
    expect(h.marker).not.toHaveBeenCalled();
    expect(h.classSettlement).not.toHaveBeenCalled();
    expect(h.settlement).toHaveBeenCalledOnce();
    await h.service.onModuleDestroy();
  });
  it('rejects a misspelled class ledger setting at startup',()=>{
    expect(()=>fixture(undefined,undefined,false,'enabled')).toThrow('CLASS_LEDGER_WORKERS must be on or off');
  });
});
