// Live NestJS -> least-privilege Prisma -> Staging. Never use provider/admin tokens as business credentials.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parse } from 'dotenv';
import { request as nativeRequest } from 'node:http';
import { createServer } from 'node:net';
let startupStage = 'preflight';
function startupFailure(error) {
  console.error(
    JSON.stringify({
      code: 'AUTH_V5_HTTP_RUNNER_UNAVAILABLE',
      stage: startupStage,
      name: /^[A-Za-z]+Error$/.test(error?.name ?? '') ? error.name : 'Error',
      cause: /^[A-Z][A-Z0-9_]{2,80}$/.test(error?.code ?? '')
        ? error.code
        : /^[A-Z][A-Z0-9_]{2,80}$/.test(error?.message ?? '')
          ? error.message
          : 'REDACTED',
    }),
  );
  process.exit(1);
}
process.on('uncaughtException', startupFailure);
process.on('unhandledRejection', startupFailure);
const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const artifact = path.join(root, 'artifacts/auth-v5');
const project = 'gxplhjprdiomwdrmjwge';
const env = parse(fs.readFileSync(path.join(root, 'apps/api/.env'), 'utf8'));
const phoneFixture = JSON.parse(
  fs.readFileSync(path.join(artifact, 'test-phone.local.json'), 'utf8'),
);
const db = new URL(env.DATABASE_URL),
  auth = new URL(env.SUPABASE_URL);
if (
  auth.origin !== `https://${project}.supabase.co` ||
  decodeURIComponent(db.username) !== `tnm_backend.${project}` ||
  !db.hostname.endsWith('.pooler.supabase.com') ||
  phoneFixture.project !== project ||
  Date.parse(phoneFixture.validUntil) <= Date.now()
)
  throw Error('ISOLATED_STAGING_REQUIRED');
for (const key of [
  'DATABASE_URL',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CSRF_HMAC_KEY',
]) {
  if (env[key]) process.env[key] = env[key];
}
const manifestFile = path.join(artifact, 'accounts-v5.local.json');
execFileSync('git', ['check-ignore', '--quiet', manifestFile], {
  cwd: root,
  stdio: 'ignore',
});
const previous = fs.existsSync(manifestFile)
  ? JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  : undefined;
if (
  previous &&
  (!process.argv.includes('--resume') ||
    previous.project !== project ||
    !String(previous.runId).startsWith('auth-v5-'))
)
  throw Error('FIXTURE_ALREADY_EXISTS_USE_RECORDED_ACCOUNTS');
process.env.OTP_DELIVERY_MODE = 'test';
process.env.OTP_PROVIDER = '';
process.env.OTP_TEST_PHONE_ALLOWLIST = phoneFixture.phones.join(',');
process.env.OTP_TEST_VALID_UNTIL = phoneFixture.validUntil;
process.env.VIDEO_PROCESSING_WORKER_ENABLED = 'false';
process.env.PAYMENTS_SANDBOX_AUTOPROCESS = 'off';
process.env.PORT = '3107';
let browserPort;
if (process.argv.includes('--browser-only')) {
  const reservation = createServer();
  await new Promise((resolve, reject) => {
    reservation.once('error', reject);
    reservation.listen(0, '127.0.0.1', resolve);
  });
  browserPort = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  process.env.FRONTEND_URL = `http://127.0.0.1:${browserPort}`;
}
startupStage = 'module-import';
const { NestFactory } = await import('@nestjs/core');
const { ValidationPipe } = await import('@nestjs/common');
const { default: cookieParser } = await import('cookie-parser');
const { AppModule } = await import('../dist/app.module.js');
const { PaymentsService } =
  await import('../dist/payments/payments.service.js');
const { PrismaService } = await import('../dist/prisma/prisma.service.js');
const { applicationCorsOptions, trustedProxyConfig } =
  await import('../dist/auth/auth-security.config.js');
const { ConfigService } = await import('@nestjs/config');
startupStage = 'application-create';
const app = await NestFactory.create(AppModule, {
  rawBody: true,
  logger: ['error', 'warn'],
});
// This is an Auth test run: retain real financial services/guards, pause unrelated scheduled mutations only.
app.get(PaymentsService).onModuleInit = () => {};
for (const [file, name] of [
  ['users/avatars.service.js', 'AvatarsService'],
  ['tutors/tutor-documents.service.js', 'TutorDocumentsService'],
  ['tutors/tutor-videos.service.js', 'TutorVideosService'],
  ['lessons/attendance-capture.service.js', 'AttendanceCaptureService'],
  ['identity/ekyc-evidence.service.js', 'EkycEvidenceService'],
  ['classes/classes.service.js', 'ClassesService'],
]) {
  const module = await import(`../dist/${file}`);
  app.get(module[name]).onModuleInit = () => {};
}
const config = app.get(ConfigService);
app.setGlobalPrefix('api');
app.use(cookieParser());
app
  .getHttpAdapter()
  .getInstance()
  .set('trust proxy', trustedProxyConfig(config));
app.enableCors(applicationCorsOptions(config));
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
);
startupStage = 'application-listen';
await app.listen(0, '127.0.0.1');
startupStage = 'http-checks';
const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
const prisma = app.get(PrismaService),
  checks = [],
  runId =
    previous?.runId ??
    `auth-v5-${new Date().toISOString().replace(/[^0-9]/g, '')}`;
const account = previous?.account ?? {
  phone: phoneFixture.phones[0],
  learnerPassword: randomBytes(24).toString('base64url'),
  tutorPassword: randomBytes(24).toString('base64url'),
};
const privateState = previous ?? {
  project,
  runId,
  account,
  createdAt: new Date().toISOString(),
};
if (!phoneFixture.phones.includes(account.phone))
  throw Error('FIXTURE_PHONE_NOT_ALLOWED');
fs.writeFileSync(manifestFile, JSON.stringify(privateState, null, 2), {
  flag: previous ? 'w' : 'wx',
  mode: 0o600,
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function call(method, route, body, session, extra = {}) {
  // Node fetch adds browser Fetch Metadata. Use a native HTTP transport like React Native/OkHttp.
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = nativeRequest(
      new URL(base + route),
      {
        method,
        headers: {
          'X-TNM-Client': 'native',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(session
            ? {
                Authorization: `Bearer ${session.tokens.accessToken}`,
                'X-Account-Id': session.context.accountId,
                'X-Account-Context': session.context.context,
              }
            : {}),
          ...extra,
          ...(payload === undefined
            ? {}
            : { 'Content-Length': Buffer.byteLength(payload) }),
        },
      },
      (response) => {
        const parts = [];
        let size = 0;
        response.on('data', (part) => {
          size += part.length;
          if (size > 1048576) request.destroy(Error('HTTP_RESPONSE_TOO_LARGE'));
          else parts.push(part);
        });
        response.on('aborted', () =>
          request.destroy(Error('HTTP_RESPONSE_UNCONFIRMED')),
        );
        response.on('end', () => {
          clearTimeout(deadline);
          let value = {};
          try {
            const text = Buffer.concat(parts).toString('utf8');
            value = text ? JSON.parse(text) : {};
          } catch {
            /* No body logging. */
          }
          resolve({
            status: response.statusCode,
            body: value,
            cookies: response.headers['set-cookie'] ?? [],
          });
        });
      },
    );
    const deadline = setTimeout(
      () => request.destroy(Error('HTTP_OUTCOME_UNCONFIRMED')),
      45000,
    );
    request.on('error', (error) => {
      clearTimeout(deadline);
      reject(error);
    });
    request.end(payload);
  });
}
function check(id, result, expected, assert = () => true) {
  const passed = result.status === expected && assert(result.body);
  checks.push({
    id,
    expected,
    actual: result.status,
    code: result.body.code ?? null,
    result: passed ? 'PASS' : 'FAIL',
    requestId: result.body.requestId ?? null,
  });
  if (!passed) throw Error(`CHECK_FAILED_${id}`);
  return result.body;
}
function persist() {
  fs.writeFileSync(manifestFile, JSON.stringify(privateState, null, 2), {
    mode: 0o600,
  });
}
let learner, tutor;
try {
  if (process.argv.includes('--privileges-only')) {
    const { databaseErrorCode } =
      await import('../dist/common/database-error.js');
    for (const [id, operation] of [
      [
        'runtime-cannot-read-role-password-records',
        () =>
          prisma.$queryRaw`SELECT 1 FROM tnm_private.account_auth_state LIMIT 0`,
      ],
      [
        'runtime-cannot-read-flow-secrets',
        () => prisma.$queryRaw`SELECT 1 FROM tnm_private.auth_flows LIMIT 0`,
      ],
      [
        'runtime-cannot-read-upstream-auth-sessions',
        () => prisma.$queryRaw`SELECT 1 FROM auth.sessions LIMIT 0`,
      ],
      [
        'runtime-cannot-insert-own-credential-state',
        () =>
          prisma.$executeRaw`INSERT INTO tnm_private.account_auth_state(account_id) SELECT ${randomUUID()}::uuid WHERE false`,
      ],
      [
        'runtime-cannot-insert-own-ledger-entries',
        () =>
          prisma.$executeRaw`INSERT INTO public.ledger_entries(id) SELECT ${randomUUID()}::uuid WHERE false`,
      ],
    ]) {
      let code;
      try {
        await operation();
      } catch (error) {
        code = databaseErrorCode(error);
      }
      checks.push({
        id,
        expectedSqlState: '42501',
        actualSqlState: code ?? 'NO_ERROR',
        result: code === '42501' ? 'PASS' : 'FAIL',
      });
      if (code !== '42501') throw Error('RUNTIME_SQL_PRIVILEGE_UNEXPECTED');
    }
    for (const role of ['learner', 'tutor', 'admin']) {
      const input =
        role === 'admin'
          ? {
              email: privateState.adminFixture.email,
              password: privateState.adminFixture.password,
              role,
            }
          : {
              phone: account.phone,
              password:
                role === 'learner'
                  ? account.learnerPassword
                  : account.tutorPassword,
              role,
            };
      const session = check(
        `fixture-cleanup-${role}-login`,
        await call('POST', '/auth/login', input),
        200,
      );
      check(
        `fixture-cleanup-${role}-logout-all`,
        await call(
          'POST',
          '/auth/logout-all',
          { operationId: randomUUID() },
          session,
        ),
        200,
      );
    }
  } else if (process.argv.includes('--concurrency-only')) {
    const { verifyAuthConcurrency } = await import('./auth-v5-staging-concurrency.mjs');
    await verifyAuthConcurrency({ account, state: privateState, call, check });
  } else if (process.argv.includes('--account-security-only')) {
    const { verifyAccountSecurity } = await import('./auth-v5-staging-account-security.mjs');
    await verifyAccountSecurity({ account, state: privateState, persist, call, check, phoneFixture });
  } else if (process.argv.includes('--browser-only')) {
    const { verifyBrowserSession } =
      await import('./auth-v5-staging-browser.mjs');
    await verifyBrowserSession({
      root,
      base,
      browserPort,
      account,
      state: privateState,
      check,
      checks,
    });
  } else if (process.argv.includes('--admin-only')) {
    const { verifyAdminCreation } = await import('./auth-v5-staging-admin.mjs');
    await verifyAdminCreation({
      root,
      artifact,
      project,
      state: privateState,
      persist,
      call,
      check,
    });
  } else {
    check('anonymous-me', await call('GET', '/auth/me'), 401);
    check(
      'invalid-jwt',
      await call('GET', '/auth/me', undefined, undefined, {
        Authorization: 'Bearer forged.jwt.value',
      }),
      401,
    );
    if (!privateState.learner) {
      const signup = check(
        'phone-signup',
        await call('POST', '/auth/signup', {
          operationId: randomUUID(),
          method: 'phone_password',
          phone: account.phone,
          password: account.learnerPassword,
          role: 'learner',
        }),
        201,
        (b) => b.nextStep === 'phone_verification' && !!b.flowNonce,
      );
      privateState.signup = {
        flowId: signup.flowId,
        flowNonce: signup.flowNonce,
      };
      persist();
      check(
        'flow-id-not-authority',
        await call('GET', `/auth/flows/${signup.flowId}`),
        401,
      );
      check(
        'wrong-otp',
        await call('POST', '/auth/signup/verify', {
          flowId: signup.flowId,
          flowNonce: signup.flowNonce,
          otp: '000000',
        }),
        401,
      );
      check(
        'phone-verify',
        await call('POST', '/auth/signup/verify', {
          flowId: signup.flowId,
          flowNonce: signup.flowNonce,
          otp: phoneFixture.codes[account.phone.slice(1)],
        }),
        200,
        (b) => b.nextStep === 'ready_to_complete',
      );
      learner = check(
        'complete-learner',
        await call('POST', '/auth/signup/complete', {
          flowId: signup.flowId,
          flowNonce: signup.flowNonce,
        }),
        200,
        (b) => b.user?.role === 'learner' && !!b.tokens?.accessToken,
      );
      privateState.learner = { id: learner.user.id, context: learner.context };
      persist();
    } else {
      if (privateState.pendingPassword) {
        const probe = await call('POST', '/auth/login', {
          phone: account.phone,
          password: privateState.pendingPassword,
          role: 'learner',
        });
        if (probe.status === 200) {
          learner = check('resume-after-uncertain-reset', probe, 200);
          account.learnerPassword = privateState.pendingPassword;
          delete privateState.pendingPassword;
          persist();
        } else check('pending-reset-not-committed', probe, 401);
      }
      if (!learner)
        learner = check(
          'resume-learner-login',
          await call('POST', '/auth/login', {
            phone: account.phone,
            password: account.learnerPassword,
            role: 'learner',
          }),
          200,
        );
    }
    check(
      'learner-me',
      await call('GET', '/auth/me', undefined, learner),
      200,
      (b) => b.user.id === learner.user.id,
    );
    check(
      'learner-profile',
      await call('GET', '/users/me/profile', undefined, learner),
      200,
    );
    check(
      'learner-wallet',
      await call('GET', '/wallet/me', undefined, learner),
      200,
    );
    check(
      'learner-history',
      await call(
        'GET',
        '/wallet/me/transactions?page=1&limit=20',
        undefined,
        learner,
      ),
      200,
    );
    check(
      'learner-cannot-tutor-earnings',
      await call('GET', '/wallet/me/earnings', undefined, learner),
      403,
    );
    check(
      'wallet-owner-query-forged',
      await call(
        'GET',
        `/wallet/me?userId=${randomUUID()}`,
        undefined,
        learner,
      ),
      400,
    );
    check(
      'initial-grants',
      await call('GET', '/auth/methods', undefined, learner),
      200,
      (b) =>
        b.methods?.length === 4 &&
        b.methods.find((m) => m.method === 'phone_password')?.enabled ===
          true &&
        b.methods.filter((m) => m.enabled).length === 1,
    );
    check(
      'last-method-protected',
      await call(
        'DELETE',
        '/auth/methods/phone_password',
        { operationId: randomUUID() },
        learner,
      ),
      409,
    );
    check(
      'forged-role',
      await call(
        'POST',
        '/auth/accounts',
        {
          operationId: randomUUID(),
          role: 'admin',
          initialLoginMethod: 'phone_password',
          password: account.tutorPassword,
        },
        learner,
      ),
      400,
    );
    const createdSibling = !privateState.tutor;
    tutor = createdSibling
      ? check(
          'create-sibling',
          await call(
            'POST',
            '/auth/accounts',
            {
              operationId: randomUUID(),
              role: 'tutor',
              initialLoginMethod: 'phone_password',
              currentPassword: account.learnerPassword,
              password: account.tutorPassword,
            },
            learner,
          ),
          201,
          (b) => b.user?.role === 'tutor' && b.user.id !== learner.user.id,
        )
      : check(
          'resume-tutor-login',
          await call('POST', '/auth/login', {
            phone: account.phone,
            password: account.tutorPassword,
            role: 'tutor',
          }),
          200,
        );
    privateState.tutor = { id: tutor.user.id, context: tutor.context };
    persist();
    if (createdSibling)
      check(
        'old-session-after-create',
        await call('GET', '/auth/me', undefined, learner),
        401,
      );
    check(
      'tutor-profile',
      await call('GET', '/users/me/profile', undefined, tutor),
      200,
    );
    check(
      'independent-kyc',
      await call('GET', '/identity/verification/status', undefined, tutor),
      200,
    );
    check(
      'sibling-password-not-reused',
      await call('POST', '/auth/login', {
        phone: account.phone,
        password: account.learnerPassword,
        role: 'tutor',
      }),
      401,
    );
    const login = createdSibling
      ? check(
          'learner-login',
          await call('POST', '/auth/login', {
            phone: account.phone,
            password: account.learnerPassword,
            role: 'learner',
          }),
          200,
          (b) => b.user?.id === learner.user.id,
        )
      : learner;
    learner = login;
    const records =
      await prisma.$queryRaw`SELECT id,auth_user_id,role,status FROM public.users WHERE id IN(${learner.user.id}::uuid,${tutor.user.id}::uuid)`;
    if (
      records.length !== 2 ||
      records[0].auth_user_id !== records[1].auth_user_id ||
      new Set(records.map((r) => r.role)).size !== 2
    )
      throw Error('UID_OR_ACCOUNT_ISOLATION_FAILED');
    checks.push({ id: 'sql-same-uid-independent-accounts', result: 'PASS' });
    check(
      'no-raw-supabase-business-session',
      await call('GET', '/auth/me', undefined, undefined, {
        Authorization: `Bearer ${env.SUPABASE_PUBLISHABLE_KEY}`,
      }),
      401,
    );
    const refreshOperation = randomUUID(),
      refreshBody = {
        operationId: refreshOperation,
        refreshToken: learner.tokens.refreshToken,
      };
    const refreshed = check(
      'refresh',
      await call('POST', '/auth/refresh', refreshBody, undefined, {
        'X-Account-Id': learner.context.accountId,
        'X-Account-Context': learner.context.context,
      }),
      200,
      (b) => b.user.id === learner.user.id,
    );
    check(
      'refresh-same-operation',
      await call('POST', '/auth/refresh', refreshBody, undefined, {
        'X-Account-Id': learner.context.accountId,
        'X-Account-Context': learner.context.context,
      }),
      200,
      (b) => b.tokens.refreshToken === refreshed.tokens.refreshToken,
    );
    learner = refreshed;
    check(
      'refresh-replay-wrong-operation',
      await call(
        'POST',
        '/auth/refresh',
        { ...refreshBody, operationId: randomUUID() },
        undefined,
        {
          'X-Account-Id': learner.context.accountId,
          'X-Account-Context': learner.context.context,
        },
      ),
      409,
    );
    const switchOperation = randomUUID(),
      switchInput = {
        accountId: tutor.user.id,
        password: account.tutorPassword,
        operationId: switchOperation,
      };
    const switched = check(
      'switch-account',
      await call('POST', '/auth/account/switch', switchInput, learner),
      200,
      (b) => b.user.id === tutor.user.id,
    );
    check(
      'switch-retry-lost-response',
      await call('POST', '/auth/account/switch', switchInput, learner),
      200,
      (b) => b.tokens.refreshToken === switched.tokens.refreshToken,
    );
    check(
      'stale-native-account-session',
      await call('GET', '/auth/me', undefined, learner),
      401,
    );
    check(
      'stale-tab-context',
      await call('GET', '/users/me/profile', undefined, switched, {
        'X-Account-Id': learner.context.accountId,
        'X-Account-Context': learner.context.context,
      }),
      409,
    );
    tutor = switched;
    check(
      'tutor-cannot-admin',
      await call('GET', '/admin/dashboard', undefined, tutor),
      403,
    );
    check(
      'logout-role-only',
      await call(
        'POST',
        '/auth/logout-all',
        { operationId: randomUUID() },
        tutor,
      ),
      200,
    );
    check(
      'revoked-tutor-session',
      await call('GET', '/auth/me', undefined, tutor),
      401,
    );
    // Allow the real per-identifier admission window to roll over, never reset throttling storage to make tests pass.
    await sleep(60000);
    learner = check(
      'learner-session-still-usable',
      await call('POST', '/auth/login', {
        phone: account.phone,
        password: account.learnerPassword,
        role: 'learner',
      }),
      200,
    );
    const recovery = check(
      'forgot-phone',
      await call('POST', '/auth/password/forgot', {
        phone: account.phone,
        role: 'learner',
      }),
      202,
      (b) => !!b.flowId && !!b.flowNonce,
    );
    await sleep(4000);
    const newPassword = randomBytes(24).toString('base64url');
    privateState.pendingPassword = newPassword;
    persist();
    const resetInput = {
      flowId: recovery.flowId,
      flowNonce: recovery.flowNonce,
      otp: phoneFixture.codes[account.phone.slice(1)],
      newPassword,
      operationId: randomUUID(),
    };
    check(
      'password-reset',
      await call('POST', '/auth/password/reset', resetInput),
      200,
      (b) => b.state === 'password_changed',
    );
    const oldPassword = account.learnerPassword;
    account.learnerPassword = newPassword;
    delete privateState.pendingPassword;
    persist();
    check(
      'reset-exact-retry',
      await call('POST', '/auth/password/reset', resetInput),
      200,
    );
    check(
      'reset-changed-payload',
      await call('POST', '/auth/password/reset', {
        ...resetInput,
        newPassword: randomBytes(24).toString('base64url'),
      }),
      409,
    );
    check(
      'old-password-denied',
      await call('POST', '/auth/login', {
        phone: account.phone,
        password: oldPassword,
        role: 'learner',
      }),
      401,
    );
    learner = check(
      'new-password-login',
      await call('POST', '/auth/login', {
        phone: account.phone,
        password: account.learnerPassword,
        role: 'learner',
      }),
      200,
    );
    tutor = check(
      'sibling-password-unchanged',
      await call('POST', '/auth/login', {
        phone: account.phone,
        password: account.tutorPassword,
        role: 'tutor',
      }),
      200,
    );
    const grants =
      await prisma.$queryRaw`SELECT * FROM tnm_private.auth_v5_methods(${tutor.tokens.refreshToken.slice(0, 36)}::uuid)`;
    if (!grants.length) throw Error('ACCOUNT_GRANT_RECONCILIATION_FAILED');
    checks.push({
      id: 'ledger-unchanged-by-auth',
      result: 'NOT_RUN',
      reason:
        'Compared by separate snapshot reconciliation after fixture scoping',
    });
    privateState.completedAt = new Date().toISOString();
    persist();
  }
} catch (error) {
  checks.push({
    id: 'run-error',
    result: 'FAIL',
    code: /^[A-Z_0-9]+$/.test(error.message)
      ? error.message
      : 'HTTP_OR_DATABASE_OPERATION_UNCONFIRMED',
  });
  process.exitCode = 1;
} finally {
  for (const session of [learner, tutor])
    if (session)
      try {
        await call('POST', '/auth/logout', {}, session);
      } catch {
        /* Never log credentials on cleanup. */
      }
  await app.close();
  const report = {
    project,
    runId,
    transport: 'HTTP -> NestJS -> Prisma tnm_backend -> Staging',
    officialTestOtp: true,
    realSmsDelivery: false,
    results: checks,
    summary: checks.reduce(
      (a, c) => ((a[c.result] = (a[c.result] || 0) + 1), a),
      {},
    ),
  };
  fs.writeFileSync(
    path.join(artifact, `${runId}-http-${Date.now()}.json`),
    JSON.stringify(report, null, 2),
    { flag: 'wx' },
  );
  console.log(JSON.stringify({ project, runId, summary: report.summary }));
}
