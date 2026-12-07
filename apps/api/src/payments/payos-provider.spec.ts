import { PayOS, type PaymentLink, type Payout, type Webhook } from '@payos/node';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PayosPayoutTransport, PayosProvider } from './payos-provider.js';
import { fullyPaidTransactions } from './payos-topup.service.js';
import { STAGING_PROJECT } from './sandbox-provider.js';

const project = 'x'.repeat(20);
const checksumKey = 'fixture-checksum-key';
const linkId = 'a'.repeat(32);
const orderCode = 1_000_000_000_000;
const learnerReturnUrl = 'https://test.invalid/learner/wallet';
const tutorReturnUrl = 'https://test.invalid/tutor/wallet';
const configuration = (projectRef = project, tutorUrl = '') => new ConfigService({
  PAYOS_DEPOSITS_ENABLED: 'true',
  PAYOS_PROJECT_REF: projectRef,
  NODE_ENV: 'production',
  SUPABASE_URL: `https://${projectRef}.supabase.co`,
  DATABASE_URL: `postgres://tnm_backend.${projectRef}:unused@aws-test.pooler.supabase.com:6543/postgres?sslmode=verify-full`,
  PAYOS_CLIENT_ID: 'fixture-client-ident',
  PAYOS_API_KEY: 'fixture-api-key-unused',
  PAYOS_CHECKSUM_KEY: checksumKey,
  PAYOS_RETURN_URL: learnerReturnUrl,
  PAYOS_TUTOR_RETURN_URL: tutorUrl,
});
const sdk = new PayOS({ clientId: 'unused', apiKey: 'unused', checksumKey, logLevel: 'off' });

describe('payOS boundary with isolated provider responses', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('blocks the designated Staging binding before making a provider call', async () => {
    const net = vi.fn();
    vi.stubGlobal('fetch', net);
    const provider = new PayosProvider(configuration(STAGING_PROJECT));
    await expect(provider.lookup(orderCode)).rejects.toThrow('payOS is not enabled for this environment');
    expect(net).not.toHaveBeenCalled();
  });

  it('requires the SDK-verified GET response and pins merchant origin', async () => {
    const provider = new PayosProvider(configuration());
    const data = { id: linkId, orderCode, amount: 10000, status: 'PENDING' };
    const signature = await sdk.crypto.createSignatureFromObj(data, checksumKey);
    const net = vi.fn()
      .mockImplementationOnce(async () => Response.json({ code: '00', data }))
      .mockImplementationOnce(async () => Response.json({ code: '00', data, signature }));
    vi.stubGlobal('fetch', net);
    await expect(provider.lookup(orderCode)).rejects.toThrow('Payment result is unconfirmed');
    await expect(provider.lookup(orderCode)).resolves.toEqual(data);
    expect(net).toHaveBeenNthCalledWith(2, `https://api-merchant.payos.vn/v2/payment-requests/${orderCode}`,
      expect.objectContaining({ method: 'GET', redirect: 'error' }));
  });

  it('reconciles a lost checkout response using the original order code', async () => {
    const data = { id: linkId, orderCode, amount: 10000, status: 'PENDING' };
    const signature = await sdk.crypto.createSignatureFromObj(data, checksumKey);
    const net = vi.fn(async () => Response.json({ code: '00', data, signature }));
    vi.stubGlobal('fetch', net);
    const provider = new PayosProvider(configuration());
    await expect(provider.checkout(orderCode, 10000, Math.floor(Date.now() / 1000) + 900, 'learner'))
      .resolves.toEqual({ linkId, url: `https://pay.payos.vn/web/${linkId}`, status: 'PENDING' });
    expect(net).toHaveBeenCalledOnce();
    expect(net.mock.calls).toHaveLength(1);
  });

  it.each([
    { role: 'learner', tutorUrl: tutorReturnUrl, expectedUrl: learnerReturnUrl },
    { role: 'tutor', tutorUrl: tutorReturnUrl, expectedUrl: tutorReturnUrl },
    { role: 'tutor', tutorUrl: '', expectedUrl: learnerReturnUrl },
  ] as const)('uses $expectedUrl for $role and preserves the fixed deadline and link identity', async ({ role, tutorUrl, expectedUrl }) => {
    const expiry = Math.floor(Date.now() / 1000) + 900;
    const checkoutUrl = `https://pay.payos.vn/web/${linkId}`;
    const data = { paymentLinkId: linkId, orderCode, amount: 10000, status: 'PENDING', currency: 'VND', checkoutUrl };
    const cancelled = { id: linkId, orderCode, amount: 10000, status: 'CANCELLED' };
    const signature = await sdk.crypto.createSignatureFromObj(data, checksumKey);
    const cancelledSignature = await sdk.crypto.createSignatureFromObj(cancelled, checksumKey);
    const notFound = () => Response.json({ code: '101', desc: 'Mã thanh toán không tồn tại' }, { status: 404 });
    const net = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => notFound())
      .mockImplementationOnce(async () => Response.json({ code: '00', data, signature }))
      .mockImplementationOnce(async () => notFound())
      .mockImplementationOnce(async () => Response.json({ code: '00', data: cancelled, signature: cancelledSignature }));
    vi.stubGlobal('fetch', net);
    const provider = new PayosProvider(configuration(project, tutorUrl));
    await expect(provider.checkout(orderCode, 10000, expiry, role)).resolves.toMatchObject({ status: 'PENDING' });
    expect(net.mock.calls[1][1]?.method).toBe('POST');
    expect(JSON.parse(String(net.mock.calls[1][1]?.body))).toMatchObject({
      orderCode, expiredAt: expiry, returnUrl: expectedUrl, cancelUrl: expectedUrl,
    });
    await expect(provider.checkout(orderCode, 10000, expiry - 901, role)).resolves.toBeUndefined();
    await expect(provider.checkout(orderCode, 10000, expiry, role)).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(net.mock.calls.map(call => call[1]?.method)).toEqual(['GET', 'POST', 'GET', 'GET']);
  });

  it('validates the Tutor return URL when preparing a Tutor checkout', () => {
    const provider = new PayosProvider(configuration(project, 'http://test.invalid/tutor/wallet'));
    expect(() => provider.assertReady('tutor')).toThrow('Payment return URL must use HTTPS');
    expect(() => provider.assertReady('learner')).not.toThrow();
  });

  it('authenticates callbacks and rejects altered evidence', async () => {
    const provider = new PayosProvider(configuration());
    const data: Webhook['data'] = {
      orderCode, amount: 10000, paymentLinkId: linkId, reference: 'fixture-bank-reference',
      code: '00', currency: 'VND', desc: 'OK', description: 'fixture', accountNumber: '0000',
      transactionDateTime: '2026-11-29 10:00:00',
    };
    const signature = await sdk.crypto.createSignatureFromObj(data, checksumKey);
    const event = { code: '00', desc: 'OK', success: true, data, signature: signature ?? '' };
    await expect(provider.verify(event)).resolves.toMatchObject(data);
    await expect(provider.verify({ ...event, data: { ...data, amount: 20000 } })).rejects.toThrow('Invalid payment provider signature');
  });

  it('requires exact paid totals, no remaining amount, and distinct bank references', () => {
    const payment = {
      status: 'PAID', amount: 10000, amountPaid: 10000, amountRemaining: 0,
      transactions: [{ reference: 'first', amount: 4000 }, { reference: 'second', amount: 6000 }],
    } as PaymentLink;
    expect(fullyPaidTransactions(payment, '10000')).toHaveLength(2);
    expect(fullyPaidTransactions({ ...payment, amountRemaining: 1 }, '10000')).toBeUndefined();
    expect(fullyPaidTransactions({ ...payment, amountPaid: 11000 }, '10000')).toBeUndefined();
    expect(fullyPaidTransactions({ ...payment, status: 'UNDERPAID' }, '10000')).toBeUndefined();
    expect(fullyPaidTransactions({
      ...payment,
      transactions: [payment.transactions[0], { ...payment.transactions[1], reference: 'first' }],
    }, '10000')).toBeUndefined();
  });

  it('requires payout bank success and preserves UNKNOWN after missing or mismatched readback', async () => {
    const referenceId = 'fixture-payout';
    const order = { referenceId, amountVnd: 10000, destination: { bankBin: '970422', accountNumber: '00000000' } };
    const payout = {
      id: 'provider-id', referenceId, approvalState: 'COMPLETED',
      transactions: [{ id: 'transaction-id', referenceId, amount: 10000, toBin: '970422', toAccountNumber: '00000000', state: 'SUCCEEDED' }],
    } as Payout;
    const list = vi.fn(async () => ({ data: [], hasNextPage: () => false }));
    const create = vi.fn(async () => ({ id: payout.id, approvalState: 'PROCESSING' }));
    const get = vi.fn(async () => payout);
    const client = { payouts: { list, create, get } } as unknown as Pick<PayOS, 'payouts'>;
    const transport = new PayosPayoutTransport(client);
    await expect(transport.reconcile(order)).resolves.toEqual({ state: 'UNKNOWN' });
    expect(create).not.toHaveBeenCalled();
    const operationId = '00000000-0000-4000-8000-000000000001';
    await expect(transport.submit(order, operationId)).resolves.toMatchObject({ state: 'SUCCEEDED', transactionId: 'transaction-id' });
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ referenceId }), operationId);
    get.mockResolvedValueOnce({ ...payout, approvalState: 'PROCESSING' });
    await expect(transport.confirm(payout.id, order)).resolves.toMatchObject({ state: 'UNKNOWN' });
    get.mockResolvedValueOnce({ ...payout, transactions: [{ ...payout.transactions[0], amount: 9999 }] });
    await expect(transport.confirm(payout.id, order)).resolves.toEqual({ state: 'UNKNOWN' });
    get.mockRejectedValueOnce(new Error('fixture timeout'));
    await expect(transport.confirm(payout.id, order)).resolves.toEqual({ state: 'UNKNOWN' });
  });
});
