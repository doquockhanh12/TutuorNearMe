import { describe, expect, it, vi } from 'vitest';
import { PayosTopupService } from './payos-topup.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { PayosProvider } from './payos-provider.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { createHash } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ClassesService } from '../classes/classes.service.js';

const event = { code: '00', orderCode: 1000000000000, amount: 10000, currency: 'VND',
  paymentLinkId: 'a'.repeat(32), reference: 'synthetic-reference' };
const receipt = { eventId: '11111111-1111-4111-8111-111111111111', paymentId: '22222222-2222-4222-8222-222222222222',
  orderCode: String(event.orderCode), amountMinor: '10000', paymentLinkId: event.paymentLinkId, reference: event.reference };
function fixture() {
  const db = { $queryRaw: vi.fn().mockResolvedValueOnce([{ data: receipt }]).mockResolvedValueOnce([{ data: { status: 'succeeded' } }]) };
  const provider = { verify: vi.fn().mockResolvedValue(event), lookup: vi.fn().mockResolvedValue({ id: event.paymentLinkId,
    orderCode: event.orderCode, amount: 10000, amountPaid: 10000, status: 'PAID', transactions: [{ reference: event.reference, amount: 10000 }] }) };
  const service = new PayosTopupService(db as unknown as PrismaService, provider as unknown as PayosProvider);
  return { db, provider, service };
}
describe('payOS orchestration uses verified durable receipts', () => {
  it('does not record an invalid signature or call the posting boundary', async () => {
    const h = fixture(); h.provider.verify.mockRejectedValue(new Error('signature failed'));
    await expect(h.service.webhook({} as never)).rejects.toThrow(); expect(h.db.$queryRaw).not.toHaveBeenCalled();
  });
  it('records minimized signed evidence before lookup and posts only after matching API state', async () => {
    const h = fixture(); await expect(h.service.webhook({} as never)).resolves.toEqual({ received: true, credited: true });
    expect(h.db.$queryRaw.mock.calls[0][0].join('')).toContain('payos_topup_event');
    expect(h.db.$queryRaw.mock.calls[1][0].join('')).toContain('payos_topup_post');
    expect(h.provider.lookup).toHaveBeenCalledWith(event.orderCode);
  });
  it('acknowledges signed setup/test webhooks for unknown orders without posting', async () => {
    const h = fixture(); h.db.$queryRaw.mockReset().mockResolvedValue([{ data: { ignored: true } }]);
    await expect(h.service.webhook({} as never)).resolves.toEqual({ received: true, credited: false }); expect(h.provider.lookup).not.toHaveBeenCalled();
  });
  it('keeps the receipt durable when the provider lookup times out', async () => {
    const h = fixture(); h.provider.lookup.mockRejectedValue(new Error('timeout'));
    await expect(h.service.webhook({} as never)).rejects.toThrow(); expect(h.db.$queryRaw).toHaveBeenCalledTimes(1);
  });
  it('does not acknowledge an additional discrepant payment as credited after the original order succeeded',async()=>{
    const h=fixture();h.db.$queryRaw.mockReset().mockResolvedValueOnce([{data:receipt}])
      .mockResolvedValueOnce([{data:{status:'succeeded',reviewCode:'PAYMENT_AMOUNT_MISMATCH'}}]);
    await expect(h.service.webhook({} as never)).resolves.toEqual({received:true,credited:false});
  });
  it.each(['id','orderCode','transaction'])('does not post when the provider %s differs', async field => {
    const h = fixture(); const value = await h.provider.lookup();
    if (field === 'id') value.id = 'b'.repeat(32);
    if (field === 'orderCode') value.orderCode++;
    if (field === 'transaction') value.transactions[0].reference = 'other-reference';
    h.provider.lookup.mockResolvedValue(value);
    await expect(h.service.webhook({} as never)).rejects.toMatchObject({ status: 409 }); expect(h.db.$queryRaw).toHaveBeenCalledTimes(1);
  });
  it.each([null,{},[null]])('rejects malformed provider transaction collections without posting',async transactions=>{
    const h=fixture(),value=await h.provider.lookup();Object.defineProperty(value,'transactions',{value:transactions});
    h.provider.lookup.mockResolvedValue(value);
    await expect(h.service.webhook({} as never)).rejects.toMatchObject({status:409,response:{code:'PAYOS_RECONCILIATION_REQUIRED'}});
    expect(h.db.$queryRaw).toHaveBeenCalledTimes(1);
  });
});

describe('payOS creation transaction and retry boundary (unit adapters)', () => {
  const actor = { userId:'33333333-3333-4333-8333-333333333333',role:'learner' } as AuthPrincipal;
  const input = { operationId:'44444444-4444-4444-8444-444444444444',amountMinor:'10000',currency:'VND' };
  function creation(replay = false, hasLink = false) {
    let committed = false;
    const base = { id:receipt.paymentId,provider:'payos',status:'created',amountMinor:'10000',currency:'VND',
      orderCode:receipt.orderCode,checkoutUrl:hasLink?`https://pay.payos.vn/web/${event.paymentLinkId}`:null };
    const tx = { $executeRaw:vi.fn(async (_sql:TemplateStringsArray,..._values:unknown[])=>0),$queryRaw:vi.fn(async (sql:TemplateStringsArray) => {
      const text=sql.join('');
      if(text.includes('FROM public.core_api_mutation_receipts'))return replay?[{operation_kind:'payos.topup.create',
        payload_hash:createHash('sha256').update(JSON.stringify({amountMinor:'10000',currency:'VND'})).digest('hex'),response:base}]:[];
      return [{data:base}];
    }) };
    const db = { $transaction:vi.fn(async (work:(client:typeof tx)=>Promise<unknown>)=>{
      const result=await work(tx);committed=true;return result;
    }) };
    const provider = { assertReady:vi.fn(),checkout:vi.fn(async ()=>{
      expect(committed).toBe(true);return {linkId:event.paymentLinkId,url:`https://pay.payos.vn/web/${event.paymentLinkId}`};
    }) };
    return {tx,provider,service:new PayosTopupService(db as unknown as PrismaService,provider as unknown as PayosProvider)};
  }
  it('commits the intent and mutation receipt before external checkout, then binds the provider link',async()=>{
    const h=creation();await h.service.create(actor,input);
    expect(h.tx.$executeRaw.mock.calls.some(call=>call[0].join('').includes('INSERT INTO public.core_api_mutation_receipts'))).toBe(true);
    expect(h.provider.checkout).toHaveBeenCalledWith(Number(receipt.orderCode),10000);
    expect(h.tx.$queryRaw.mock.calls.some(call=>call[0].join('').includes('payos_topup_link'))).toBe(true);
  });
  it('revalidates a repeated operation through the exposed prepare RPC and reuses the original order',async()=>{
    const h=creation(true);await h.service.create(actor,input);
    expect(h.tx.$queryRaw.mock.calls.some(call=>call[0].join('').includes('payos_topup_prepare'))).toBe(true);
    expect(h.tx.$queryRaw.mock.calls.some(call=>call[0].join('').includes('payos_assert_owner'))).toBe(false);
    expect(h.provider.checkout).toHaveBeenCalledWith(Number(receipt.orderCode),10000);
  });
  it('does not call the provider again after a checkout link is already persisted',async()=>{
    const h=creation(true,true);await h.service.create(actor,input);expect(h.provider.checkout).not.toHaveBeenCalled();
  });
  it('does not bind a link or report success after an ambiguous external failure',async()=>{
    const h=creation();h.provider.checkout.mockRejectedValue(new Error('synthetic timeout'));
    await expect(h.service.create(actor,input)).rejects.toThrow('synthetic timeout');
    expect(h.tx.$queryRaw.mock.calls.some(call=>call[0].join('').includes('payos_topup_link'))).toBe(false);
  });
  it('prevents the legacy tuition simulator from consuming real-deposit balances',async()=>{
    const tx={$queryRaw:vi.fn()};
    const service=new ClassesService({} as never,{} as never,{} as never,new ConfigService({PAYOS_ENABLED:'true'}));
    await expect(Reflect.get(service,'reserveTuition').call(service,tx,receipt.paymentId))
      .rejects.toMatchObject({status:503,response:{code:'REAL_TUITION_FUNDING_NOT_ENABLED'}});
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
