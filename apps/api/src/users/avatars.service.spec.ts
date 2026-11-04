import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { AvatarsService, type AvatarRecord } from './avatars.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const op = '22222222-2222-4222-8222-222222222222';
const key = `${id}/${op}`;
const avatar: AvatarRecord = { id, status: 'pending_upload', mimeType: 'image/png', sizeBytes: 1, createdAt: '2026-11-01T00:00:00Z' };
const reference = { avatar, storageKey: key, expiresAt: new Date(Date.now() + 7300000).toISOString() };
function setup() {
  const raw = vi.fn(), execute = vi.fn().mockResolvedValue(1);
  const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: raw, $executeRaw: execute }));
  const service = new AvatarsService({ $transaction: transaction } as unknown as PrismaService,
    new ConfigService({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' }));
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const bucket = () => new Response(JSON.stringify({ id: 'user-avatars-private', public: false }));
  return { service, raw, execute, fetch, bucket };
}
afterEach(() => vi.unstubAllGlobals());
describe('Avatar validation, access and recoverable deletion', () => {
  it('does not sign a URL when no avatar exists', async () => {
    const { service, raw, fetch } = setup(); raw.mockResolvedValue([{ data: null }]);
    expect(await service.read('viewer', 'owner')).toEqual({ userId: 'owner', avatar: null });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('any authenticated principal gets only public avatar metadata through authenticated delivery', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: { ...reference, avatar: { ...avatar, status: 'active' } } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(JSON.stringify({ signedURL: `/object/sign/user-avatars-private/${key}?token=short` })));
    const result = await service.read('viewer', 'owner');
    expect(result).toMatchObject({ userId: 'owner', avatar: { id, status: 'active', expiresIn: 60 } });
    expect(result.avatar).not.toHaveProperty('storageKey'); expect(raw).toHaveBeenCalledTimes(1);
    expect(result.avatar?.url).toBe('/api/users/owner/avatar/content'); expect(fetch).not.toHaveBeenCalled();
  });
  it('does not return stale bytes when removal wins during download', async () => {
    const { service, raw, fetch, bucket } = setup();
    raw.mockResolvedValueOnce([{ data: { ...reference, sha256: createHash('sha256').update('x').digest('hex') } }]).mockResolvedValueOnce([{ data: null }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('x'));
    await expect(service.content('viewer','owner')).rejects.toMatchObject({ status: 409, response: { code: 'AVATAR_STATE_CONFLICT' } });
  });
  it('rejects changed avatar bytes against persisted SHA-256', async () => {
    const { service, raw, fetch, bucket } = setup();
    raw.mockResolvedValue([{ data: { ...reference, sha256: 'a'.repeat(64) } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('x'));
    await expect(service.content('viewer', 'owner')).rejects.toMatchObject({ status: 503 });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('missing upload never reaches confirmation or changes the active pointer', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: reference }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(service.confirm('owner',id,op)).rejects.toMatchObject({ status: 409, response: { code: 'AVATAR_OBJECT_MISSING' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it.each(['image/webp','application/pdf','image/gif'])('cannot confirm %s as an avatar', async mimeType => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: { ...reference, avatar: { ...avatar, mimeType } } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('x'));
    await expect(service.confirm('owner',id,op)).rejects.toMatchObject({ status: 422, response: { code: 'AVATAR_INVALID_CONTENT' } });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it.each(['png','jpeg'] as const)('fully decodes actual %s before changing the avatar', async format => {
    const { service, raw, fetch, bucket } = setup();
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).toFormat(format).toBuffer();
    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    raw.mockResolvedValueOnce([{ data: { ...reference, avatar: { ...avatar, mimeType, sizeBytes: bytes.length } } }])
      .mockResolvedValueOnce([{ data: { ...avatar, status: 'active' } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response(new Uint8Array(bytes)));
    expect(await service.confirm('owner',id,op)).toMatchObject({ status: 'active' });
    expect(JSON.parse(raw.mock.calls[1].at(-1))).toMatchObject({ mimeType, sizeBytes: bytes.length, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
  });
  it('rejects renamed non-image bytes without finalizing', async () => {
    const { service, raw, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: { ...reference, avatar: { ...avatar, sizeBytes: 5 } } }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('hello'));
    await expect(service.confirm('owner',id,op)).rejects.toMatchObject({ status: 422 });
    expect(raw).toHaveBeenCalledTimes(1);
  });
  it('does not call Storage before an ownership rejection', async () => {
    const { service, raw, fetch } = setup(); raw.mockRejectedValueOnce({ code: 'TC003' });
    await expect(service.confirm('other',id,op)).rejects.toMatchObject({ status: 404 }); expect(fetch).not.toHaveBeenCalled();
  });
  it('does not finalize when Storage still has the object', async () => {
    const { service, raw, execute, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: [{ id, storageKey: key, lease: op }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('present'));
    await service.cleanup('owner');
    expect(execute.mock.calls.some(c => c[0].join('').includes('user_avatar_cleanup_failed'))).toBe(true);
    expect(execute.mock.calls.some(c => c[0].join('').includes('user_avatar_cleanup_complete'))).toBe(false);
  });
  it('uses executeRaw for void completion and keeps claims scoped to the owner', async () => {
    const { service, raw, execute, fetch, bucket } = setup(); raw.mockResolvedValue([{ data: [{ id, storageKey: key, lease: op }] }]);
    fetch.mockResolvedValueOnce(bucket()).mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(new Response('', { status: 404 }));
    await service.cleanup('owner');
    expect(raw.mock.calls[0].slice(1)).toEqual(['owner']);
    expect(execute.mock.calls.some(c => c[0].join('').includes('user_avatar_cleanup_complete'))).toBe(true);
    expect(raw).toHaveBeenCalledTimes(1);
  });
});
