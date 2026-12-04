import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIDEO_ALLOWED_TYPES,
  VIDEO_MAX_BYTES,
  VIDEO_PLAYBACK_TYPES,
  confirmVideo,
  createVideoIntent,
  credentialContent,
  ownAvatarContent,
  publishCredential,
  publishVideo,
  uploadAndConfirm,
  uploadAndConfirmAvatar,
  uploadAndConfirmVideo,
  uploadCredential,
  uploadVideoFile,
  userAvatarContent,
  validAvatarContentUrl,
  validCredentialContentUrl,
  validStorageUrl,
  validVideoAccessUrl,
} from '../src/api/tutor-credentials.js';

const url = 'https://project.supabase.co/storage/v1/object/upload/sign/tutor-credentials-private/opaque/file?token=abc';
const videoUrl = 'https://project.supabase.co/storage/v1/object/upload/sign/tutor-videos-private/opaque/clip.mov?token=vtok';
const avatarUrl = 'https://project.supabase.co/storage/v1/object/upload/sign/user-avatars-private/opaque/face.png?token=atok';

test('accepts only HTTPS private bucket URLs and matching upload token', () => {
  assert.equal(validStorageUrl(url, 'upload', 'abc'), true);
  assert.equal(validStorageUrl(videoUrl, 'upload', 'vtok', 'tutor-videos-private'), true);
  assert.equal(validStorageUrl(avatarUrl, 'upload', 'atok', 'user-avatars-private'), true);
  assert.equal(validStorageUrl(videoUrl, 'upload', 'vtok', 'tutor-credentials-private'), false);
  assert.equal(validStorageUrl(avatarUrl, 'upload', 'atok', 'unknown-bucket'), false);
  for (const invalid of [url.replace('https:', 'http:'), url.replace('project.supabase.co', 'evil.example'), url.replace('tutor-credentials-private', 'other'), url.replace('token=abc', 'token=abc&token=evil'), url + '#fragment']) assert.equal(validStorageUrl(invalid, 'upload', 'abc'), false);
  assert.equal(validStorageUrl(url, 'upload', 'wrong'), false);
  assert.equal(validStorageUrl('https://project.supabase.co/storage/v1/object/sign/tutor-credentials-private/opaque/file?token=x', 'access'), true);
  assert.equal(validStorageUrl('https://project.supabase.co/storage/v1/object/sign/tutor-videos-private/opaque/clip.mp4?token=x', 'access', undefined, 'tutor-videos-private'), true);
});

test('upload sends raw bytes without credentials and reports progress', async () => {
  const file = { type: 'application/pdf' }, headers = {};
  const xhr = { upload: {}, open(method, target) { this.method = method; this.target = target; }, setRequestHeader(k, v) { headers[k] = v; }, send(body) { this.body = body; this.upload.onprogress({ lengthComputable: true, loaded: 1, total: 2 }); this.status = 200; this.onload(); } };
  let progress = 0;
  await uploadCredential(file, { url, token: 'abc' }, value => { progress = value; }, () => xhr);
  assert.equal(xhr.withCredentials, false); assert.equal(xhr.method, 'PUT'); assert.equal(xhr.body, file); assert.equal(headers['x-upsert'], 'false'); assert.equal(headers['Content-Type'], file.type); assert.equal(progress, 50);
  await assert.rejects(uploadCredential(file, { url, token: 'wrong' }, () => {}, () => { throw new Error('must not send'); }));
});

test('video upload supports MOV (video/quicktime) with distinct playback vs upload MIME allowlists', async () => {
  assert.deepEqual(VIDEO_ALLOWED_TYPES, ['video/mp4', 'video/webm', 'video/quicktime']);
  assert.deepEqual(VIDEO_PLAYBACK_TYPES, ['video/mp4', 'video/webm']);
  assert.equal(VIDEO_MAX_BYTES, 50_000_000);
  const file = { type: 'video/quicktime' }, headers = {};
  const xhr = { upload: {}, open(method, target) { this.method = method; this.target = target; }, setRequestHeader(k, v) { headers[k] = v; }, send(body) { this.body = body; this.status = 200; this.onload(); } };
  await uploadVideoFile(file, { url: videoUrl, token: 'vtok' }, () => {}, () => xhr);
  assert.equal(xhr.withCredentials, false);
  assert.equal(xhr.method, 'PUT');
  assert.equal(xhr.timeout, 300000);
  assert.equal(headers['Content-Type'], 'video/quicktime');
  await assert.rejects(uploadVideoFile(file, { url, token: 'abc' }, () => {}, () => { throw new Error('wrong bucket must not send'); }));
});

test('retry confirms uncertain upload before deciding whether to resend', async () => {
  const calls = [], job = { file: {}, confirmOp: 'same-operation' }, intent = { id: 'doc', upload: {} };
  const operations = { confirm: async (id, op) => { calls.push(['confirm', id, op]); return { ok: true }; }, upload: async () => calls.push(['upload']) };
  assert.equal((await uploadAndConfirm(job, intent, true, () => {}, operations)).ok, true);
  assert.deepEqual(calls, [['confirm', 'doc', 'same-operation']]);
  calls.length = 0;
  let count = 0;
  operations.confirm = async () => { calls.push(['confirm']); return ++count === 1 ? { ok: false, code: 'CREDENTIAL_OBJECT_MISSING' } : { ok: true }; };
  assert.equal((await uploadAndConfirm(job, intent, true, () => {}, operations)).ok, true);
  assert.deepEqual(calls, [['confirm'], ['upload'], ['confirm']]);
  job.uploaded = false; calls.length = 0;
  operations.confirm = async () => { calls.push(['confirm']); return { ok: false, code: 'DOCUMENT_STATE_CONFLICT' }; };
  assert.equal((await uploadAndConfirm(job, intent, true, () => {}, operations)).ok, false);
  assert.deepEqual(calls, [['confirm']]);
});

test('video and avatar confirm helpers respect bucket-specific missing codes and transcoding states', async () => {
  const videoCalls = [];
  const videoJob = { file: { type: 'video/quicktime' }, confirmOp: 'vid-op' };
  const videoOps = {
    upload: async () => { videoCalls.push(['upload']); },
    confirm: async (id, op) => {
      videoCalls.push(['confirm', id, op]);
      return videoCalls.filter(c => c[0] === 'confirm').length === 1
        ? { ok: false, code: 'VIDEO_OBJECT_MISSING' }
        : { ok: false, code: 'VIDEO_PROCESSING_PENDING' };
    },
  };
  const pending = await uploadAndConfirmVideo(videoJob, { id: 'vid-1', upload: {} }, true, () => {}, videoOps);
  assert.equal(pending.ok, false);
  assert.equal(pending.code, 'VIDEO_PROCESSING_PENDING');
  assert.equal(videoJob.uploaded, true);
  assert.deepEqual(videoCalls, [['confirm', 'vid-1', 'vid-op'], ['upload'], ['confirm', 'vid-1', 'vid-op']]);

  // Retry confirm on VIDEO_PROCESSING_PENDING must reuse existing uploaded object without re-uploading.
  videoOps.confirm = async (id, op) => { videoCalls.push(['reconfirm', id, op]); return { ok: true, data: { id } }; };
  const done = await uploadAndConfirmVideo(videoJob, { id: 'vid-1', upload: {} }, true, () => {}, videoOps);
  assert.equal(done.ok, true);
  assert.equal(videoCalls.at(-1)[0], 'reconfirm');

  const avatarCalls = [];
  const avatarJob = { file: { type: 'image/png' }, confirmOp: 'av-op' };
  const avatarOps = {
    upload: async () => { avatarCalls.push('upload'); },
    confirm: async id => {
      avatarCalls.push('confirm');
      return avatarCalls.includes('upload') ? { ok: true, data: { id } } : { ok: false, code: 'AVATAR_OBJECT_MISSING' };
    },
  };
  assert.equal((await uploadAndConfirmAvatar(avatarJob, { id: 'av-1', upload: {} }, true, () => {}, avatarOps)).ok, true);
  assert.deepEqual(avatarCalls, ['confirm', 'upload', 'confirm']);
});

test('preview accepts only the authenticated route for the selected document, video, and avatar', () => {
  assert.equal(validCredentialContentUrl('/api/tutors/me/documents/doc/content', 'doc'), true);
  for (const value of ['https://evil.test/api/tutors/me/documents/doc/content', '/api/tutors/me/documents/other/content', '/api/tutors/me/documents/doc/content?token=x']) {
    assert.equal(validCredentialContentUrl(value, 'doc'), false);
  }
  assert.equal(validVideoAccessUrl('/api/tutors/me/videos/vid-1/access', 'vid-1'), true);
  assert.equal(validVideoAccessUrl('/api/tutors/me/videos/vid-2/access', 'vid-1'), false);
  assert.equal(validAvatarContentUrl('/api/users/me/avatar/content'), true);
  assert.equal(validAvatarContentUrl('/api/users/user-9/avatar/content', 'user-9'), true);
  assert.equal(validAvatarContentUrl('https://lh3.googleusercontent.com/avatar.png', 'user-9'), false);
});

test('content fetch uses session cookies and bounds bytes even without Content-Length', async () => {
  const original = globalThis.fetch;
  let canceled = false;
  try {
    globalThis.fetch = async (target, options) => {
      assert.equal(target, '/api/tutors/me/documents/doc/content');
      assert.equal(options.credentials, 'include');
      return new Response(new ReadableStream({
        pull(controller) { controller.enqueue(new Uint8Array(6 * 1024 * 1024)); },
        cancel() { canceled = true; },
      }), { headers: { 'Content-Type': 'application/pdf' } });
    };
    const result = await credentialContent('doc');
    assert.equal(result.ok, false);
    assert.equal(result.code, 'FILE_TOO_LARGE');
    assert.equal(canceled, true);
    globalThis.fetch = async (target, options) => {
      assert.equal(options.credentials, 'include');
      return new Response('png', { headers: { 'Content-Type': 'image/png' } });
    };
    const valid = await credentialContent('doc');
    assert.equal(valid.ok, true);
    assert.equal(valid.data.type, 'image/png');
    assert.equal(valid.data.size, 3);

    const fetched = [];
    globalThis.fetch = async target => {
      fetched.push(target);
      return new Response('jpg', { headers: { 'Content-Type': 'image/jpeg' } });
    };
    assert.equal((await ownAvatarContent()).ok, true);
    assert.equal((await userAvatarContent('u/1')).ok, true);
    assert.deepEqual(fetched, ['/api/users/me/avatar/content', '/api/users/u%2F1/avatar/content']);
  } finally { globalThis.fetch = original; }
});

test('publication toggles and video intent/confirm helpers hit exact REST endpoints', async () => {
  const original = globalThis.fetch;
  const requests = [];
  try {
    globalThis.fetch = async (target, options = {}) => {
      if (String(target).includes('/api/auth/csrf')) {
        return new Response(JSON.stringify({ csrfToken: 'csrf-tok' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      requests.push({ target: String(target), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    await publishCredential('doc-1', 'op-pub-doc', true);
    await createVideoIntent({ fileName: 'intro.mov', mimeType: 'video/quicktime', sizeBytes: 1024, title: 'Demo' });
    await confirmVideo('vid-1', 'op-conf-vid');
    await publishVideo('vid-1', 'op-pub-vid', false);
    assert.deepEqual(requests, [
      { target: '/api/tutors/me/documents/doc-1/publication', method: 'POST', body: { operationId: 'op-pub-doc', published: true } },
      { target: '/api/tutors/me/videos/upload-intents', method: 'POST', body: { fileName: 'intro.mov', mimeType: 'video/quicktime', sizeBytes: 1024, title: 'Demo' } },
      { target: '/api/tutors/me/videos/vid-1/confirm', method: 'POST', body: { operationId: 'op-conf-vid' } },
      { target: '/api/tutors/me/videos/vid-1/publication', method: 'POST', body: { operationId: 'op-pub-vid', published: false } },
    ]);
  } finally { globalThis.fetch = original; }
});

test('canceling an upload aborts the transport and prevents confirm after upload', async () => {
  const controller = new AbortController();
  const xhr = { upload: {}, open() {}, setRequestHeader() {}, send() {}, abort() { this.onabort(); } };
  const work = uploadCredential({ type: 'image/png' }, { url, token: 'abc' }, () => {}, () => xhr, controller.signal);
  controller.abort();
  await assert.rejects(work, /đã bị hủy/);
  let confirmed = false;
  const second = new AbortController();
  await assert.rejects(uploadAndConfirm({ file: {}, signal: second.signal }, {}, false, () => {}, {
    upload: async () => second.abort(), confirm: async () => { confirmed = true; },
  }), /đã bị hủy/);
  assert.equal(confirmed, false);
});
