import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { PayosProvider, payosAmount, payosCheckout } from './payos-provider.js';
import type { Webhook } from '@payos/node';

const checksum = 'c'.repeat(64);
const settings = { PAYOS_ENABLED: 'true', NODE_ENV: 'development', SUPABASE_URL: 'https://gxplhjprdiomwdrmjwge.supabase.co',
  DATABASE_URL: 'postgresql://tnm_backend.gxplhjprdiomwdrmjwge:synthetic@aws-0-ap-southeast-1.pooler.supabase.com/postgres',
  PAYOS_CLIENT_ID: 'a'.repeat(32), PAYOS_API_KEY: 'b'.repeat(64), PAYOS_CHECKSUM_KEY: checksum,
  PAYOS_RETURN_URL: 'https://app.example.test/payments/return' };
const provider = (overrides = {}) => new PayosProvider(new ConfigService({ ...settings, ...overrides }));
const link = 'a'.repeat(32);
const orderCode = 1000000000000;
function response(data: Record<string, unknown>, signed = true) {
  const canonical = Object.entries(data).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${Array.isArray(v)?JSON.stringify(v):String(v)}`).join('&');
  return new Response(JSON.stringify({code:'00',desc:'success',data,
    ...(signed?{signature:createHmac('sha256',checksum).update(canonical).digest('hex')}:{})}),{headers:{'Content-Type':'application/json'}});
}
const payment = () => ({id:link,orderCode,amount:10000,amountPaid:0,status:'PENDING',transactions:[]});
function event(): Webhook {
  const data = { orderCode: 1000000000000, amount: 10000, description: 'synthetic', accountNumber: '',
    reference: 'synthetic-reference', transactionDateTime: '2026-10-26 00:00:00', currency: 'VND', paymentLinkId: link, code: '00', desc: 'success' };
  const canonical = Object.entries(data).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => `${k}=${v}`).join('&');
  return { code: '00', desc: 'success', success: true, data,
    signature: createHmac('sha256', checksum).update(canonical).digest('hex') };
}
afterEach(() => vi.unstubAllGlobals());
describe('payOS trust boundary (synthetic data, no provider calls)', () => {
  it.each(['9999','0','-10000','1.5','1e4','010000','9007199254740992',10000,null])('rejects invalid or inexact amount %s', amount => {
    expect(() => payosAmount(amount)).toThrowError(expect.objectContaining({ status: 400 }));
  });
  it.each(['10000','5000001','100000000','9007199254740991'])('does not impose the old sandbox deposit maximum on %s', amount => {
    expect(BigInt(payosAmount(amount))).toBe(BigInt(amount));
  });
  it('uses the official SDK to verify HMAC without network access', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    expect(await provider().verify(event())).toMatchObject({ amount: 10000, orderCode: 1000000000000 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['amount','orderCode','paymentLinkId','reference'])('rejects signed-event tampering in %s', async field => {
    const body = event();
    if (field === 'amount') body.data.amount++;
    if (field === 'orderCode') body.data.orderCode++;
    if (field === 'paymentLinkId') body.data.paymentLinkId = 'b'.repeat(32);
    if (field === 'reference') body.data.reference += '-changed';
    await expect(provider().verify(body)).rejects.toMatchObject({ status: 401, response: { code: 'INVALID_PROVIDER_SIGNATURE' } });
  });
  it('cannot be enabled on Production or a different database project', () => {
    expect(() => provider({ NODE_ENV: 'production' }).assertReady()).toThrowError(expect.objectContaining({ status: 503 }));
    expect(() => provider({ SUPABASE_URL: 'https://unrelated.supabase.co' }).assertReady()).toThrowError();
    expect(() => provider({ DATABASE_URL: settings.DATABASE_URL.replace('tnm_backend.', 'postgres.') }).assertReady()).toThrowError();
  });
  it('rejects missing credentials and non-HTTPS return URLs', () => {
    expect(() => provider({ PAYOS_CHECKSUM_KEY: '' }).assertReady()).toThrowError();
    expect(() => provider({ PAYOS_RETURN_URL: 'http://app.example.test/' }).assertReady()).toThrowError();
  });
  it('only returns the exact hosted checkout URL for the bound payment link', () => {
    expect(payosCheckout(`https://pay.payos.vn/web/${link}`, link)).toContain(link);
    for (const value of [`https://pay.payos.vn.attacker.test/web/${link}`,`https://pay.payos.vn/web/${link}?redirect=evil`,
      `https://user@pay.payos.vn/web/${link}`,`http://pay.payos.vn/web/${link}`,`https://pay.payos.vn/web/${'b'.repeat(32)}`]) {
      expect(() => payosCheckout(value, link)).toThrowError();
    }
  });
  it('rejects a successful lookup with a missing response signature', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(response(payment(),false)));
    await expect(provider().lookup(orderCode)).rejects.toMatchObject({status:503});
  });
  it('reuses a signed existing payment link without creating another order', async () => {
    const fetch=vi.fn().mockResolvedValue(response(payment()));vi.stubGlobal('fetch',fetch);
    await expect(provider().checkout(orderCode,10000)).resolves.toEqual({linkId:link,url:`https://pay.payos.vn/web/${link}`});
    expect(fetch).toHaveBeenCalledTimes(1);expect(fetch.mock.calls[0][1].method).toBe('GET');
  });
  it('only creates after a definitive missing order and verifies the signed creation response', async () => {
    const fetch=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({code:'231',desc:'not found'}),{status:404}))
      .mockResolvedValueOnce(response({orderCode,amount:10000,currency:'VND',paymentLinkId:link,checkoutUrl:`https://pay.payos.vn/web/${link}`}));
    vi.stubGlobal('fetch',fetch);
    await expect(provider().checkout(orderCode,10000)).resolves.toMatchObject({linkId:link});
    expect(fetch.mock.calls.map(call=>call[1].method)).toEqual(['GET','POST']);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({orderCode,amount:10000,description:'NAPVI TNM'});
  });
  it('recognizes the real payOS HTTP 200 / 101 missing-payment response before creation', async () => {
    const fetch=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({code:'101',desc:'Mã thanh toán không tồn tại',data:null})))
      .mockResolvedValueOnce(response({orderCode,amount:10000,currency:'VND',paymentLinkId:link,checkoutUrl:`https://pay.payos.vn/web/${link}`}));
    vi.stubGlobal('fetch',fetch);
    await expect(provider().checkout(orderCode,10000)).resolves.toMatchObject({linkId:link});
    expect(fetch.mock.calls.map(call=>call[1].method)).toEqual(['GET','POST']);
  });
  it('does not treat every provider business error as a missing order', async () => {
    const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({code:'101',desc:'Other unconfirmed provider error',data:null})));
    vi.stubGlobal('fetch',fetch);await expect(provider().checkout(orderCode,10000)).rejects.toMatchObject({status:503});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not retry or POST after an ambiguous lookup failure', async () => {
    const fetch=vi.fn().mockRejectedValue(new TypeError('synthetic disconnect'));vi.stubGlobal('fetch',fetch);
    await expect(provider().checkout(orderCode,10000)).rejects.toMatchObject({status:503});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('recovers a lost creation response by GET on the next explicit retry', async () => {
    const fetch=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({code:'231',desc:'not found'}),{status:404}))
      .mockRejectedValueOnce(new TypeError('response lost')).mockResolvedValueOnce(response(payment()));
    vi.stubGlobal('fetch',fetch);
    await expect(provider().checkout(orderCode,10000)).rejects.toMatchObject({status:503});
    await expect(provider().checkout(orderCode,10000)).resolves.toMatchObject({linkId:link});
    expect(fetch.mock.calls.map(call=>call[1].method)).toEqual(['GET','POST','GET']);
  });
});
