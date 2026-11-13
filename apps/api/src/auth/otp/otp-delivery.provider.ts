import type { OtpProviderName } from './otp-delivery.config.js';

export const OTP_DELIVERY_PROVIDERS = Symbol('OTP_DELIVERY_PROVIDERS');
export interface OtpDeliveryMessage {
  phone: string;
  /** Supabase generated this value. An adapter must neither persist nor log it. */
  otp: string;
  idempotencyKey: string;
}
export interface OtpDeliveryResult {
  /** An API enqueue/acknowledgement is accepted, never delivered. */
  state: 'accepted' | 'delivered';
  providerReference: string;
}
export interface OtpDeliveryProvider {
  readonly name: OtpProviderName;
  readonly configured: boolean;
  /** Implement only from official provider contracts. Respect signal and never log message/secrets. */
  send(
    message: OtpDeliveryMessage,
    signal: AbortSignal,
  ): Promise<OtpDeliveryResult>;
}
export class OtpDeliveryFailure extends Error {
  readonly code = 'OTP_DELIVERY_UNCONFIRMED';
  constructor() {
    super('OTP delivery could not be confirmed');
  }
}
