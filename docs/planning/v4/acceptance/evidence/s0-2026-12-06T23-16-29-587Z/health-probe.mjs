import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const evidenceDirectory = dirname(fileURLToPath(import.meta.url));
const project = resolve(evidenceDirectory, '../../../../../..');
const api = resolve(project, 'apps/api');
const built = resolve(project, process.argv[2] ?? 'apps/api/dist');
const require = createRequire(resolve(api, 'package.json'));
const { ConfigService } = require('@nestjs/config');
const { UnauthorizedException, ValidationPipe } = require('@nestjs/common');
const { Test } = require('@nestjs/testing');
const cookieParser = require('cookie-parser');

// AppModule reads a relative .env. Use an empty owned directory and isolated config.
const runtimeDirectory = mkdtempSync(resolve(evidenceDirectory, '.runtime-'));
const originalDirectory = process.cwd();
process.chdir(runtimeDirectory);
const loadBuild = file => import(pathToFileURL(resolve(built, file)));
const blackhole = createServer(socket => socket.destroy());
let app;
let outageDb;
try {
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.hostname, '127.0.0.1', 'Only loopback is permitted by this probe');
    return realFetch(input, options);
  };
  const [{ AppModule }, { PrismaService }, { AccountSessionService }, { httpLogging }, { RuntimeMetricsService }, { applicationCorsOptions, trustedProxyConfig }] = await Promise.all([
    loadBuild('app.module.js'), loadBuild('prisma/prisma.service.js'), loadBuild('auth/account-session.service.js'),
    loadBuild('common/http-logging.middleware.js'), loadBuild('common/runtime-metrics.service.js'), loadBuild('auth/auth-security.config.js'),
  ]);
  await new Promise((done, fail) => blackhole.once('error', fail).listen(0, '127.0.0.1', done));
  const connectionString = `postgresql://fixture:fixture@127.0.0.1:${blackhole.address().port}/s0_fixture`;
  const config = new ConfigService({ NODE_ENV: 'test', DATABASE_URL: connectionString, DB_POOL_CONNECTION_TIMEOUT_MS: 500,
    APP_ORIGIN: 'https://127.0.0.1:5173', FRONTEND_URL: 'http://127.0.0.1:5173', SUPABASE_URL: 'https://127.0.0.1:1',
    SUPABASE_PUBLISHABLE_KEY: 'fixture-public-key', CSRF_HMAC_KEY: randomBytes(32).toString('base64url') });
  outageDb = new PrismaService(config);
  let unavailable = false;
  let attemptedHealthQueries = 0;
  const db = { $queryRaw: (...args) => {
    assert.equal(args[0].join(''), 'SELECT 1', 'Unexpected query outside health route');
    attemptedHealthQueries++;
    return unavailable ? outageDb.$queryRaw(...args) : Promise.resolve([{ '?column?': 1 }]);
  } };
  const token = 's0-health-synthetic-local-token';
  const accountId = '5b92549f-3f39-44c9-8adc-7f6a906db51c';
  const context = 'cdaff30b-6ff3-4f56-8522-7ab8a431e9a0';
  const accounts = { authenticate: async (credential, request) => {
    if (credential !== token || request?.accountId !== accountId || request?.context !== context) throw new UnauthorizedException();
    return { accountId, context, role: 'admin', accessScope: 'business', authUserId: accountId, sessionId: context,
      expiresAt: Math.floor(Date.now() / 1000) + 60 };
  } };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService).useValue(config)
    .overrideProvider(PrismaService).useValue(db)
    .overrideProvider(AccountSessionService).useValue(accounts).compile();
  app = module.createNestApplication({ rawBody: true, logger: false });
  app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(config));
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use(httpLogging);
  const metrics = app.get(RuntimeMetricsService);
  app.use(metrics.observeRequest.bind(metrics));
  app.enableCors(applicationCorsOptions(config));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');

  const base = await app.getUrl();
  const headers = { Authorization: `Bearer ${token}`, 'X-Account-Id': accountId, 'X-Account-Context': context };
  const routes = ['/api', '/api/health', '/api/health/db'];
  const observations = { unauthenticated: [], healthyFixture: [], databaseConnectionFailure: [], fixtureParallelRequests: 0 };
  async function probe(route, requestHeaders) {
    const response = await fetch(`${base}${route}`, { headers: requestHeaders, signal: AbortSignal.timeout(5000) });
    const contentType = response.headers.get('content-type') || '';
    const body = contentType.includes('application/json') ? await response.json() : await response.text();
    const requestId = response.headers.get('x-request-id');
    const actual = { route, status: response.status, contentType, requestId, body };
    assert.match(requestId, /^[0-9a-f-]{36}$/i);
    assert.doesNotMatch(JSON.stringify(actual), /postgres(?:ql)?:\/\/|DATABASE_URL|fixture:fixture|s0-health-synthetic-local-token|\n\s+at\s/);
    if (response.status >= 400) assert.equal(body.requestId, requestId);
    return actual;
  }
  observations.unauthenticated = await Promise.all(routes.map(route => probe(route)));
  assert.deepEqual(observations.unauthenticated.map(result => result.status), [401, 401, 401]);
  assert.equal(attemptedHealthQueries, 0);

  observations.healthyFixture = await Promise.all(routes.map(route => probe(route, headers)));
  assert.deepEqual(observations.healthyFixture.map(result => result.status), [200, 200, 200]);
  assert.equal(observations.healthyFixture[0].body, 'Hello World!');
  assert.equal(observations.healthyFixture[1].body.status, 'ok');
  assert.equal(observations.healthyFixture[1].body.service, 'tutornearme-api');
  assert.equal(observations.healthyFixture[2].body.database, 'connected');
  assert.equal(observations.healthyFixture[2].body.status, 'ok');
  for (const result of observations.healthyFixture.slice(1)) assert(Number.isFinite(Date.parse(result.body.timestamp)));
  assert.equal(attemptedHealthQueries, 1);

  const burst = await Promise.all(Array.from({ length: 20 }, () => probe(routes[2], headers)));
  observations.fixtureParallelRequests = burst.filter(result => result.status === 200 && result.body.database === 'connected').length;
  assert.equal(observations.fixtureParallelRequests, 20);

  unavailable = true;
  observations.databaseConnectionFailure = await Promise.all(routes.map(route => probe(route, headers)));
  assert.deepEqual(observations.databaseConnectionFailure.slice(0, 2).map(result => result.status), [200, 200]);
  const readiness = observations.databaseConnectionFailure[2];
  assert(readiness.status >= 500 && readiness.status <= 599);
  assert(attemptedHealthQueries === 22);
  const result = { runtimeBuild: pathToFileURL(built).href, buildEntrySha256: createHash('sha256').update(readFileSync(resolve(built, 'main.js'))).digest('hex'),
    runId: `s0-health-${new Date().toISOString()}`, mode: 'Nest AppModule and production guard/filter code on loopback; synthetic account session; synthetic healthy SQL; Prisma adapter with closed loopback transport for failure',
    expectedReadinessStatusOnDatabaseFailure: 503, readinessMatchesV42: readiness.status === 503, observations };
  console.log(JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ authenticatedHealthyFixture: [200, 200, 200], noSession: [401, 401, 401],
    closedDbTransport: [200, 200, readiness.status], readinessErrorCode: readiness.body.code,
    readinessMatchesV42: result.readinessMatchesV42, healthyFixtureConcurrency: observations.fixtureParallelRequests }));
  if (!result.readinessMatchesV42) process.exitCode = 1;
} finally {
  if (app) await app.close();
  if (outageDb) await outageDb.$disconnect();
  if (blackhole.listening) await new Promise(done => blackhole.close(done));
  process.chdir(originalDirectory);
  rmdirSync(runtimeDirectory);
}
