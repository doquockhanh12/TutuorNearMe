import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const apiRequire = createRequire(resolve(repo, 'apps/api/package.json'));
const webRequire = createRequire(resolve(repo, 'apps/web/package.json'));
const { PGlite } = apiRequire('@electric-sql/pglite');
const { PGLiteSocketServer } = apiRequire('@electric-sql/pglite-socket');
const { Test } = apiRequire('@nestjs/testing');
const { ConfigService } = apiRequire('@nestjs/config');
const { UnauthorizedException, ValidationPipe } = apiRequire('@nestjs/common');
const { chromium } = webRequire('playwright');

test('S0 real PostgreSQL protocol, Nest readiness and Vite proxy on the candidate', { timeout: 60_000 }, async (t) => {
  const apiBuild = resolve(repo, process.env.TNM_S0_API_BUILD ?? 'apps/api/dist');
  const webBuild = resolve(repo, process.env.TNM_S0_WEB_BUILD ?? 'apps/web/dist');
  const expectedIndex = readFileSync(resolve(webBuild, 'index.html'), 'utf8');
  const safeDirectory = mkdtempSync(resolve(repo, 'apps/api/dist/.s0-proxy-'));
  process.chdir(safeDirectory);
  const database = await PGlite.create();
  const wire = new PGLiteSocketServer({ db: database, host: '127.0.0.1', port: 0, maxConnections: 8 });
  const unavailable = createServer((socket) => socket.destroy());
  const realFetch = globalThis.fetch;
  let app;
  let preview;
  let browser;
  let healthyDb;
  let failedDb;
  try {
    globalThis.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.hostname, '127.0.0.1', 'The acceptance fixture permits loopback requests only');
      return realFetch(input, options);
    };
    const load = (file) => import(pathToFileURL(resolve(apiBuild, file)));
    const [
      { AppModule }, { PrismaService }, { AccountSessionService }, { httpLogging },
      { RuntimeMetricsService }, { applicationCorsOptions, trustedProxyConfig }, vite,
    ] = await Promise.all([
      load('app.module.js'), load('prisma/prisma.service.js'), load('auth/account-session.service.js'),
      load('common/http-logging.middleware.js'), load('common/runtime-metrics.service.js'), load('auth/auth-security.config.js'),
      import(pathToFileURL(webRequire.resolve('vite'))),
    ]);
    await wire.start();
    await new Promise((done, fail) => unavailable.once('error', fail).listen(0, '127.0.0.1', done));
    const databaseConfig = (address) => new ConfigService({
      NODE_ENV: 'test',
      DATABASE_URL: `postgresql://postgres@${address}/postgres`,
      DB_POOL_MAX: 4,
      DB_POOL_CONNECTION_TIMEOUT_MS: 1500,
      APP_ORIGIN: 'https://127.0.0.1:5173',
      FRONTEND_URL: 'http://127.0.0.1:5173',
      SUPABASE_URL: 'https://127.0.0.1:1',
      SUPABASE_PUBLISHABLE_KEY: 's0-test-publishable',
      CSRF_HMAC_KEY: randomBytes(32).toString('base64url'),
    });
    const config = databaseConfig(wire.getServerConn());
    healthyDb = new PrismaService(config);
    failedDb = new PrismaService(databaseConfig(`127.0.0.1:${unavailable.address().port}`));
    let databaseAvailable = true;
    const accountId = '5b92549f-3f39-44c9-8adc-7f6a906db51c';
    const context = 'cdaff30b-6ff3-4f56-8522-7ab8a431e9a0';
    const credential = 's0-proxy-local-fixture-token';
    const accounts = {
      authenticate: async (token, request) => {
        if (token !== credential || request?.accountId !== accountId || request?.context !== context) throw new UnauthorizedException();
        return {
          accountId, context, role: 'admin', accessScope: 'business', authUserId: accountId, sessionId: context,
          expiresAt: Math.floor(Date.now() / 1000) + 300,
        };
      },
    };
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(config)
      .overrideProvider(PrismaService).useValue({
        $queryRaw: (...args) => (databaseAvailable ? healthyDb : failedDb).$queryRaw(...args),
      })
      .overrideProvider(AccountSessionService).useValue(accounts)
      .compile();
    app = module.createNestApplication({ rawBody: true, logger: false });
    app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(config));
    app.setGlobalPrefix('api');
    app.use(apiRequire('cookie-parser')());
    app.use(httpLogging);
    const metrics = app.get(RuntimeMetricsService);
    app.use(metrics.observeRequest.bind(metrics));
    app.enableCors(applicationCorsOptions(config));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');

    preview = await vite.preview({
      configFile: false, envDir: false,
      root: resolve(repo, 'apps/web'),
      build: { outDir: webBuild },
      preview: { host: '127.0.0.1', port: 0, strictPort: true, proxy: { '/api': { target: await app.getUrl(), changeOrigin: false } } },
      logLevel: 'error',
    });
    const web = `http://127.0.0.1:${preview.httpServer.address().port}`;
    const auth = { Authorization: `Bearer ${credential}`, 'X-Account-Id': accountId, 'X-Account-Context': context };
    async function call(route, headers) {
      const response = await fetch(web + route, { headers, signal: AbortSignal.timeout(8000) });
      const json = response.headers.get('content-type')?.includes('application/json');
      const body = json ? await response.json() : await response.text();
      const requestId = response.headers.get('x-request-id');
      assert.match(requestId, /^[0-9a-f-]{36}$/i);
      const text = JSON.stringify(body);
      assert(!text.includes(credential));
      assert.doesNotMatch(text, /DATABASE_URL|postgres(?:ql)?:\/\/|stacktrace|tnm_private\./i);
      if (response.status >= 400) assert.equal(body.requestId, requestId);
      return { status: response.status, body };
    }
    const routes = ['/api', '/api/health', '/api/health/db'];
    const healthy = await Promise.all(routes.map((route) => call(route, auth)));
    assert.deepEqual(healthy.map(({ status }) => status), [200, 200, 200]);
    assert.equal(healthy[1].body.status, 'ok');
    assert.equal(healthy[2].body.database, 'connected');
    t.diagnostic('PASS T-API-012-OK T-API-080-OK T-API-081-OK — authenticated Nest + actual isolated PostgreSQL over the Vite proxy');

    browser = await chromium.launch({
      executablePath: process.env.TNM_S0_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      args: ['--disable-background-networking'],
    });
    const contextWeb = await browser.newContext();
    await contextWeb.route('**/*', (route) => (
      new URL(route.request().url()).origin === web ? route.continue() : route.abort()
    ));
    const page = await contextWeb.newPage();
    const login = await page.goto(web + '/login', { waitUntil: 'domcontentloaded' });
    assert.equal(login.status(), 200);
    assert.equal(await login.text(), expectedIndex);
    const migration = database.exec('CREATE TABLE s0_probe(id integer PRIMARY KEY); INSERT INTO s0_probe VALUES (1); SELECT pg_sleep(0.08);');
    const burst = Promise.all(Array.from({ length: 20 }, () => call(routes[2], auth)));
    const reload = async () => {
      for (let n = 0; n < 3; n++) assert.equal((await page.reload({ waitUntil: 'domcontentloaded' })).status(), 200);
    };
    const [responses] = await Promise.all([burst, migration, reload()]);
    assert(responses.every((entry) => entry.status === 200 && entry.body.database === 'connected'));
    const pool = healthyDb.takeDatabaseMetrics().pool;
    assert.equal(pool.waiting, 0);
    assert.equal(pool.total, pool.idle);
    assert(pool.total <= pool.maximum);
    t.diagnostic('PASS TF-OPS-03 — 20 concurrent DB health requests, migration fixture, SPA reloads and pool drained');
    t.diagnostic('TF-OPS-01 proxy, live DB and candidate login HTML verified; pair with OpenAPI parity test');

    databaseAvailable = false;
    const outage = await Promise.all(routes.map((route) => call(route, auth)));
    assert.deepEqual(outage.map(({ status }) => status), [200, 200, 503]);
    assert.equal(outage[2].body.code, 'SERVICE_UNAVAILABLE');
    assert.deepEqual(Object.keys(outage[2].body).sort(), ['code', 'error', 'message', 'requestId', 'statusCode']);
    const guest = await Promise.all(routes.map((route) => call(route)));
    assert.deepEqual(guest.map(({ status }) => status), [401, 401, 401]);
    t.diagnostic('PASS T-API-012-DB-FAIL T-API-080-DB-FAIL T-API-081-DB-FAIL — liveness 200, readiness 503, valid request IDs and sanitized JSON');
    t.diagnostic('TF-OPS-02 and TF-OPS-04 API portions verified; pair with browser error-state assertions');
  } finally {
    if (browser) await browser.close();
    if (preview) await new Promise((done) => preview.httpServer.close(done));
    if (app) await app.close();
    if (healthyDb) await healthyDb.$disconnect();
    if (failedDb) await failedDb.$disconnect();
    if (unavailable.listening) await new Promise((done) => unavailable.close(done));
    await wire.stop();
    await database.close();
    globalThis.fetch = realFetch;
    process.chdir(repo);
    rmdirSync(safeDirectory);
  }
});
