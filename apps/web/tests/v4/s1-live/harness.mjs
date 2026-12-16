import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import tls from 'node:tls';
import { fileURLToPath, pathToFileURL } from 'node:url';

const local = '127.0.0.1';
const repository = new URL('../../../../../', import.meta.url);
const root = fileURLToPath(repository);
const api = new URL('apps/api/', repository);
const web = resolve(root, process.env.S1_WEB_DIST || 'apps/web/dist');
const apiBuild = resolve(root, process.env.S1_API_DIST || 'apps/api/dist');
const require = createRequire(new URL('package.json', api));

function listen(server, protocol) {
  return new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(0, local, () => accept(`${protocol}://${local}:${server.address().port}`));
  });
}

async function close(server) {
  if (!server.listening) return;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

function proxy(req, res, upstream, path) {
  if (!upstream) return res.writeHead(503).end();
  const url = new URL(upstream);
  assert.equal(url.hostname, local);
  assert.equal(url.protocol, 'http:');
  const forwarded = httpRequest({
    host: local, port: url.port, method: req.method, path,
    headers: req.headers,
  }, incoming => {
    res.writeHead(incoming.statusCode ?? 502, incoming.headers);
    incoming.pipe(res);
  });
  forwarded.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  res.on('close', () => forwarded.destroy());
  req.pipe(forwarded);
}

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };

export async function startLiveBackend(startProfile, binaryPath, providerFixture, identityFixture, {
  controlScheduling = false, storageFixtureOrigin, lessonWorkflowFixture = false,
} = {}) {
  if (storageFixtureOrigin && storageFixtureOrigin !== 'https://tnm-s2-storage-fixture.supabase.co') {
    throw new Error('Only the intercepted S2 Storage fixture can replace the loopback origin');
  }
  assert.ok(fs.existsSync(join(web, 'index.html')), 'Build the Website in API mode before running the live spec');
  const scratchRoot = join(root, 'tmp', 's1-live-backend');
  fs.mkdirSync(scratchRoot, { recursive: true });
  const scratch = fs.mkdtempSync(join(scratchRoot, 'candidate-'));
  const privateKey = join(scratch, 'loopback.key');
  const certificate = join(scratch, 'loopback.pem');
  const gitOpenSsl = 'C:/Program Files/Git/usr/bin/openssl.exe';
  const openssl = process.platform === 'win32' && fs.existsSync(gitOpenSsl) ? gitOpenSsl : 'openssl';
  execFileSync(openssl, [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${local}`,
    '-addext', `subjectAltName=IP:${local}`, '-keyout', privateKey, '-out', certificate,
  ], { stdio: 'ignore', windowsHide: true });
  const key = fs.readFileSync(privateKey);
  const cert = fs.readFileSync(certificate, 'utf8');
  fs.unlinkSync(privateKey);
  fs.unlinkSync(certificate);
  const trusted = tls.getCACertificates('default');
  tls.setDefaultCACertificates([...trusted, cert]);
  let app, profile, backend, authDispatcher, fixtureFetch;
  let authHttpUrl;
  const previousFetch = globalThis.fetch;
  const serveAuth = (req, res) => {
    if (!req.url.startsWith('/auth/v1/')) return res.writeHead(404).end();
    proxy(req, res, authHttpUrl, req.url.slice('/auth/v1'.length));
  };
  const gateway = createHttpsServer({ key, cert }, serveAuth);
  const localGateway = process.platform === 'win32' ? createHttpsServer({ key, cert }, serveAuth) : null;
  const website = createServer((req, res) => {
    if (req.url.startsWith('/api/')) return proxy(req, res, backend, req.url);
    const pathname = new URL(req.url, `http://${local}`).pathname;
    const asset = resolve(web, '.' + pathname);
    const file = asset.startsWith(web + sep) && fs.statSync(asset, { throwIfNoEntry: false })?.isFile()
      ? asset : join(web, 'index.html');
    res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  const stop = async () => {
    try {
      await close(website);
      await app?.close();
      await authDispatcher?.destroy();
      if (localGateway) await close(localGateway);
      await close(gateway);
      await profile?.stop();
    } finally {
      if (fixtureFetch && globalThis.fetch === fixtureFetch) globalThis.fetch = previousFetch;
      tls.setDefaultCACertificates(trusted);
      fs.rmdirSync(scratch);
    }
  };
  const oldDir = process.cwd();
  try {
    const origin = await listen(website, 'http');
    const authGatewayOrigin = await listen(gateway, 'https');
    if (localGateway) {
      // Keep the issuer URI and verify its loopback certificate over an isolated Windows IPC endpoint.
      // A host TCP inspection agent may substitute a different certificate on 127.0.0.1.
      const pipe = '\\\\.\\pipe\\tnm-live-auth-' + randomUUID();
      await new Promise((resolve, reject) => {
        localGateway.once('error', reject);
        localGateway.listen(pipe, resolve);
      });
      const { Client } = require('undici');
      authDispatcher = new Client(authGatewayOrigin, {
        socketPath: pipe, tls: { ca: cert, rejectUnauthorized: true }, connectTimeout: 5000,
      });
      fixtureFetch = (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== authGatewayOrigin) return previousFetch(input, options);
        return previousFetch(input, { ...options, dispatcher: authDispatcher });
      };
      globalThis.fetch = fixtureFetch;
    }
    profile = await startProfile({ binaryPath, frontendOrigin: origin, authGatewayOrigin });
    authHttpUrl = profile.authUrl;
    const response = await fetch(`${authGatewayOrigin}/auth/v1/health`, { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200, 'Pinned loopback Auth HTTPS readiness');

    // Read the app module from an empty owned directory so its relative .env lookup cannot reach the workspace's local keys.
    process.chdir(scratch);
    const load = route => import(pathToFileURL(join(apiBuild, `${route}.js`)));
    const [{ AppModule }, { OtpDeliveryService }, { applicationCorsOptions, trustedProxyConfig }] = await Promise.all([
      load('app.module'), load('auth/otp/otp-delivery.service'), load('auth/auth-security.config'),
    ]);
    const { ConfigService } = require('@nestjs/config');
    const { ValidationPipe } = require('@nestjs/common');
    const { Test } = require('@nestjs/testing');
    const cookieParser = require('cookie-parser');
    const helmet = require('helmet');
    const config = new ConfigService({ NODE_ENV: 'development', DATABASE_URL: profile.runtimeDatabaseUrl,
      SUPABASE_URL: storageFixtureOrigin || authGatewayOrigin, SUPABASE_PUBLISHABLE_KEY: profile.publishableKey,
      SUPABASE_SERVICE_ROLE_KEY: profile.serviceRoleKey,
      FRONTEND_URL: origin, APP_ORIGIN: origin, CSRF_HMAC_KEY: randomBytes(32).toString('base64url'),
      AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true',
      OTP_DELIVERY_MODE: 'disabled', PAYOS_DEPOSITS_ENABLED: 'false',
    });
    const builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(config)
      .overrideProvider(OtpDeliveryService).useValue({ assertPhoneOperation(phone) { assert.equal(phone, profile.phone); } });
    if (providerFixture) {
      const { IdentityProviderGateway } = await load('auth/identity-provider.gateway');
      builder.overrideProvider(IdentityProviderGateway).useValue(providerFixture);
    }
    if (identityFixture) {
      const { IdentitySessionGateway } = await load('auth/identity-session.gateway');
      builder.overrideProvider(IdentitySessionGateway).useValue(identityFixture);
    }
    const module = await builder.compile();
    if (lessonWorkflowFixture) {
      const { CompletionService } = await load('lessons/completion.service');
      const services = module.get(CompletionService, { each: true });
      assert.ok(services.length, 'Lesson fixture requires a completion service');
      for (const completion of services) {
        assert.equal(completion.payments.enabled, false, 'Lesson fixture requires disabled payment provider');
        const payments = Object.create(completion.payments);
        payments.assertEnabled = () => {};
        completion.payments = payments;
      }
      if (process.env.TNM_S3_EVALUATION_FIXTURE === '1') {
        const { TutorEvaluationService } = await load('lessons/tutor-evaluation.service');
        for (const evaluation of module.get(TutorEvaluationService, { each: true })) {
          assert.equal(evaluation.payments.enabled, false, 'Evaluation fixture requires disabled payment provider');
          const payments = Object.create(evaluation.payments);
          payments.assertEnabled = () => {};
          evaluation.payments = payments;
        }
      }
    }
    app = module.createNestApplication({ rawBody: true, logger: false });
    app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(config));
    app.setGlobalPrefix('api');
    app.use(helmet({ hsts: false }));
    app.use(cookieParser());
    app.enableCors(applicationCorsOptions(config));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, local);
    backend = await app.getUrl();
    if (controlScheduling) {
      const { SchedulingService } = await load('scheduling/scheduling.service');
      const { ClassesService } = await load('classes/classes.service');
      const worker = app.get(SchedulingService);
      const prisma = worker.prisma;
      const transaction = prisma.$transaction.bind(prisma);
      worker.prisma = new Proxy(prisma, {
        get(target, name) {
          if (name !== '$transaction') {
            const value = Reflect.get(target, name);
            return typeof value === 'function' ? value.bind(target) : value;
          }
          return async (callback, options) => {
            const started = performance.now();
            try { return await transaction(callback, options); }
            catch (error) {
              const cause = error.meta?.driverAdapterError?.cause;
              const safeCode = value => typeof value === 'string' && /^[A-Z0-9_]{3,48}$/.test(value)
                ? value : undefined;
              const constraint = typeof cause?.constraint === 'string' && /^[a-z0-9_]{3,80}$/.test(cause.constraint)
                ? cause.constraint : undefined;
              console.error('LIVE_SCHEDULING_TRANSACTION_FAILED', JSON.stringify({
                prismaCode: safeCode(error.code), sqlState: safeCode(cause?.originalCode ?? error.meta?.code),
                constraint, elapsedMs: Math.round(performance.now() - started),
              }));
              throw error;
            }
          };
        },
      });
      const classes = app.get(ClassesService);
      return { origin, profile, stop, scheduling: {
        pause: () => worker.onModuleDestroy(),
        resume: () => classes.onModuleInit(),
        step: async (afterBindingWrites) => {
          assert.equal(worker.stopped, true, 'Pause the isolated worker before stepping');
          worker.stopped = false;
          try {
            return await worker.drainOne({
              prepare: batch => classes.prepareBatch(batch),
              commit: async (tx, batch, solution, token) => {
                await classes.commitBatch(tx, batch, solution, token);
                await afterBindingWrites?.();
              },
            });
          } finally { worker.stopped = true; }
        },
      } };
    }
    return { origin, profile, stop };
  } catch (error) {
    process.chdir(oldDir);
    await stop();
    throw error;
  } finally {
    process.chdir(oldDir);
  }
}
