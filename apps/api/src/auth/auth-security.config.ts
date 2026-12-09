import { isIP } from 'node:net';
import type { ConfigService } from '@nestjs/config';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

/** One canonical origin for both CORS and CSRF; never allow a URL path or credentials. */
export function applicationOrigin(config: ConfigService): string {
  const production = config.get<string>('NODE_ENV') === 'production';
  const configured = config.getOrThrow<string>(production ? 'APP_ORIGIN' : 'FRONTEND_URL');
  try {
    const url = new URL(configured);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash ||
      url.href !== `${url.origin}/` || (production && url.protocol !== 'https:')) {
      throw new Error();
    }
    return url.origin;
  } catch {
    throw new Error('Invalid application origin');
  }
}

export function applicationCorsOptions(config: ConfigService): CorsOptions {
  return {
    origin: applicationOrigin(config),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Authorization', 'Idempotency-Key', 'X-Account-Id', 'X-Account-Context', 'X-Class-Revision'],
    exposedHeaders: ['X-Request-Id'],
  };
}

/**
 * Explicit proxy IPs/CIDRs only. An unknown deployment topology must not enable trust.
 * The operator must restrict direct API ingress and verify the listed proxies append or
 * overwrite forwarding headers. Never use req.ips[0] or parse X-Forwarded-For directly.
 * Hop-count and blanket trust are deliberately unsupported because alternate shorter
 * ingress paths would let a client supply its own address.
 */
export function trustedProxyConfig(config: ConfigService): false | string[] {
  const configured = config.get<string>('TRUSTED_PROXY_CIDRS');
  if (configured === undefined || configured.trim() === '') return false;
  const entries = configured.split(',').map(value => value.trim());
  for (const entry of entries) {
    const parts = entry.split('/');
    const address = parts[0] ?? '';
    const version = isIP(address);
    const prefix = parts[1];
    if (!version || address.includes('%') || parts.length > 2 ||
      (prefix !== undefined && (!/^[1-9]\d*$/.test(prefix) ||
        Number(prefix) > (version === 4 ? 32 : 128)))) {
      throw new Error('TRUSTED_PROXY_CIDRS must contain explicit proxy IP addresses or nonzero CIDRs');
    }
  }
  return [...new Set(entries)];
}
