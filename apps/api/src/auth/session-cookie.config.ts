
import type { CookieOptions } from 'express';

export type AuthCookieType = 'access' | 'refresh';

const ACCESS_MAX_AGE_MS = 15 * 60 * 1000;
const REFRESH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function getAuthCookieName(
  type: AuthCookieType,
  nodeEnv: string | undefined,
): string {
  if (nodeEnv === 'production') {
    return type === 'access'
      ? '__Host-tnm_access'
      : '__Secure-tnm_refresh';
  }

  return type === 'access'
    ? 'tnm_access_dev'
    : 'tnm_refresh_dev';
}

export function getAuthCookieOptions(
  type: AuthCookieType,
  nodeEnv: string | undefined,
): CookieOptions {
  const isProduction = nodeEnv === 'production';

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: type === 'access' ? '/' : '/api/auth',
    maxAge:
      type === 'access'
        ? ACCESS_MAX_AGE_MS
        : REFRESH_MAX_AGE_MS,
  };
}

export function getClearAuthCookieOptions(
  type: AuthCookieType,
  nodeEnv: string | undefined,
): CookieOptions {
  const { maxAge: _maxAge, ...options } =
    getAuthCookieOptions(type, nodeEnv);

  return options;
}
