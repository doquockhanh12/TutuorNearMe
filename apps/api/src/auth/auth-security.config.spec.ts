import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Request, Response } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { applicationCorsOptions, applicationOrigin, trustedProxyConfig } from './auth-security.config.js';
import { CsrfGuard } from './csrf.guard.js';
import { CsrfService } from './csrf.service.js';

const key = Buffer.alloc(32, 7).toString('base64url');
const config = (values: Record<string, string> = {}) => new ConfigService({
  NODE_ENV: 'development', APP_ORIGIN: '', TRUSTED_PROXY_CIDRS: '',
  FRONTEND_URL: 'http://localhost:5173', CSRF_HMAC_KEY: key, ...values,
});

describe('canonical CORS and CSRF application origin', () => {
  it.each(['http://localhost:5173', 'http://localhost:5173/'])('normalizes development origin %s', origin => {
    const settings = config({ FRONTEND_URL: origin });
    expect(applicationOrigin(settings)).toBe('http://localhost:5173');
    expect(applicationCorsOptions(settings).origin).toBe(applicationOrigin(settings));
  });

  it('uses APP_ORIGIN for production CORS and CSRF even when FRONTEND_URL differs', () => {
    const settings = config({ NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.test/' });
    const origin = applicationCorsOptions(settings).origin;
    expect(origin).toBe('https://app.example.test');
    const csrf = new CsrfService(settings);
    const pair = csrf.issue({ kind: 'anonymous' });
    const guard = new CsrfGuard(settings, csrf);
    const attempt = (requestOrigin: string) => guard.canActivate(new ExecutionContextHost([{
      method: 'POST', cookies: { [csrf.cookieName]: pair.nonce },
      get: (name: string) => name === 'origin' ? requestOrigin : name === 'x-csrf-token' ? pair.token : undefined,
    }], class Probe {}, function mutation() {}));
    expect(attempt(origin as string)).toBe(true);
    expect(() => attempt('http://localhost:5173')).toThrow('Invalid request origin');
  });

  it.each([
    'http://app.example.test', 'https://app.example.test/path',
    'https://user:password@app.example.test', 'https://app.example.test?query=value',
    'https://app.example.test#fragment', 'file:///tmp/app', 'not-a-url',
  ])('rejects an unsafe production origin %s', origin => {
    const settings = config({ NODE_ENV: 'production', APP_ORIGIN: origin });
    expect(() => applicationCorsOptions(settings)).toThrow();
    expect(() => new CsrfGuard(settings, new CsrfService(settings))).toThrow();
  });

  it('does not silently use FRONTEND_URL if production APP_ORIGIN is missing', () => {
    expect(() => applicationOrigin(config({ NODE_ENV: 'production' }))).toThrow();
  });
});

describe('explicit trusted proxy configuration', () => {
  it('does not trust proxies by default or for a blank setting', () => {
    expect(trustedProxyConfig(config())).toBe(false);
    expect(trustedProxyConfig(config({ TRUSTED_PROXY_CIDRS: ' ' }))).toBe(false);
  });
  it('accepts explicit IPv4/IPv6 proxy IPs and bounded CIDRs only', () => {
    expect(trustedProxyConfig(config({ TRUSTED_PROXY_CIDRS: '192.0.2.10, 198.51.100.0/24, ::1/128, 192.0.2.10' })))
      .toEqual(['192.0.2.10', '198.51.100.0/24', '::1/128']);
  });
  it.each(['true', '*', '1', 'loopback', '10.0.0.1,', '0.0.0.0/0', '::/0',
    '192.0.2.0/33', '::1/129', '::1/-1', '192.0.2.0/24/1', 'fe80::1%eth0'])('rejects unsafe trust setting %s', value => {
    expect(() => trustedProxyConfig(config({ TRUSTED_PROXY_CIDRS: value }))).toThrow('TRUSTED_PROXY_CIDRS');
  });
});

describe('Express forwarding boundary and canonical CORS', () => {
  let app: INestApplication | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });

  async function probe(settings: ConfigService) {
    const module = await Test.createTestingModule({}).compile();
    app = module.createNestApplication();
    app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(settings));
    app.enableCors(applicationCorsOptions(settings));
    app.use('/probe', (req: Request, res: Response) => res.json({ ip: req.ip, peer: req.socket.remoteAddress, protocol: req.protocol }));
    await app.init();
    return request(app.getHttpServer());
  }

  it('ignores forged X-Forwarded-For and X-Forwarded-Proto from an untrusted direct peer', async () => {
    const server = await probe(config());
    const response = await server.get('/probe').set('X-Forwarded-For', '203.0.113.99')
      .set('X-Forwarded-Proto', 'https').expect(200);
    expect(response.body.ip).toBe(response.body.peer);
    expect(response.body.ip).not.toBe('203.0.113.99');
    expect(response.body.protocol).toBe('http');
  });

  it('ignores forwarding headers when the peer is outside the configured proxy CIDRs', async () => {
    const server = await probe(config({ TRUSTED_PROXY_CIDRS: '192.0.2.0/24' }));
    const response = await server.get('/probe').set('X-Forwarded-For', '203.0.113.99').expect(200);
    expect(response.body.ip).toBe(response.body.peer);
  });

  it('selects the nearest untrusted client, not a forged leftmost address', async () => {
    // Loopback is explicitly trusted only inside this isolated test, not deployment config.
    const server = await probe(config({ TRUSTED_PROXY_CIDRS: '127.0.0.1/32,::1/128' }));
    const response = await server.get('/probe')
      .set('X-Forwarded-For', '203.0.113.99, 198.51.100.7').expect(200);
    expect(response.body.ip).toBe('198.51.100.7');
  });

  it('returns the production canonical CORS header without a trailing slash', async () => {
    const server = await probe(config({ NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.test/' }));
    const response = await server.options('/probe').set('Origin', 'https://app.example.test')
      .set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'x-csrf-token').expect(204);
    expect(response.headers['access-control-allow-origin']).toBe('https://app.example.test');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('allows the two V5 account context headers without allowing a browser to claim native transport', async () => {
    const server = await probe(config({ FRONTEND_URL: 'http://127.0.0.1:5173' }));
    const response = await server.options('/probe').set('Origin', 'http://127.0.0.1:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-account-id,x-account-context,x-csrf-token').expect(204);
    const allowed = String(response.headers['access-control-allow-headers']).toLowerCase().split(',');
    expect(allowed).toContain('x-account-id'); expect(allowed).toContain('x-account-context');
    expect(allowed).not.toContain('x-tnm-client');
  });
});
