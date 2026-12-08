import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AvatarsService } from '../../src/users/avatars.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS, USER_ID } from '../read-test-app.js';

const metadata = `/api/users/${OTHER_ID}/avatar`;
const content = `${metadata}/content`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDYsAAAAASUVORK5CYII=', 'base64');
const active = {
  userId: OTHER_ID,
  avatar: {
    id: '77777777-7777-4777-8777-777777777777', status: 'active' as const,
    mimeType: 'image/png', sizeBytes: png.length, createdAt: '2026-12-08T00:00:00.000Z',
    url: content, expiresIn: 60 as const,
  },
};

describe('T-API-139-AUTH-RBAC T-API-140-AUTH-RBAC current avatar read policy', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  beforeEach(async () => {
    h = await createReadTestApp();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Avatar HTTP fixture forbids outbound provider calls'); }));
  });
  afterEach(async () => {
    try { await h?.app.close(); }
    finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });

  it.each(['learner', 'tutor', 'admin'])('%s may read the active avatar of another account', async role => {
    h.identity.role = role;
    const avatars = h.app.get(AvatarsService);
    const read = vi.spyOn(avatars, 'read').mockResolvedValue(active);
    const bytes = vi.spyOn(avatars, 'content').mockResolvedValue({ buffer: png, mimeType: 'image/png' });
    const client = request(h.app.getHttpServer());
    const auth = (path: string) => client.get(path).set(READ_CONTEXT_HEADERS).set('Cookie', 'tnm_access_dev=valid');
    const receipt = await auth(metadata).expect(200).expect('Cache-Control', 'private, no-store');
    expect(receipt.body).toEqual(active);
    const file = await auth(content).expect(200).expect('Cache-Control', 'private, no-store');
    expect(Buffer.from(file.body)).toEqual(png);

    for (const path of [metadata, content]) {
      await client.get(path).expect(401);
      await client.get(path).set(READ_CONTEXT_HEADERS).set('Cookie', 'tnm_access_dev=expired').expect(401);
    }
    h.identity.role = 'super_admin';
    await auth(metadata).expect(403);
    await auth(content).expect(403);
    expect(read).toHaveBeenCalledExactlyOnceWith(USER_ID, OTHER_ID);
    expect(bytes).toHaveBeenCalledExactlyOnceWith(USER_ID, OTHER_ID, expect.any(AbortSignal));
  });
});
