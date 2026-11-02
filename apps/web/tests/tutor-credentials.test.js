import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadCredential, validStorageUrl, uploadAndConfirm } from '../src/api/tutor-credentials.js';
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
