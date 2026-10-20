import fs from 'node:fs';
import http from 'node:http';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from '../dist/app.module.js';
import { PrismaService } from '../dist/prisma/prisma.service.js';
import { httpLogging } from '../dist/common/http-logging.middleware.js';
import { applicationCorsOptions } from '../dist/auth/auth-security.config.js';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
const r = await createStagingRuntime({ testRun: 'p0-closeout-20261019T052200-provider' });
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
assert.equal(new URL(env.SUPABASE_URL).origin, `https://${r.project}.supabase.co`);
assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username), `tnm_backend.${r.project}`);
const config = new ConfigService({ ...env, PORT: '3003', PAYMENTS_SANDBOX_AUTOPROCESS: 'off' }); config.skipProcessEnv = true;
const prisma = new PrismaService(config);
let app, proxy, mode = 'before', reached = 0, forwarded = 0;
try {
  await prisma.onModuleInit(); await r.login(r.learner);
  const before = BigInt((await r.call(r.learner, 'wallet/me', 200)).data.data.find(x => x.currency === 'VND').balance_minor);
  const previous = r.objects.providerTimeout?.paymentId;
  const intent = previous ? (await r.call(r.learner, `payments/${previous}`, 200)).data
    : (await r.call(r.learner, 'payments/intents', 201, { operationId: randomUUID(), amountMinor: '1000', currency: 'VND' })).data;
  assert.equal(intent.status, 'pending', 'Only resume the existing unprocessed fixture; do not create duplicate intents');
  r.objects.providerTimeout = { paymentId: intent.id }; r.save('objects.json', r.objects);
  proxy = http.createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST'); assert.equal(req.url, '/api/payments/webhooks/provider');
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const bytes = Buffer.concat(chunks); assert.equal(JSON.parse(bytes.toString()).operationId, intent.id);
      reached++;
      if (mode === 'before') { setTimeout(() => res.destroy(), 6500).unref(); return; }
      const headers = { ...req.headers }; delete headers.host; delete headers.connection; delete headers['content-length'];
      const upstream = await fetch('http://127.0.0.1:3000/api/payments/webhooks/provider', { method: 'POST', headers, body: bytes });
      await upstream.arrayBuffer(); assert.equal(upstream.status, 200); forwarded++;
      res.socket.destroy();
    } catch { res.statusCode = 503; res.end('Fixture callback validation failed'); }
  });
  await new Promise(resolve => proxy.listen(3003, '127.0.0.1', resolve));
  const borrowed = new Proxy(prisma, { get(target, key) {
    if (key === 'onModuleInit' || key === 'onModuleDestroy') return async () => {};
    const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
  } });
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(config)
    .overrideProvider(PrismaService).useValue(borrowed).compile();
  app = module.createNestApplication({ rawBody: true, logger: false }); app.setGlobalPrefix('api');
  app.use(helmet({ hsts: false })); app.use(cookieParser()); app.use(httpLogging); app.enableCors(applicationCorsOptions(config));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); await app.listen(3001, '127.0.0.1');
  const process = async () => {
    const started = Date.now();
    const response = await fetch(`http://127.0.0.1:3001/api/payments/${intent.id}/process`, { method: 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json',
        Cookie: [...r.learner.jar].map(([k, v]) => `${k}=${v}`).join('; '), 'X-CSRF-Token': r.learner.csrf },
      body: JSON.stringify({ operationId: randomUUID() }), signal: AbortSignal.timeout(35000) });
    const data = await response.json(); assert.equal(response.status, 503); assert.equal(data.code, 'SANDBOX_PROVIDER_DELIVERY_PENDING');
    return { status: response.status, code: data.code, requestId: data.requestId, durationMs: Date.now() - started };
  };
  const first = await process(); assert.equal(reached, 1); assert.equal(forwarded, 0); assert.ok(first.durationMs >= 4900);
  assert.equal((await r.call(r.learner, `payments/${intent.id}`, 200)).data.status, 'pending');
  assert.equal((await r.db.query("SELECT count(*)::int AS n FROM public.ledger_transactions WHERE reference_id=$1 AND transaction_type='deposit'", [intent.id])).rows[0].n, 0);
  mode = 'after'; const second = await process(); assert.equal(reached, 2); assert.equal(forwarded, 1);
  assert.equal((await r.call(r.learner, `payments/${intent.id}`, 200)).data.status, 'succeeded');
  const committed = await r.securitySnapshot();
  await r.call(r.learner, `payments/${intent.id}/process`, 201, { operationId: randomUUID() });
  assert.deepEqual(await r.securitySnapshot(), committed);
  const postings = (await r.db.query("SELECT id FROM public.ledger_transactions WHERE reference_id=$1 AND transaction_type='deposit'", [intent.id])).rows;
  assert.equal(postings.length, 1);
  assert.equal(BigInt((await r.call(r.learner, 'wallet/me', 200)).data.data.find(x => x.currency === 'VND').balance_minor), before + 1000n);
  r.record('Actual provider timeout before callback, committed callback response loss, and safe process retry post one credit', 'PASS',
    { paymentId: intent.id, timeoutBeforeCommit: first, responseLossAfterCommit: second, ledgerTransactionId: postings[0].id });
  await r.call(r.learner, `payments/${intent.id}/refund-request`, 201, { operationId: randomUUID(), reason: `${r.testRun}: controlled sandbox timeout test finished; full deposit refund.` });
  assert.equal(BigInt((await r.call(r.learner, 'wallet/me', 200)).data.data.find(x => x.currency === 'VND').balance_minor), before);
  await r.integrity('Provider timeout and retry reconciled');
} catch (error) {
  r.record('Provider timeout closeout failed', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 220) : undefined }); process.exitCode = 1;
} finally {
  if (app) await app.close(); if (proxy) { proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)); }
  await prisma.onModuleDestroy(); await r.close();
}
