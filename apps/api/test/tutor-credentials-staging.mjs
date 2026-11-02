// Explicitly gated staging-only synthetic test. No remote actions occur on import.
import fs from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

const project = 'gxplhjprdiomwdrmjwge';
const origin = `https://${project}.supabase.co`;
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
if (process.env.TNM_TUTOR_CREDENTIAL_STAGING_GO !== 'yes') throw new Error('Staging runner is gated; migration and explicit GO required.');
const db = new URL(env.DATABASE_URL);
assert.equal(new URL(env.SUPABASE_URL).origin, origin);
assert.equal(decodeURIComponent(db.username), `tnm_backend.${project}`);
assert.ok(db.hostname.endsWith('.pooler.supabase.com'));
assert.equal(db.pathname, '/postgres');
for (const key of db.searchParams.keys()) assert.ok(!['host','hostaddr','port','user','username','password','dbname','database','options','service'].includes(key.toLowerCase()));
assert.ok(env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY);
const resume = process.env.TNM_TUTOR_CREDENTIAL_STAGING_RESUME;
const finalChecks = process.env.TNM_TUTOR_CREDENTIAL_STAGING_FINAL_CHECKS === 'yes';
if (finalChecks && !resume) throw new Error('Final checks require existing fixtures.');
if (resume && !/^credential-[0-9]+-[0-9a-f]{8}$/.test(resume)) throw new Error('Invalid fixture run.');
const run = resume || `credential-${Date.now()}-${randomUUID().slice(0, 8)}`;
const dir = new URL(`../../../artifacts/staging-test/tutor-credentials/${run}/`, import.meta.url);
fs.mkdirSync(dir, { recursive: true });
const credentialFile = new URL('credentials.local.json', dir);
let fixtures;
if (resume) {
  const saved = JSON.parse(fs.readFileSync(credentialFile, 'utf8'));
  assert.equal(saved.project, project); assert.equal(saved.run, run);
  fixtures = saved.fixtures;
  assert.deepEqual(fixtures.map(f => f.role), ['tutor', 'outsider', 'learner']);
  for (const f of fixtures) { assert.equal(f.email, `tnm-${run}-${f.role}@example.test`); assert.ok(typeof f.password === 'string' && f.password.length >= 24); }
} else {
  fixtures = ['tutor', 'outsider', 'learner'].map(role => ({ role, email: `tnm-${run}-${role}@example.test`, password: `${randomBytes(24).toString('base64url')}aA1!` }));
  fs.writeFileSync(credentialFile, JSON.stringify({ project, run, fixtures }, null, 2), { mode: 0o600, flag: 'wx' });
}
const evidenceFile = new URL('evidence.json', dir);
const checks = resume && fs.existsSync(evidenceFile) ? JSON.parse(fs.readFileSync(evidenceFile)).checks : [];
const record = (name, response, expected) => {
  const pass = expected.includes(response.status);
  checks.push({ name, result: pass ? 'PASS' : 'FAIL', status: response.status, ...(typeof response.data?.code === 'string' ? { code: response.data.code } : {}), ...(/^[a-zA-Z0-9-]{1,100}$/.test(response.requestId || '') ? { requestId: response.requestId } : {}) });
  fs.writeFileSync(evidenceFile, JSON.stringify({ project, run, checks }, null, 2));
  if (!pass) throw new Error(`Unexpected status: ${name}`);
  return response.data;
};
const verify = (name, condition) => {
  checks.push({ name, result: condition ? 'PASS' : 'FAIL' });
  fs.writeFileSync(evidenceFile, JSON.stringify({ project, run, checks }, null, 2));
  if (!condition) throw new Error('Assertion failed');
};
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
  const text = await response.text(); let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, requestId: response.headers.get('x-request-id') || data?.requestId };
}
const json = (method, body, headers = {}) => ({ method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
let app;
try {
  const { AppModule } = await import('../dist/app.module.js');
  const config = new ConfigService({ ...env, TUTOR_CREDENTIAL_CLEANUP_ENABLED: 'false' });
  config.skipProcessEnv = true;
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(config).compile();
  // This runner exercises only its own explicit mutations, not unrelated queued deletions.
  const { TutorDocumentsService } = await import('../dist/tutors/tutor-documents.service.js');
  module.get(TutorDocumentsService).onModuleInit = () => {};
  app = module.createNestApplication({ rawBody: true, logger: false });
  app.setGlobalPrefix('api'); app.use(helmet({ hsts: false })); app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const { PrismaService } = await import('../dist/prisma/prisma.service.js');
  const role = await app.get(PrismaService).$queryRaw`SELECT current_user AS role`;
  verify('runtime database role is tnm_backend', role[0]?.role === 'tnm_backend');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const authHeaders = key => ({ apikey: key, Authorization: `Bearer ${key}` });
  const signIn = async fixture => {
    const result = await request(`${origin}/auth/v1/token?grant_type=password`, json('POST', { email: fixture.email, password: fixture.password }, { apikey: env.SUPABASE_PUBLISHABLE_KEY }));
    const data = record(`${fixture.role}: auth password grant`, result, [200]);
    assert.ok(data?.access_token); return data.access_token;
  };
  const api = (token, method, path, body) => request(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  for (const f of fixtures) {
    if (!resume) {
      const created = await request(`${origin}/auth/v1/admin/users`, json('POST', { email: f.email, password: f.password, email_confirm: true }, authHeaders(env.SUPABASE_SERVICE_ROLE_KEY)));
      record(`${f.role}: create synthetic auth fixture`, created, [200, 201]);
    }
    f.token = await signIn(f);
    const role = f.role === 'learner' ? 'learner' : 'tutor';
    if (!resume) record(`${f.role}: provision real ${role}`, await api(f.token, 'POST', `/auth/register/${role}`, { displayName: `Synthetic ${run} ${f.role}` }), [200]);
  }
  const [owner, outsider, learner] = fixtures;
  const root = '/tutors/me/documents';
  if (finalChecks) {
    const list = record('final: list existing fixture documents', await api(owner.token, 'GET', `${root}?page=1&limit=20`), [200]);
    verify('final: public list excludes sensitive fields', list.data.every(doc => !Object.keys(doc).some(key => /storage_?key|sha256|hash|reviewer|ciphertext/i.test(key))));
    verify('final: replaced original PDF tombstoned', list.data.some(doc => doc.fileName === 'synthetic.pdf' && doc.status === 'removed'));
    const target = list.data.find(doc => doc.fileName === 'synthetic.jpg' && doc.status === 'pending_review' && doc.canRemove);
    verify('final: removable synthetic JPEG fixture exists', Boolean(target));
    const access = record('final: owner access before removal', await api(owner.token, 'GET', `${root}/${target.id}/access`), [200]);
    const unsigned = new URL(access.url);
    assert.equal(unsigned.origin, origin);
    assert.ok(unsigned.pathname.startsWith('/storage/v1/object/sign/tutor-credentials-private/'));
    unsigned.pathname = unsigned.pathname.replace('/storage/v1/object/sign/', '/storage/v1/object/');
    unsigned.search = '';
    const publicRead = await fetch(unsigned, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    await publicRead.body?.cancel();
    record('final: unsigned Storage read denied', { status: publicRead.status }, [400, 401, 403, 404]);
    record('final: outsider remove denied', await api(outsider.token, 'DELETE', `${root}/${target.id}`, { operationId: randomUUID() }), [404]);
    record('final: outsider confirm denied', await api(outsider.token, 'POST', `${root}/${target.id}/confirm`, { operationId: randomUUID() }), [404]);
    const removeOp = randomUUID();
    const removed = record('final: owner remove', await api(owner.token, 'DELETE', `${root}/${target.id}`, { operationId: removeOp }), [200]);
    verify('final: delete reports the current operation state', ['deletion_requested', 'purging', 'deleted'].includes(removed.status) && removed.canRemove === false);
    const repeated = record('final: duplicate owner remove', await api(owner.token, 'DELETE', `${root}/${target.id}`, { operationId: removeOp }), [200]);
    verify('final: duplicate remove returns current state', repeated.id === target.id && repeated.status === removed.status);
    record('final: access after remove denied', await api(owner.token, 'GET', `${root}/${target.id}/access`), [404]);
    const oversized = { operationId: randomUUID(), documentType: 'other', fileName: 'synthetic-oversize.png', mimeType: 'image/png', sizeBytes: 10485760 };
    const grant = record('final: oversize test intent', await api(owner.token, 'POST', `${root}/upload-intents`, oversized), [201]);
    const upload = new URL(grant.upload.url);
    assert.equal(upload.origin, origin); assert.ok(upload.pathname.startsWith('/storage/v1/object/upload/sign/tutor-credentials-private/'));
    assert.equal(upload.searchParams.get('token'), grant.upload.token);
    const oversizedResponse = await fetch(upload, { method: 'PUT', headers: { 'Content-Type': 'image/png', 'x-upsert': 'false' }, body: Buffer.alloc(10485761), redirect: 'error', signal: AbortSignal.timeout(60000) });
    await oversizedResponse.body?.cancel();
    record('final: Storage rejects bytes over 10 MiB', { status: oversizedResponse.status }, [400, 413]);
    const missing = await api(owner.token, 'POST', `${root}/${grant.id}/confirm`, { operationId: randomUUID() });
    record('final: oversize upload did not confirm', missing, [409]);
    verify('final: rejected oversize has no object', missing.data?.code === 'CREDENTIAL_OBJECT_MISSING');
  } else {
  record('wrong role denied', await api(learner.token, 'GET', root), [403]);
  const pdf = await PDFDocument.create(); pdf.addPage().drawText('Synthetic staging credential');
  const files = [
    { name: 'synthetic.pdf', mime: 'application/pdf', bytes: Buffer.from(await pdf.save()) },
    { name: 'synthetic.png', mime: 'image/png', bytes: await sharp({ create: { width: 8, height: 8, channels: 3, background: '#40a0d0' } }).png().toBuffer() },
    { name: 'synthetic.jpg', mime: 'image/jpeg', bytes: await sharp({ create: { width: 8, height: 8, channels: 3, background: '#40a0d0' } }).jpeg().toBuffer() },
  ];
  const metadata = file => ({ operationId: randomUUID(), documentType: 'certificate', fileName: file.name, mimeType: file.mime, sizeBytes: file.bytes.length, issuer: 'Synthetic staging fixture' });
  const intent = async (file, input = metadata(file)) => record(`intent ${file.name}`, await api(owner.token, 'POST', `${root}/upload-intents`, input), [201]);
  const put = async (file, grant) => {
    const url = new URL(grant.upload.url);
    assert.equal(url.origin, origin); assert.ok(url.pathname.startsWith('/storage/v1/object/upload/sign/tutor-credentials-private/'));
    assert.equal(url.searchParams.get('token'), grant.upload.token);
    const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': file.mime, 'x-upsert': 'false' }, body: file.bytes, redirect: 'error', signal: AbortSignal.timeout(30000) });
    await response.body?.cancel(); record(`signed PUT ${file.name}`, { status: response.status }, [200, 201]);
  };
  let firstId;
  for (const file of files) {
    const input = metadata(file), grant = await intent(file, input);
    if (!firstId) {
      firstId = grant.id;
      const repeat = record('duplicate intent operation', await api(owner.token, 'POST', `${root}/upload-intents`, input), [201]);
      verify('duplicate intent returns same document', repeat.id === grant.id);
      const missing = await api(owner.token, 'POST', `${root}/${grant.id}/confirm`, { operationId: randomUUID() });
      record('interrupted upload missing', missing, [409]); verify('missing object code', missing.data?.code === 'CREDENTIAL_OBJECT_MISSING');
      record('outsider cannot access', await api(outsider.token, 'GET', `${root}/${grant.id}/access`), [403, 404]);
      record('forged body denied', await api(owner.token, 'POST', `${root}/upload-intents`, { ...metadata(file), userId: randomUUID() }), [400]);
      record('oversize denied', await api(owner.token, 'POST', `${root}/upload-intents`, { ...metadata(file), sizeBytes: 10485761 }), [400]);
    }
    await put(file, grant);
    const op = randomUUID();
    const confirmations = file === files[0] ? await Promise.all([api(owner.token, 'POST', `${root}/${grant.id}/confirm`, { operationId: op }), api(owner.token, 'POST', `${root}/${grant.id}/confirm`, { operationId: op })]) : [await api(owner.token, 'POST', `${root}/${grant.id}/confirm`, { operationId: op })];
    for (const [index, result] of confirmations.entries()) { const doc = record(`confirm ${file.name} ${index + 1}`, result, [200]); verify(`confirmed ${file.name} has pending review status`, doc.id === grant.id && doc.status === 'pending_review'); }
    const access = record(`access ${file.name}`, await api(owner.token, 'GET', `${root}/${grant.id}/access`), [200]);
    const url = new URL(access.url); assert.equal(url.origin, origin); assert.ok(url.pathname.startsWith('/storage/v1/object/sign/tutor-credentials-private/')); verify(`access ${file.name} expires in 60 seconds`, access.expiresIn === 60);
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    record(`read signed ${file.name}`, { status: response.status }, [200]); verify(`signed read ${file.name} matches uploaded bytes`, Buffer.from(await response.arrayBuffer()).equals(file.bytes));
  }
  const replacementInput = { ...metadata(files[1]), replacesDocumentId: firstId };
  const replacement = await intent(files[1], replacementInput);
  const before = record('list before replacement confirm', await api(owner.token, 'GET', `${root}?page=1&limit=20`), [200]);
  verify('original remains before replacement confirm', before.data.some(row => row.id === firstId && row.status === 'pending_review'));
  await put(files[1], replacement);
  const replaced = record('confirm replacement', await api(owner.token, 'POST', `${root}/${replacement.id}/confirm`, { operationId: randomUUID() }), [200]);
  verify('replacement enters review', replaced.id === replacement.id && replaced.status === 'pending_review');
  const invalid = { name: 'invalid.pdf', mime: 'application/pdf', bytes: Buffer.from('not a valid PDF') };
  const invalidIntent = await intent(invalid); await put(invalid, invalidIntent);
  record('invalid content rejected', await api(owner.token, 'POST', `${root}/${invalidIntent.id}/confirm`, { operationId: randomUUID() }), [400, 422]);
  const list = record('list after confirm', await api(owner.token, 'GET', `${root}?page=1&limit=20`), [200]); verify('confirmed document appears in list', list.data.some(row => row.id === replacement.id));
  const freshToken = await signIn(owner);
  const again = record('list after second login', await api(freshToken, 'GET', `${root}?page=1&limit=20`), [200]); verify('document persists after second login', again.data.some(row => row.id === replacement.id));
  }
  console.log(`Staging runner finished; sanitized evidence: ${dir.pathname}evidence.json`);
} catch {
  checks.push({ name: 'runner', result: 'FAIL', code: 'RUN_ABORTED' });
  fs.writeFileSync(evidenceFile, JSON.stringify({ project, run, checks }, null, 2));
  console.error('Staging runner stopped; see sanitized evidence. No secrets printed.');
  process.exitCode = 1;
} finally { if (app) await app.close(); }
