// Explicit, one-document Staging proof. No Cloud request is made on import.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';

const project = 'gxplhjprdiomwdrmjwge';
const origin = `https://${project}.supabase.co`;
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
if (process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_GO !== 'yes') throw new Error('Hard-delete runner is gated; explicit approval and GO required.');
const run = process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_RUN;
const documentId = process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_DOCUMENT_ID;
const expected = {
  fileName: process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_FILE_NAME,
  documentType: process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_DOCUMENT_TYPE,
  mimeType: process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_MIME_TYPE,
  sizeBytes: Number(process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_SIZE_BYTES),
  issuer: process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_ISSUER,
};
assert.match(run || '', /^credential-[0-9]+-[0-9a-f]{8}$/);
assert.match(documentId || '', /^[a-f0-9-]{36}$/i);
assert.ok(Object.values(expected).every(value => value !== undefined && value !== '' && !Number.isNaN(value)), 'All expected target metadata must be provided.');
assert.match(expected.fileName, /^synthetic\.(pdf|png|jpe?g)$/i);
assert.equal(expected.documentType, 'certificate');
assert.equal(expected.issuer, 'Synthetic staging fixture');
assert.equal(new URL(env.SUPABASE_URL).origin, origin);
const db = new URL(env.DATABASE_URL);
assert.equal(decodeURIComponent(db.username), `tnm_backend.${project}`);
assert.ok(db.hostname.endsWith('.pooler.supabase.com'));
assert.equal(db.pathname, '/postgres');
for (const key of db.searchParams.keys()) assert.ok(!['host', 'hostaddr', 'port', 'user', 'username', 'password', 'dbname', 'database', 'options', 'service'].includes(key.toLowerCase()));
assert.ok(env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY);

const dir = new URL(`../../../artifacts/staging-test/tutor-credentials/${run}/`, import.meta.url);
const saved = JSON.parse(fs.readFileSync(new URL('credentials.local.json', dir), 'utf8'));
assert.equal(saved.project, project);
assert.equal(saved.run, run);
const owner = saved.fixtures?.find(f => f.role === 'tutor');
const outsider = saved.fixtures?.find(f => f.role === 'outsider');
const learner = saved.fixtures?.find(f => f.role === 'learner');
assert.ok(owner?.email === `tnm-${run}-tutor@example.test` && typeof owner.password === 'string' && owner.password.length >= 24);
assert.ok(outsider?.email === `tnm-${run}-outsider@example.test` && typeof outsider.password === 'string' && outsider.password.length >= 24);
assert.ok(learner?.email === `tnm-${run}-learner@example.test` && typeof learner.password === 'string' && learner.password.length >= 24);
const evidenceFile = new URL(`../../../artifacts/staging-test/tutor-credentials/hard-delete-${run}-${documentId}.json`, import.meta.url);
const resume = process.env.TNM_TUTOR_CREDENTIAL_HARD_DELETE_RESUME === 'yes';
const previous = resume ? JSON.parse(fs.readFileSync(evidenceFile, 'utf8')) : null;
if (previous) { assert.equal(previous.project, project); assert.equal(previous.documentId, documentId); }
const checks = previous?.checks || [];
const record = (name, result, details = {}) => {
  checks.push({ name, result, ...details });
  fs.writeFileSync(evidenceFile, JSON.stringify({ project, run, documentId, checks }, null, 2));
  if (result === 'FAIL') throw new Error(`Assertion failed: ${name}`);
};
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
  const text = await response.text(); let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, response };
}
const json = (method, body, headers = {}) => ({ method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
let app;
try {
  const { AppModule } = await import('../dist/app.module.js');
  const config = new ConfigService({ ...env, TUTOR_CREDENTIAL_CLEANUP_ENABLED: 'false' });
  config.skipProcessEnv = true;
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(config).compile();
  // Keep this scoped run from executing the app's periodic cleanup against unrelated jobs.
  const { TutorDocumentsService } = await import('../dist/tutors/tutor-documents.service.js');
  module.get(TutorDocumentsService).onModuleInit = () => {};
  app = module.createNestApplication({ rawBody: true, logger: false });
  app.setGlobalPrefix('api');
  app.use(helmet({ hsts: false }));
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const { PrismaService } = await import('../dist/prisma/prisma.service.js');
  const role = await app.get(PrismaService).$queryRaw`SELECT current_user AS role`;
  assert.equal(role[0]?.role, 'tnm_backend');
  record('runtime database role is tnm_backend', 'PASS');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const authHeaders = { apikey: env.SUPABASE_PUBLISHABLE_KEY };
  const signIn = async fixture => {
    const result = await request(`${origin}/auth/v1/token?grant_type=password`, json('POST', { email: fixture.email, password: fixture.password }, authHeaders));
    assert.equal(result.status, 200, `Synthetic ${fixture.role} sign-in must succeed.`);
    assert.ok(result.data?.access_token);
    return result.data.access_token;
  };
  const [ownerToken, outsiderToken, learnerToken] = await Promise.all([signIn(owner), signIn(outsider), signIn(learner)]);
  record('existing synthetic role JWTs acquired', 'PASS');
  const api = (method, path, token, body) => request(`${base}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const root = '/tutors/me/documents';
  const prisma = app.get(PrismaService);
  const { databaseErrorCode } = await import('../dist/common/database-error.js');
  for (const [name, action] of [
    ['direct DELETE helper', () => prisma.$queryRaw`SELECT tnm_private.tutor_credential_delete_row(${documentId}::uuid)`],
    ['direct business-table read', () => prisma.$queryRaw`SELECT id FROM public.tutor_verification_documents LIMIT 1`],
  ]) {
    let code;
    try { await action(); } catch (error) { code = databaseErrorCode(error); }
    assert.equal(code, '42501', `${String(name)} must be denied to the runtime role.`);
    record(`${String(name)} denied to actual runtime role`, 'PASS', { code });
  }
  const me = await api('GET', '/auth/me', ownerToken);
  assert.equal(me.status, 200);
  const rollback = new Error('Expected synthetic quota-check rollback');
  const transientIds = [];
  try {
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${me.data.user.id},true)`;
      for (let i = 0; i < 21; i++) {
        const payload = JSON.stringify({ documentType: 'certificate', fileName: `quota-${i}.pdf`, mimeType: 'application/pdf', sizeBytes: 128 });
        const [row] = await tx.$queryRaw`SELECT tnm_private.tutor_credential_command('intent',NULL,${randomUUID()}::uuid,${payload}::jsonb) AS data`;
        transientIds.push(row.data.document.id);
      }
      throw rollback;
    }, { maxWait: 5000, timeout: 30000 });
  } catch (error) { if (error !== rollback) throw error; }
  assert.equal(transientIds.length, 21);
  record('21 pending intents accepted by real runtime RPC and rolled back without minting Storage grants', 'PASS');
  const listBefore = await api('GET', `${root}?page=1&limit=50`, ownerToken);
  assert.equal(listBefore.status, 200);
  assert.ok(!listBefore.data.data.some(doc => transientIds.includes(doc.id)));
  record('quota-check rollback leaves no visible synthetic intents', 'PASS');
  const target = listBefore.data?.data?.find(doc => doc.id === documentId);
  assert.ok(target, 'The explicit target must be visible to the fixture owner; no fallback selection is allowed.');
  for (const [key, value] of Object.entries(expected)) assert.equal(target[key], value, `Explicit target ${key} must match.`);
  assert.ok(resume ? ['deletion_requested', 'purging'].includes(target.status)
    : !['removed', 'deleted', 'deletion_requested', 'purging'].includes(target.status), 'Target must match the explicitly selected workflow phase.');
  assert.equal(target.canRemove, !resume);
  record('explicit target owner and metadata pinned', 'PASS', { status: target.status, fileName: target.fileName, mimeType: target.mimeType, sizeBytes: target.sizeBytes });

  const noAuth = await api('DELETE', `${root}/${documentId}`, undefined, { operationId: randomUUID() });
  assert.equal(noAuth.status, 401);
  record('unauthenticated delete denied', 'PASS');
  const learnerDelete = await api('DELETE', `${root}/${documentId}`, learnerToken, { operationId: randomUUID() });
  assert.equal(learnerDelete.status, 403);
  record('learner delete denied', 'PASS');
  const outsiderDelete = await api('DELETE', `${root}/${documentId}`, outsiderToken, { operationId: randomUUID() });
  assert.equal(outsiderDelete.status, 404);
  record('other tutor delete denied', 'PASS');
  for (const forged of [{ status: 'deleted' }, { ownerId: randomUUID() }]) {
    const response = await api('DELETE', `${root}/${documentId}`, ownerToken, { operationId: randomUUID(), ...forged });
    assert.equal(response.status, 400);
  }
  record('client-supplied deletion status and owner rejected', 'PASS');
  const invalidFormat = await api('POST', `${root}/upload-intents`, ownerToken, {
    operationId: randomUUID(), documentType: 'certificate', fileName: 'invalid.webp', mimeType: 'image/webp', sizeBytes: 128,
  });
  assert.equal(invalidFormat.status, 400);
  record('unsupported WebP upload rejected by live DTO validation', 'PASS');

  let signedPath;
  if (resume) {
    const internal = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${me.data.user.id},true)`;
      const [row] = await tx.$queryRaw`SELECT tnm_private.tutor_credential_command('inspect',${documentId}::uuid,NULL,'{}'::jsonb) AS data`;
      return row.data;
    });
    assert.match(internal.storageKey, /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/);
    signedPath = `/storage/v1/object/sign/tutor-credentials-private/${internal.storageKey}`;
  } else {
    const access = await api('GET', `${root}/${documentId}/access`, ownerToken);
    assert.equal(access.status, 200, 'Target must be accessible before deletion.');
    const signedObject = new URL(access.data.url);
    assert.equal(signedObject.origin, origin);
    signedPath = signedObject.pathname;
  }
  assert.ok(signedPath.startsWith('/storage/v1/object/sign/tutor-credentials-private/'));
  const operationId = resume ? previous.checks.find(item => item.operationId)?.operationId : randomUUID();
  assert.match(operationId || '', /^[a-f0-9-]{36}$/);
  const removed = await api('DELETE', `${root}/${documentId}`, ownerToken, { operationId });
  assert.equal(removed.status, 200);
  assert.ok(['deletion_requested', 'purging', 'deleted'].includes(removed.data?.status));
  assert.equal(removed.data.id, documentId);
  assert.equal(removed.data.canRemove, false);
  record('DELETE accepted with explicit current state', 'PASS', { status: removed.data.status, retryRequired: removed.data.retryRequired, retryAfter: removed.data.retryAfter, operationId });

  const accessAfter = await api('GET', `${root}/${documentId}/access`, ownerToken);
  assert.equal(accessAfter.status, 404, 'No new access URL may be issued after deletion is requested.');
  record('new access denied after delete request', 'PASS');
  let current = removed.data;
  const duplicate = await api('DELETE', `${root}/${documentId}`, ownerToken, { operationId });
  assert.equal(duplicate.status, 200);
  assert.ok(['deletion_requested', 'purging', 'deleted'].includes(duplicate.data.status));
  current = duplicate.data;
  record('duplicate DELETE returns current state', 'PASS');
  const concurrent = await Promise.all([0, 1].map(() => api('DELETE', `${root}/${documentId}`, ownerToken, { operationId })));
  for (const response of concurrent) {
    assert.equal(response.status, 200);
    assert.equal(response.data.id, documentId);
    assert.ok(['deletion_requested', 'purging', 'deleted'].includes(response.data.status));
  }
  current = concurrent.find(response => response.data.status === 'deleted')?.data || concurrent[0].data;
  record('two actual concurrent DELETE retries preserve one workflow', 'PASS');
  const maxWaitSeconds = 100;
  if (current.status !== 'deleted' && !(Number.isFinite(current.retryAfter) && current.retryAfter <= 90)) {
    record('completed hard delete and physical Storage proof', 'NOTRUN', { reason: 'The signed upload grant has more than 90 seconds remaining; runner will not shorten the grant or wait for its horizon.' });
  } else {
    const stopAt = Date.now() + maxWaitSeconds * 1000;
    while (current.status !== 'deleted' && Date.now() < stopAt) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      const next = await api('DELETE', `${root}/${documentId}`, ownerToken, { operationId });
      assert.equal(next.status, 200);
      current = next.data;
    }
    if (current.status !== 'deleted') {
      record('completed hard delete and physical Storage proof', 'NOTRUN', { reason: 'Targeted finalization did not complete within the bounded 100-second poll.' });
    } else {
      record('duplicate DELETE returns completed state', 'PASS');
      const listedAfter = await api('GET', `${root}?page=1&limit=50`, ownerToken);
      assert.equal(listedAfter.status, 200);
      assert.equal(listedAfter.data?.data?.some(doc => doc.id === documentId), false);
      record('completed document omitted from owner list', 'PASS');
      record('authoritative database row absence', 'NOTRUN', { reason: 'tnm_backend cannot directly query the private credential tables; Lead must verify with approved read-only evidence.' });
      // The finalizer already waits beyond the pre-delete read grant before completing.
      const objectUrl = new URL(signedPath.replace('/object/sign/', '/object/'), origin);
      objectUrl.search = '';
      const storage = await fetch(objectUrl, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }, redirect: 'error', signal: AbortSignal.timeout(30000) });
      let storageError = null;
      if (storage.status === 400) {
        const reader = storage.body?.getReader();
        const chunk = await reader?.read();
        await reader?.cancel();
        try { storageError = JSON.parse(Buffer.from(chunk?.value || []).subarray(0, 2048).toString('utf8')); } catch {}
      } else {
        await storage.body?.cancel();
      }
      const missing = storage.status === 404 || (storage.status === 400 && (storageError?.code === 'NoSuchKey'
        || (String(storageError?.statusCode) === '404' && storageError?.error === 'not_found')));
      assert.ok(missing, `Expected exact object path to be absent, got status ${storage.status}.`);
      record('exact Storage object absent after prior signed-read expiry', 'PASS', { status: storage.status, error: storageError?.error });
    }
  }
} catch (error) {
  record('hard-delete Staging runner', 'FAIL', { error: String(error?.message || error) });
  throw error;
} finally {
  await app?.close();
}
