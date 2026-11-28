import { Logger } from '@nestjs/common';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { RenewalRemindersService } from './renewal-reminders.service.js';

function fixture(){
  const query=vi.fn().mockResolvedValue([{written:0}]);
  const prisma={$transaction:vi.fn(async(work:(tx:{$queryRaw:typeof query})=>Promise<unknown>)=>work({$queryRaw:query}))};
  return {query,service:new RenewalRemindersService(prisma as never)};
}
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
describe('renewal reminder scheduler',()=>{
  it('uses bounded individual transactions and stops on shutdown',async()=>{
    vi.useFakeTimers();const h=fixture();h.query.mockResolvedValue([{written:1}]);h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60000);expect(h.query).toHaveBeenCalledTimes(20);
    await h.service.onModuleDestroy();await vi.advanceTimersByTimeAsync(60000);expect(h.query).toHaveBeenCalledTimes(20);
  });
  it('retries errors without exposing database details',async()=>{
    vi.useFakeTimers();const log=vi.spyOn(Logger.prototype,'error').mockImplementation(()=>{});const h=fixture();
    h.query.mockRejectedValueOnce(new Error('private connection detail'));h.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(120000);await h.service.onModuleDestroy();
    expect(h.query).toHaveBeenCalledTimes(2);expect(JSON.stringify(log.mock.calls)).not.toContain('private connection detail');
  });
});
