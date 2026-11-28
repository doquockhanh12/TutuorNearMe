import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { CreatePayoutDto } from './dto/payment.dto.js';

export type PayoutQuote = { requestedVnd: string; wholeVnd: string; remainderVnd: string; currency: 'VND' };

export class PayoutRemainderConsentRequired extends ConflictException {
  constructor(readonly quote: PayoutQuote) {
    super({
      ...quote,
      code: 'PAYOUT_REMAINDER_CONSENT_REQUIRED',
      message: `Bạn không thể rút ${quote.remainderVnd.replace('.', ',')} đồng tiền lẻ. Bạn có muốn quyên góp phần này vào quỹ từ thiện không? Nếu từ chối, phần lẻ sẽ ở lại trong ví.`,
    });
  }
}

/** The provider only accepts whole VND. A quote describes the request, not a wallet balance. */
export function payoutRemainderDecision(input: CreatePayoutDto) {
  const [wholeVnd, decimal = ''] = input.amountMinor.split('.');
  const hundredths = decimal.padEnd(2, '0');
  if (hundredths === '00') return { kind: 'whole' as const, wholeVnd };

  const remainderVnd = '0.' + hundredths;
  const quote = {
    requestedVnd: input.amountMinor,
    wholeVnd,
    remainderVnd,
    currency: input.currency,
  };
  if (input.donateRemainder === undefined) {
    throw new PayoutRemainderConsentRequired(quote);
  }
  if (!input.donateRemainder) {
    if (wholeVnd === '0') {
      return {
        kind: 'no_payout' as const,
        result: { ...quote, status: 'no_payout', donatedVnd: '0', message: 'Bạn đã chọn giữ tiền lẻ trong ví.' },
      };
    }
    return { kind: 'payout_without_donation' as const, quote };
  }
  // The legacy simulator cannot hold or post a fractional VND amount to the user's ledger.
  throw new ServiceUnavailableException({
    ...quote,
    code: 'FRACTIONAL_PAYOUT_UNAVAILABLE',
    message: 'Chưa thể thực hiện yêu cầu rút tiền này. Chưa ghi nhận khoản rút hoặc quyên góp.',
  });
}
