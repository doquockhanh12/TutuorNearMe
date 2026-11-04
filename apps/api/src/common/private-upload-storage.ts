import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { ResourceBulkhead } from './resource-bulkhead.js';

// Shared across document/avatar/review services for bounded download and verification work.
const privateReads = new ResourceBulkhead(4, 16, 3000);

// Shared transport only; each domain keeps its own authorization and database lifecycle.
export class PrivateUploadStorage {
  constructor(protected readonly config: ConfigService, protected readonly uploadBucket: string, protected readonly errorScope: 'DOCUMENT' | 'AVATAR' | 'VIDEO') {}

  protected async uploadGrant(key: string, horizon: string) {
    const response = await this.request(`/storage/v1/object/upload/sign/${this.uploadBucket}/${key}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-upsert': 'false' }, body: '{}',
    });
    if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
    const result: unknown = await response.json().catch(() => null);
    const url = this.signedUrl(result && typeof result === 'object' ? Reflect.get(result, 'url') : null,
      `/storage/v1/object/upload/sign/${this.uploadBucket}/${key}`);
    const token = url.searchParams.get('token');
    if (!token) throw this.unavailable();
    let expiresAt: number;
    try { expiresAt = Number(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp) * 1000; }
    catch { throw this.unavailable(); }
    const upperBound = Date.parse(horizon);
    if (!Number.isFinite(expiresAt) || !Number.isFinite(upperBound) || expiresAt <= Date.now() || expiresAt > upperBound) throw this.unavailable();
    return { url: url.toString(), token, expiresAt: new Date(expiresAt).toISOString() };
  }

  protected async boundedFileWork<T>(work: () => Promise<T>, signal?: AbortSignal) {
    let release: () => void;
    try { release = await privateReads.acquire(signal); } catch { throw this.unavailable(); }
    try { return await work(); } finally { release(); }
  }

  protected async verifiedContent(key: string, mimeType: string, sizeBytes: number, sha256: string,
    authorize: () => Promise<void>, signal?: AbortSignal) {
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(mimeType)
      || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 10 * 1024 * 1024
      || !/^[a-f0-9]{64}$/.test(sha256 ?? '')) throw this.unavailable();
    return this.boundedFileWork(async () => {
      await this.assertPrivateBucket(signal);
      const response = await this.request(`/storage/v1/object/${this.uploadBucket}/${this.storagePath(key)}`, { signal });
      if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
      const buffer = await this.bounded(response, sizeBytes).catch(() => { throw this.unavailable(); });
      if (buffer.length !== sizeBytes || createHash('sha256').update(buffer).digest('hex') !== sha256) throw this.unavailable();
      await authorize();
      if (signal?.aborted) throw this.unavailable();
      return { buffer, mimeType };
    }, signal);
  }

  protected async deleteObjectAndVerify(key: string) {
    const path = this.storagePath(key);
    await this.assertPrivateBucket();
    const response = await this.request(`/storage/v1/object/${this.uploadBucket}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [key] }),
    });
    await response.body?.cancel();
    if (!response.ok) throw this.unavailable();
    const verification = await this.request(`/storage/v1/object/${this.uploadBucket}/${path}`);
    if (!await this.objectMissing(verification)) throw this.unavailable();
  }

  protected unavailable() { return new ServiceUnavailableException({ code: `${this.errorScope}_STORAGE_UNAVAILABLE`, message: 'Private document storage is temporarily unavailable' }); }
  protected storage() {
    const secret = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    let url: URL;
    try { url = new URL(this.config.get<string>('SUPABASE_URL') ?? ''); } catch { throw this.unavailable(); }
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !secret) throw this.unavailable();
    return { url, secret };
  }
  protected async request(path: string, init: RequestInit = {}, timeoutMs = 20000) {
    const { url, secret } = this.storage();
    const headers = new Headers(init.headers);
    headers.set('apikey', secret); headers.set('Authorization', `Bearer ${secret}`);
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    try { return await fetch(new URL(path, url), { ...init, headers, redirect: 'error', cache: 'no-store', signal }); }
    catch { throw this.unavailable(); }
  }
  protected signedUrl(path: unknown, expectedPath: string) {
    if (typeof path !== 'string') throw this.unavailable();
    const base = this.storage().url;
    // Storage responses use /object/... relative to /storage/v1, or the full endpoint.
    const normalized = path.startsWith('/object/') ? `/storage/v1${path}` : path;
    let url: URL;
    try { url = new URL(normalized, base); } catch { throw this.unavailable(); }
    if (url.origin !== base.origin || url.pathname !== expectedPath || url.username || url.password || url.hash
      || !url.searchParams.get('token') || [...url.searchParams.keys()].some(key => key !== 'token')) throw this.unavailable();
    return url;
  }
  protected async assertPrivateBucket(signal?: AbortSignal) {
    const response = await this.request(`/storage/v1/bucket/${this.uploadBucket}`, { signal });
    if (!response.ok) { await response.body?.cancel(); throw this.unavailable(); }
    const info: unknown = await response.json().catch(() => null);
    if (!info || typeof info !== 'object' || Reflect.get(info, 'id') !== this.uploadBucket || Reflect.get(info, 'public') !== false) throw this.unavailable();
  }
  protected async objectMissing(response: Response) {
    if (response.status === 404) { await response.body?.cancel(); return true; }
    if (response.status !== 400) { await response.body?.cancel(); return false; }
    try {
      // Storage's legacy download endpoint returns HTTP400 with an explicit nested404.
      const body: unknown = JSON.parse((await this.bounded(response, 4096)).toString('utf8'));
      if (!body || typeof body !== 'object') return false;
      const status = Reflect.get(body, 'statusCode');
      return Reflect.get(body, 'code') === 'NoSuchKey'
        || ((status === '404' || status === 404) && Reflect.get(body, 'error') === 'not_found');
    } catch { return false; }
  }
  protected async bounded(response: Response, maximumBytes = 10 * 1024 * 1024) {
    const reader = response.body?.getReader();
    if (!reader) throw this.unavailable();
    const parts: Uint8Array[] = []; let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        size += value.length;
        if (size > maximumBytes) throw new BadRequestException({ code: `${this.errorScope}_TOO_LARGE`, message: 'Uploaded file exceeds its size limit' });
        parts.push(value);
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw this.unavailable();
    } finally { await reader.cancel().catch(() => undefined); }
    return Buffer.concat(parts, size);
  }

  protected storagePath(key: string) {
    // oxlint-disable-next-line no-control-regex -- Reject control bytes in stored object references.
    if (!key || key.length > 1024 || key.startsWith('/') || /[\x00-\x1f\x7f\\]/.test(key)
      || key.split('/').some(part => !part || part === '.' || part === '..')) throw this.unavailable();
    return key.split('/').map(encodeURIComponent).join('/');
  }

}
