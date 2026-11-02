// Narrow recovery for the two explicitly authorized Staging jobs; never a global cleanup.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';

if (process.env.TNM_CREDENTIAL_TWO_JOB_RETRY_GO !== 'yes') throw Error('Explicit Staging retry approval required');
const project = 'gxplhjprdiomwdrmjwge';
const origin = `https://${project}.supabase.co`;
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
assert.equal(new URL(env.SUPABASE_URL).origin, origin);
const dbUrl = new URL(env.DATABASE_URL);
assert.equal(decodeURIComponent(dbUrl.username), `tnm_backend.${project}`);
assert.ok(dbUrl.hostname.endsWith('.pooler.supabase.com'));
assert.equal(dbUrl.pathname, '/postgres');
for (const key of dbUrl.searchParams.keys()) assert.ok(!['host','hostaddr','port','user','username','password','dbname','database','options','service'].includes(key.toLowerCase()));
const targets = [
  { id: '18da2686-c86e-4400-b22c-1108187ebe3b', operationId: 'c15b868b-48eb-4aff-8559-626ef410d930' },
  { id: 'de5ab0f8-b60f-4065-88a9-b3b0feb439eb', operationId: '3d156493-1fa1-423c-8269-695d00330bff' },
];
const manifest = JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/tutor-credentials/credential-1793382295637-7c7d7bb9/credentials.local.json', import.meta.url)));
assert.equal(manifest.project, project);
const owner = manifest.fixtures.find(f => f.role === 'tutor');
assert.equal(owner.email, 'tnm-credential-1793382295637-7c7d7bb9-tutor@example.test');
const evidence = { project, run: new Date().toISOString(), checks: [], storage: [] };
const output = new URL(`../../../artifacts/staging-test/tutor-credentials/retry-two-${Date.now()}.local.json`, import.meta.url);
const save = () => fs.writeFileSync(output, JSON.stringify(evidence, null, 2));
const record = (name, actual, expected, detail = {}) => {
  const pass = actual === expected;
  evidence.checks.push({ name, result: pass ? 'PASS' : 'FAIL', actual, expected, ...detail }); save();
  assert.ok(pass, `Unexpected outcome: ${name}`);
};
const nativeFetch = globalThis.fetch;
let activeId;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const response = await nativeFetch(input, init);
  if (url.origin === origin && url.pathname.startsWith('/storage/v1/')) {
    const method = init?.method || 'GET';
    const phase = url.pathname.includes('/bucket/') ? 'bucket' : method === 'DELETE' ? 'delete_object' : 'read_object';
    evidence.storage.push({ id: activeId, phase, method, status: response.status }); save();
  }
  return response;
};
let app;
try {
  const { AppModule } = await import('../dist/app.module.js');
  const cfg = new ConfigService({ ...env, TUTOR_CREDENTIAL_CLEANUP_ENABLED: 'false' }); cfg.skipProcessEnv = true;
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(cfg).compile();
  // Keep real Auth/Prisma/guards and targeted business methods; suppress unrelated background jobs.
  for (const [path, name] of [
    ['../dist/tutors/tutor-documents.service.js', 'TutorDocumentsService'],
    ['../dist/payments/payments.service.js', 'PaymentsService'],
    ['../dist/classes/classes.service.js', 'ClassesService'],
    ['../dist/identity/ekyc-evidence.service.js', 'EkycEvidenceService'],
  ]) {
    const provider = (await import(path))[name]; assert.ok(provider);
    module.get(provider).onModuleInit = () => {};
  }
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api'); app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const auth = await fetch(`${origin}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: owner.email, password: owner.password }), redirect: 'error', signal: AbortSignal.timeout(20000) });
  record('fixture authentication', auth.status, 200);
  const token = (await auth.json()).access_token; assert.ok(token);
  const api = async (method, path, body) => {
    const response = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(40000) });
    return { status: response.status, data: await response.json() };
  };
  const { PrismaService } = await import('../dist/prisma/prisma.service.js');
  const db = app.get(PrismaService);
  record('actual runtime role', (await db.$queryRaw`SELECT current_user AS role`)[0].role, 'tnm_backend');
  const me = await api('GET', '/auth/me'); record('authenticated principal', me.status, 200);
  const before = await api('GET', '/tutors/me/documents?page=1&limit=50'); record('owned list before retry', before.status, 200);
  assert.equal(before.data.meta.hasMore, false, 'Cannot compare unrelated documents from a partial snapshot');
  const other = before.data.data.filter(d => !targets.some(t => t.id === d.id));
  for (const target of targets) {
    activeId = target.id;
    const initial = before.data.data.find(d => d.id === target.id);
    if (!initial) {
      const replay = await api('DELETE', `/tutors/me/documents/${target.id}`, { operationId: target.operationId });
      record('terminal retry HTTP', replay.status, 200, { id: target.id });
      record('terminal retry remains completed', replay.data.status, 'deleted', { id: target.id });
      continue;
    }
    assert.ok(['deletion_requested','purging'].includes(initial.status));
    const reference = await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${me.data.user.id},true)`;
      return (await tx.$queryRaw`SELECT tnm_private.tutor_credential_command('inspect',${target.id}::uuid,NULL,'{}'::jsonb) AS data`)[0].data;
    });
    assert.match(reference.storageKey, /^[a-f0-9-]{36}\/[a-f0-9-]{36}$/);
    const response = await api('DELETE', `/tutors/me/documents/${target.id}`, { operationId: target.operationId });
    record('targeted DELETE HTTP', response.status, 200, { id: target.id });
    evidence.checks.push({ name: 'targeted DELETE state', id: target.id, state: response.data.status, retryRequired: response.data.retryRequired }); save();
    if (response.data.status !== 'deleted') { evidence.checks.push({ name: 'completion remains pending', result: 'FAIL', id: target.id }); save(); continue; }
    const duplicate = await api('DELETE', `/tutors/me/documents/${target.id}`, { operationId: target.operationId });
    record('duplicate DELETE HTTP', duplicate.status, 200, { id: target.id });
    record('duplicate DELETE completion', duplicate.data.status, 'deleted', { id: target.id });
    const file = await fetch(`${origin}/storage/v1/object/tutor-credentials-private/${reference.storageKey}`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
    let missing = file.status === 404;
    if (file.status === 400) {
      const body = await file.json(); missing = body.code === 'NoSuchKey' || (String(body.statusCode) === '404' && body.error === 'not_found');
    } else { await file.body?.cancel(); }
    record('exact Storage object absent', missing, true, { id: target.id, status: file.status });
  }
  const after = await api('GET', '/tutors/me/documents?page=1&limit=50'); record('owned list after retry', after.status, 200);
  const otherAfter = after.data.data.filter(d => !targets.some(t => t.id === d.id));
  // retryAfter is computed from the current clock, not a persisted document mutation.
  const stable = rows => rows.map(doc => Object.fromEntries(Object.entries(doc).filter(([key]) => key !== 'retryAfter')));
  record('all non-target document fields unchanged except computed countdown', JSON.stringify(stable(otherAfter)) === JSON.stringify(stable(other)), true);
  record('both targets omitted from list', after.data.data.some(d => targets.some(t => t.id === d.id)), false);
  console.log(JSON.stringify({ evidence: output.pathname, checks: evidence.checks.length, failed: evidence.checks.filter(c => c.result === 'FAIL').length }));
} catch (error) {
  evidence.error = { name: error?.name || 'Error', message: 'Scoped retry stopped; inspect sanitized checks and Storage stages.' }; save();
  console.log(JSON.stringify({ stopped: true, evidence: output.pathname })); process.exitCode = 1;
} finally { await app?.close(); globalThis.fetch = nativeFetch; }
