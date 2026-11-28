import { HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreatePayoutDto } from './dto/payment.dto.js';
import { payoutRemainderDecision } from './payout-remainder.js';

function request(amountMinor: string, donateRemainder?: boolean): CreatePayoutDto {
  return { operationId: '10000000-0000-4000-8000-000000000001', currency: 'VND', amountMinor, donateRemainder };
}

function errorFrom(input: CreatePayoutDto) {
  try {
    payoutRemainderDecision(input);
  } catch (error) {
    if (error instanceof HttpException) return { status: error.getStatus(), body: error.getResponse() };
    throw error;
  }
  throw new Error('Expected a payout decision response');
}

describe('fractional VND at the payout boundary', () => {
  it.each(['0', '0.00', '0.0', '1e4', '-0.50', '1.001', '01.50', '100000000', '1.0 '])(
    'rejects invalid or unsupported money %s', amount => {
      expect(validateSync(plainToInstance(CreatePayoutDto, request(amount)))).not.toHaveLength(0);
    },
  );

  it.each([null, 'false', 'true', 0, 1])('requires an actual boolean decision (%s)', value => {
    const input = plainToInstance(CreatePayoutDto, { ...request('0.50'), donateRemainder: value });
    expect(validateSync(input)).not.toHaveLength(0);
  });

  it.each(['10000', '10000.00', '10000.0'])('preserves whole VND for existing requests (%s)', amount => {
    expect(payoutRemainderDecision(request(amount))).toEqual({ kind: 'whole', wholeVnd: '10000' });
  });

  it.each([['10000.5', '10000', '0.50'], ['0.50', '0', '0.50'], ['99999999.01', '99999999', '0.01']])(
    'asks for an explicit choice about the requested fraction (%s)', (amount, wholeVnd, remainderVnd) => {
      expect(errorFrom(request(amount))).toMatchObject({
        status: 409, body: { code: 'PAYOUT_REMAINDER_CONSENT_REQUIRED', requestedVnd: amount, wholeVnd, remainderVnd },
      });
    },
  );

  it('returns no payout after the owner declines a standalone remainder', () => {
    expect(payoutRemainderDecision(request('0.50', false))).toMatchObject({
      kind: 'no_payout', result: { wholeVnd: '0', donatedVnd: '0', status: 'no_payout' },
    });
  });

  it('sends only the whole portion to payout when the owner keeps the remainder', () => {
    expect(payoutRemainderDecision(request('10000.50', false))).toEqual({
      kind: 'payout_without_donation',
      quote: { requestedVnd: '10000.50', wholeVnd: '10000', remainderVnd: '0.50', currency: 'VND' },
    });
  });

  it.each([['0.50', true], ['10000.50', true]] as const)(
    'never reports an unposted fractional payment or donation (%s, %s)', (amount, decision) => {
      expect(errorFrom(request(amount, decision))).toMatchObject({
        status: 503, body: { code: 'FRACTIONAL_PAYOUT_UNAVAILABLE' },
      });
    },
  );
});
