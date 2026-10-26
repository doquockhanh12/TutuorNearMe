import { afterEach,describe,expect,it,vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { PaymentsService } from './payments.service.js';

function fixture(environment='test',authUrl='https://gxplhjprdiomwdrmjwge.supabase.co'){
  const query=vi.fn().mockResolvedValue([{expired:1}]);
  const settlement=vi.fn().mockResolvedValue([{finalized:0}]);
  const dispatch=(parts:TemplateStringsArray)=>parts.join('').includes('finalize_due_lesson_escrows')?settlement(parts):query(parts);
  const prisma={$transaction:vi.fn(async(work:(tx:{$queryRaw:typeof dispatch})=>Promise<unknown>)=>work({$queryRaw:dispatch}))};
  const service=new PaymentsService(prisma as never,new ConfigService({NODE_ENV:environment,
    SUPABASE_URL:authUrl,
    DATABASE_URL:'postgresql://tnm_backend.gxplhjprdiomwdrmjwge:unused@aws-1.pooler.supabase.com/postgres',
    CSRF_HMAC_KEY:Buffer.alloc(32).toString('base64url')}));
  return {service,query,settlement,prisma};
}
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
describe('Autonomous pending tuition expiry worker (transaction mocks)',()=>{
  it('runs bounded batches without an HTTP request and stops on shutdown',async()=>{
    vi.useFakeTimers();const h=fixture();h.service.onModuleInit();
    expect(h.query).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledOnce();
    expect(h.settlement).toHaveBeenCalledOnce();
    expect(h.query.mock.calls[0][0].join('')).toContain('expire_request_tuitions(100)');
    h.service.onModuleDestroy();await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledOnce();
  });
  it.each([['production','https://gxplhjprdiomwdrmjwge.supabase.co'],['test','https://unrelated.invalid']])('does no work in environment=%s Auth=%s',async(env,url)=>{
    vi.useFakeTimers();const h=fixture(env,url);h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(120000);expect(h.query).not.toHaveBeenCalled();h.service.onModuleDestroy();
  });
  it('retries failed batches at the next interval, without logging database details',async()=>{
    vi.useFakeTimers();const log=vi.spyOn(Logger.prototype,'error').mockImplementation(()=>{});
    const h=fixture();h.query.mockRejectedValueOnce(new Error('private SQL credentials'));
    h.service.onModuleInit();await vi.advanceTimersByTimeAsync(120000);h.service.onModuleDestroy();
    expect(h.query).toHaveBeenCalledTimes(2);expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain('private SQL');
  });
  it('does not overlap slow batches',async()=>{
    vi.useFakeTimers();const h=fixture();let finish!:()=>void;
    h.query.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
    h.service.onModuleInit();await vi.advanceTimersByTimeAsync(120000);
    expect(h.query).toHaveBeenCalledOnce();finish();await vi.advanceTimersByTimeAsync(60000);
    expect(h.query).toHaveBeenCalledTimes(2);h.service.onModuleDestroy();
  });
});
