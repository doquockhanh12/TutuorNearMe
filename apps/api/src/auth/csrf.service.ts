
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions } from 'express';

import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

export type CsrfBinding =
  | { kind: 'anonymous' }
  | { kind: 'authenticated'; sessionId: string };

export interface CsrfPair {
  nonce: string;
  token: string;
}

const TOKEN_TTL_SECONDS = 60 * 60;
const CLOCK_TOLERANCE_SECONDS = 60;

const NONCE_PATTERN =
  /^([1-9][0-9]{9,11})\.([A-Za-z0-9_-]{43})$/;

const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const UUID_PATTERN =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Injectable()
export class CsrfService {
  readonly cookieName: string;

  private readonly secret: Buffer;
  private readonly production: boolean;

  constructor(config: ConfigService) {
    this.production =
      config.get<string>('NODE_ENV') === 'production';

    this.cookieName = this.production
      ? '__Host-tnm_csrf'
      : 'tnm_csrf_dev';

    const encodedSecret =
      config.getOrThrow<string>('CSRF_HMAC_KEY');

    const decodedSecret = Buffer.from(
      encodedSecret,
      'base64url',
    );

    if (
      decodedSecret.length !== 32 ||
      decodedSecret.toString('base64url') !== encodedSecret
    ) {
      throw new Error(
        'CSRF_HMAC_KEY must be a 32-byte base64url key',
      );
    }

    this.secret = decodedSecret;
  }

  issue(binding: CsrfBinding): CsrfPair {
    const nonce = [
      Math.floor(Date.now() / 1000),
      randomBytes(32).toString('base64url'),
    ].join('.');

    return {
      nonce,
      token: this.sign(nonce, binding),
    };
  }

  reuse(nonce: unknown, binding: CsrfBinding): string | undefined {
    if (typeof nonce !== 'string' || nonce.length > 200) return undefined;
    const token = this.sign(nonce, binding);
    return this.verify(nonce, token, binding) ? token : undefined;
  }

  verify(
    nonce: unknown,
    token: unknown,
    binding: CsrfBinding,
  ): boolean {
    if (
      typeof nonce !== 'string' ||
      typeof token !== 'string'
    ) {
      return false;
    }

    const match = NONCE_PATTERN.exec(nonce);

    if (!match || !SIGNATURE_PATTERN.test(token)) {
      return false;
    }

    const issuedAt = Number(match[1]);
    const now = Math.floor(Date.now() / 1000);

    if (
      !Number.isSafeInteger(issuedAt) ||
      issuedAt > now + CLOCK_TOLERANCE_SECONDS ||
      now - issuedAt > TOKEN_TTL_SECONDS
    ) {
      return false;
    }

    if (
      binding.kind === 'authenticated' &&
      !UUID_PATTERN.test(binding.sessionId)
    ) {
      return false;
    }

    const expected = this.sign(nonce, binding);

    return timingSafeEqual(
      Buffer.from(token),
      Buffer.from(expected),
    );
  }

  getCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.production,
      sameSite: 'lax',
      path: '/',
      maxAge: TOKEN_TTL_SECONDS * 1000,
    };
  }

  getClearCookieOptions(): CookieOptions {
    const { maxAge: _maxAge, ...options } =
      this.getCookieOptions();

    return options;
  }

  private sign(
    nonce: string,
    binding: CsrfBinding,
  ): string {
    const context =
      binding.kind === 'authenticated'
        ? `session:${binding.sessionId}`
        : 'anonymous';

    return createHmac('sha256', this.secret)
      .update(`tutornearme.csrf.v1\n${context}\n${nonce}`)
      .digest('base64url');
  }
}
