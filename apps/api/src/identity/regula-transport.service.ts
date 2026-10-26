import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { imageEvidence } from './regula-schema.js';

type Provider = 'REGULA_FACE_URL' | 'REGULA_DOCUMENT_URL';
const fail = (code: string): never => { throw new ServiceUnavailableException({ code, message: code }); };
const limit = 12 * 1024 * 1024;

export function providerNetworkFailure(error: unknown, timedOut: boolean, stage: string) {
  const code = timedOut ? 'KYC_PROVIDER_TIMEOUT' : 'KYC_PROVIDER_NETWORK_ERROR';
  const nested = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
  const systemCode = nested && typeof nested === 'object' && 'code' in nested ? nested.code : undefined;
  const allowed = ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN',
    'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_REQ_CONTENT_LENGTH_MISMATCH'];
  const cause = typeof systemCode === 'string' && allowed.includes(systemCode)
    ? Object.assign(new Error('Provider connection failed'), { code: systemCode }) : undefined;
  return new ServiceUnavailableException({ code, message: code, stage }, { cause });
}

/** Only configured provider/storage origins; redirects and embedded credentials are forbidden. */
@Injectable()
export class RegulaTransportService {
  private origin(env: Provider): URL {
    const base = process.env[env];
    if (!base) return fail('KYC_PROVIDER_NOT_CONFIGURED');
    let origin: URL;
    try { origin = new URL(base); } catch { return fail('KYC_PROVIDER_URL_INVALID'); }
    if (!this.safeUrl(origin) || origin.search || origin.pathname !== '/') return fail('KYC_PROVIDER_URL_INVALID');
    return origin;
  }

  private safeUrl(url: URL): boolean {
    return !url.username && !url.password && !url.hash && ['https:', 'http:'].includes(url.protocol)
      && (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      && !/(^|\.)regulaforensics\.com$/i.test(url.hostname);
  }

  async request(env: Provider, path: string, body?: unknown): Promise<unknown> {
    const origin = this.origin(env);
    if (!/^\/api\/[A-Za-z0-9/?=&_-]+$/.test(path) || path.includes('..') || path.includes('//')) {
      return fail('KYC_PROVIDER_PATH_INVALID');
    }
    const bytes = await this.fetchBytes(new URL(path, origin), body, false, process.env[env.replace('_URL', '_AUTH_TOKEN')]);
    try { return JSON.parse(bytes.toString('utf8')) as unknown; }
    catch { return fail('KYC_PROVIDER_SCHEMA_INVALID'); }
  }

  async image(env: Provider, reference: unknown, tag: string, transactionId: string) {
    const origin = this.origin(env);
    if (typeof reference !== 'string') return fail('KYC_PROVIDER_SCHEMA_INVALID');
    let url: URL;
    try { url = new URL(reference, origin); } catch { return fail('KYC_PROVIDER_STORAGE_URL_INVALID'); }
    const allowed = [origin.origin];
    for (const entry of (process.env.REGULA_FACE_STORAGE_ORIGINS || '').split(',').filter(Boolean)) {
      let configured: URL;
      try { configured = new URL(entry.trim()); } catch { return fail('KYC_PROVIDER_STORAGE_URL_INVALID'); }
      if (!this.safeUrl(configured) || configured.pathname !== '/' || configured.search) return fail('KYC_PROVIDER_STORAGE_URL_INVALID');
      allowed.push(configured.origin);
    }
    let segments: string[];
    try { segments = url.pathname.split('/').map(segment => decodeURIComponent(segment)); }
    catch { return fail('KYC_PROVIDER_STORAGE_URL_INVALID'); }
    const binding = segments.findIndex((segment, i) => segment === tag && segments[i + 1] === transactionId);
    if (!this.safeUrl(url) || !allowed.includes(url.origin) || binding < 0
      || segments.some(segment => segment.includes('/') || segment.includes('\\') || segment.includes('%') || segment === '..' || segment === '.')) {
      return fail('KYC_PROVIDER_STORAGE_URL_INVALID');
    }
    const bytes = await this.fetchBytes(url, undefined, true, url.origin === origin.origin ? process.env[env.replace('_URL', '_AUTH_TOKEN')] : undefined);
    return imageEvidence(bytes.toString('base64'));
  }

  private async fetchBytes(url: URL, body: unknown, binary: boolean, serverToken?: string): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Accept: binary ? 'image/png,image/jpeg,application/octet-stream' : 'application/json',
          ...(serverToken ? { Authorization: `Bearer ${serverToken}` } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error', cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) return fail('KYC_PROVIDER_HTTP_ERROR');
      const type = (response.headers.get('content-type') || '').toLowerCase().split(';')[0];
      if (binary ? !['image/png', 'image/jpeg', 'application/octet-stream'].includes(type) : type !== 'application/json') {
        return fail('KYC_PROVIDER_SCHEMA_INVALID');
      }
      const size = Number(response.headers.get('content-length') || 0);
      if (size > limit) return fail('KYC_PROVIDER_RESPONSE_TOO_LARGE');
      if (!response.body) return fail('KYC_PROVIDER_SCHEMA_INVALID');
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        length += next.value.length;
        if (length > limit) { await reader.cancel(); return fail('KYC_PROVIDER_RESPONSE_TOO_LARGE'); }
        chunks.push(next.value);
      }
      return Buffer.concat(chunks);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      // Provider payloads, keys and URLs must never appear in the public error or logs.
      const stage = binary ? 'provider_image' : body === undefined && /^\/api\/v2\/transaction\/[^/]+$/.test(url.pathname)
        ? 'document_metadata' : 'provider_request';
      throw providerNetworkFailure(error, controller.signal.aborted, stage);
    } finally { clearTimeout(timer); controller.abort(); }
  }
}
