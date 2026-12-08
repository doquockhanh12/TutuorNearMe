import { randomUUID } from 'node:crypto';
import { startPortableAuthProfile } from '../s1-live/gotrue-profile.mjs';

export const storageOrigin = 'https://tnm-s2-storage-fixture.supabase.co';
const bucket = 'user-avatars-private';
const objectBase = `/storage/v1/object/${bucket}`;
const signedBase = `/storage/v1/object/upload/sign/${bucket}`;

export function avatarStorageFixture() {
  const nativeFetch = globalThis.fetch;
  const objects = new Map();
  const signed = new Map();
  const uploads = [];
  let authOrigin;

  function save(url, mimeType, bytes) {
    const grant = signed.get(url.href);
    if (!grant || grant.expiresAt <= Date.now() || objects.has(grant.key)) return false;
    objects.set(grant.key, { mimeType, bytes });
    uploads.push({ key: grant.key, mimeType, bytes });
    return true;
  }

  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === '127.0.0.1') return nativeFetch(input, options);
    if (url.origin !== storageOrigin) throw new Error('Unexpected outbound media-fixture request');
    if (url.pathname.startsWith('/auth/v1/') && authOrigin) {
      return nativeFetch(new URL(url.pathname + url.search, authOrigin), options);
    }
    const method = options?.method || 'GET';
    if (method === 'GET' && url.pathname === `/storage/v1/bucket/${bucket}`) {
      return Response.json({ id: bucket, public: false });
    }
    if (method === 'POST' && url.pathname.startsWith(signedBase + '/')) {
      const key = url.pathname.slice(signedBase.length + 1);
      const expiresAt = Math.floor(Date.now() / 1000 + 120);
      const payload = Buffer.from(JSON.stringify({ exp: expiresAt })).toString('base64url');
      const token = `fixture.${payload}.${randomUUID()}`;
      const uploadUrl = new URL(url.pathname, storageOrigin);
      uploadUrl.searchParams.set('token', token);
      signed.set(uploadUrl.href, { key, expiresAt: expiresAt * 1000 });
      return Response.json({ url: uploadUrl.pathname + uploadUrl.search });
    }
    if (method === 'DELETE' && url.pathname === objectBase) {
      const { prefixes } = JSON.parse(options.body);
      for (const key of prefixes) objects.delete(key);
      return Response.json([]);
    }
    if (method === 'GET' && url.pathname.startsWith(objectBase + '/')) {
      const object = objects.get(url.pathname.slice(objectBase.length + 1));
      return object ? new Response(object.bytes, { headers: { 'Content-Type': object.mimeType } }) : new Response(null, { status: 404 });
    }
    return new Response(null, { status: 404 });
  };

  return {
    uploads,
    objects,
    put(url, mimeType, bytes) { return save(new URL(url), mimeType, bytes); },
    startProfile(options) {
      const gateway = new URL(options.authGatewayOrigin);
      if (gateway.hostname !== '127.0.0.1') throw new Error('Expected loopback GoTrue fixture');
      authOrigin = gateway.origin;
      return startPortableAuthProfile(options);
    },
    async route(route, websiteOrigin) {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === websiteOrigin) return route.continue();
      if (url.origin !== storageOrigin || !signed.has(url.href)) return route.abort();
      const headers = {
        'Access-Control-Allow-Origin': websiteOrigin,
        'Access-Control-Allow-Methods': 'PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, x-upsert',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (request.method() !== 'PUT') return route.abort();
      const bytes = request.postDataBuffer();
      const mimeType = request.headers()['content-type'];
      const accepted = bytes && mimeType && save(url, mimeType, bytes);
      return route.fulfill({ status: accepted ? 200 : 409, headers });
    },
    restore() { globalThis.fetch = nativeFetch; },
  };
}
