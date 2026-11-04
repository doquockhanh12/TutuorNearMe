import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadCredential, validStorageUrl, validCredentialContentUrl, uploadAndConfirm, credentialContent } from '../src/api/tutor-credentials.js';
const url = 'https://project.supabase.co/storage/v1/object/upload/sign/tutor-credentials-private/opaque/file?token=abc';
test('accepts only HTTPS private bucket URLs and matching upload token', () => {
  assert.equal(validStorageUrl(url, 'upload', 'abc'), true);
  for (const invalid of [url.replace('https:', 'http:'), url.replace('project.supabase.co', 'evil.example'), url.replace('tutor-credentials-private', 'other'), url.replace('token=abc', 'token=abc&token=evil'), url + '#fragment']) assert.equal(validStorageUrl(invalid, 'upload', 'abc'), false);
  assert.equal(validStorageUrl(url, 'upload', 'wrong'), false);
  assert.equal(validStorageUrl('https://project.supabase.co/storage/v1/object/sign/tutor-credentials-private/opaque/file?token=x', 'access'), true);
});
test('upload sends raw bytes without credentials and reports progress', async () => {
  const file = { type: 'application/pdf' }, headers = {};
  const xhr = { upload: {}, open(method, target) { this.method = method; this.target = target; }, setRequestHeader(k, v) { headers[k] = v; }, send(body) { this.body = body; this.upload.onprogress({ lengthComputable: true, loaded: 1, total: 2 }); this.status = 200; this.onload(); } };
  let progress = 0;
  await uploadCredential(file, { url, token: 'abc' }, value => { progress = value; }, () => xhr);
  assert.equal(xhr.withCredentials, false); assert.equal(xhr.method, 'PUT'); assert.equal(xhr.body, file); assert.equal(headers['x-upsert'], 'false'); assert.equal(headers['Content-Type'], file.type); assert.equal(progress, 50);
  await assert.rejects(uploadCredential(file, { url, token: 'wrong' }, () => {}, () => { throw new Error('must not send'); }));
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

test('preview accepts only the authenticated route for the selected document', () => {
  assert.equal(validCredentialContentUrl('/api/tutors/me/documents/doc/content', 'doc'), true);
  for (const value of ['https://evil.test/api/tutors/me/documents/doc/content', '/api/tutors/me/documents/other/content', '/api/tutors/me/documents/doc/content?token=x']) {
    assert.equal(validCredentialContentUrl(value, 'doc'), false);
  }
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
    globalThis.fetch = async () => new Response('png', { headers: { 'Content-Type': 'image/png' } });
    const valid = await credentialContent('doc');
    assert.equal(valid.ok, true);
    assert.equal(valid.data.type, 'image/png');
    assert.equal(valid.data.size, 3);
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
