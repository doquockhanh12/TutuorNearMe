
/**
 * TutorNearMe AUTH-02 production readiness, least-privilege aware.
 * Run from apps/api: node test/auth02-production-check.mjs
 *
 * Defaults: read-only checks using DATABASE_URL (tnm_backend).
 * Optional AUTH02_AUDIT_DATABASE_URL: privileged read-only audit checks.
 * Optional live auth: AUTH02_RUN_AUTH_TESTS=YES and disposable test credentials.
 * Optional revocation: additionally AUTH02_RUN_REVOCATION_TESTS=YES and
 * AUTH02_TEST_ACCOUNT_DISPOSABLE=YES.
 *
 * Never run revocation tests against a real person's account.
 */

import 'dotenv/config';
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const { Pool } = pg;
const env = process.env;

const state = {
  pass: 0,
  fail: 0,
  skip: 0,
  warn: 0,
};

const log = (kind, title, detail = '') => {
  state[kind] += 1;
  console.log(
    `[${kind.toUpperCase()}] ${title}${detail ? ` — ${detail}` : ''}`,
  );
};

const ensure = (value, message) => {
  if (!value) throw new Error(message);
};

const one = async (db, query, params = []) =>
  (await db.query(query, params)).rows[0];

const rows = async (db, query, params = []) =>
  (await db.query(query, params)).rows;

async function check(label, fn) {
  try {
    const detail = await fn();
    log(
      'pass',
      label,
      typeof detail === 'string' ? detail : '',
    );
    return true;
  } catch (err) {
    console.error('[HTTP_DIAGNOSTIC]', {
      name: err?.name,
      message: err?.message,
      causeCode: err?.cause?.code,
    });
    log(
      'fail',
      label,
      `${err?.name ?? 'Error'}${
        err?.code ? ` (${err.code})` : ''
      }`,
    );
    return false;
  }
}

const origin = (url) => {
  ensure(url, 'Missing URL');

  const parsed = new URL(url);

  ensure(
    ['http:', 'https:'].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password,
    'Invalid API origin',
  );

  return parsed.origin;
};

const auth = (path, data) =>
  fetch(`${origin(env.SUPABASE_URL)}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });

const backend = (path, token, method = 'GET', body) =>
  fetch(`${origin(env.AUTH02_BACKEND_URL)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });

function identity(jwt) {
  const claims = JSON.parse(
    Buffer.from(jwt.split('.')[1], 'base64url').toString(),
  );

  ensure(
    claims.sub && claims.session_id,
    'Missing token claims',
  );

  // Parses only; claims are not independently verified here.
  return {
    userId: claims.sub,
    sessionId: claims.session_id,
  };
}

let db;
let audit;

async function main() {
  console.log(
    '\nTutorNearMe AUTH-02 Production Readiness (least-privilege)',
  );
  console.log(
    '=========================================================\n',
  );

  ensure(env.DATABASE_URL, 'DATABASE_URL missing');

  db = new Pool({
    connectionString: env.DATABASE_URL,
    max: 2,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });

  const connected = await check(
    'PostgreSQL connection',
    async () => {
      const result = await one(
        db,
        'SELECT current_database() AS db',
      );

      ensure(result?.db, 'Not connected');
    },
  );

  if (!connected) return;

  await check('Database runtime role', async () => {
    const r = await one(
      db,
      `SELECT current_user AS role, rolsuper, rolbypassrls
       FROM pg_roles
       WHERE rolname = current_user`,
    );

    ensure(
      r &&
        !r.rolsuper &&
        !r.rolbypassrls &&
        r.role === 'tnm_backend',
      'Expected unprivileged tnm_backend',
    );

    return `role=${r.role}`;
  });

  await check('Trusted admission function', async () => {
    const r = await one(
      db,
      `SELECT to_regprocedure(
        'public.auth02_session_admission(jsonb)'
      ) AS hook`,
    );

    ensure(r?.hook, 'Hook function missing');
  });

  await check('Client roles cannot execute Hook', async () => {
    const rs = await rows(
      db,
      `SELECT
         rolname,
         has_function_privilege(
           rolname,
           'public.auth02_session_admission(jsonb)',
           'EXECUTE'
         ) AS allowed
       FROM pg_roles
       WHERE rolname IN (
         'anon',
         'authenticated',
         'service_role'
       )`,
    );

    ensure(
      rs.length === 3 && rs.every((x) => !x.allowed),
      'Client Hook privileges are unsafe',
    );
  });

  await check('Session registry forced RLS', async () => {
    const rs = await rows(
      db,
      `SELECT
         relname,
         relrowsecurity,
         relforcerowsecurity
       FROM pg_class
       WHERE oid IN (
         'public.app_session_generation'::regclass,
         'public.app_session_user_barriers'::regclass,
         'public.app_session_bindings'::regclass,
         'public.app_session_revoke_all_operations'::regclass
       )`,
    );

    ensure(
      rs.length === 4 &&
        rs.every(
          (x) => x.relrowsecurity && x.relforcerowsecurity,
        ),
      'Missing FORCE RLS',
    );
  });

  await check('AUTH-02 RLS policies', async () => {
    const r = await one(
      db,
      `SELECT count(*)::int AS total
       FROM pg_policies
       WHERE schemaname = 'public'
         AND policyname LIKE 'auth02_hook_%'`,
    );

    ensure(r.total === 7, 'Expected seven Hook policies');
  });

  await check(
    'Backend registry read privileges',
    async () => {
      const r = await one(
        db,
        `SELECT
           has_function_privilege(
             current_user,
             'public.auth02_session_lookup(uuid)',
             'EXECUTE'
           ) AS lookup,

           has_table_privilege(
             current_user,
             'public.app_session_generation',
             'SELECT'
           ) AS generation,

           has_table_privilege(
             current_user,
             'public.app_session_user_barriers',
             'SELECT'
           ) AS barriers,

           has_table_privilege(
             current_user,
             'public.app_session_bindings',
             'SELECT'
           ) AS bindings,

           has_table_privilege(
             current_user,
             'public.app_session_revoke_all_operations',
             'SELECT'
           ) AS receipts`,
      );

      ensure(
        Object.values(r).every(Boolean),
        'Missing runtime lookup/SELECT privileges',
      );
    },
  );

  await check(
    'Backend revocation column privileges',
    async () => {
      const r = await one(
        db,
        `SELECT
           has_column_privilege(
             current_user,
             'public.app_session_bindings',
             'session_id',
             'INSERT'
           ) AS binding_insert,

           has_column_privilege(
             current_user,
             'public.app_session_bindings',
             'revoked_at',
             'UPDATE'
           ) AS binding_revoke,

           has_column_privilege(
             current_user,
             'public.app_session_user_barriers',
             'auth_user_id',
             'INSERT'
           ) AS barrier_insert,

           has_column_privilege(
             current_user,
             'public.app_session_user_barriers',
             'min_generation',
             'UPDATE'
           ) AS barrier_update,

           has_column_privilege(
             current_user,
             'public.app_session_generation',
             'generation',
             'UPDATE'
           ) AS generation_update,

           has_column_privilege(
             current_user,
             'public.app_session_revoke_all_operations',
             'operation_id',
             'INSERT'
           ) AS receipt_insert`,
      );

      ensure(
        Object.values(r).every(Boolean),
        'Missing revocation column privileges',
      );
    },
  );

  await check(
  'Backend cannot read managed auth.sessions directly',
    async () => {
      try {
        await db.query(
          'SELECT id FROM auth.sessions LIMIT 1',
        );

        throw new Error(
          'SECURITY_FAILURE: Backend can read auth.sessions',
        );
      } catch (error) {
        if (error?.code === '42501') {
          return 'Direct Auth access denied as expected';
        }

        throw error;
      }
    },
  );

  await check('Session lookup restricted execution', async () => {
    const rs = await rows(
      db,
      `SELECT
         rolname,
         has_function_privilege(
           rolname,
           'public.auth02_session_lookup(uuid)',
           'EXECUTE'
         ) AS allowed
       FROM pg_roles
       WHERE rolname IN (
         'tnm_backend',
         'anon',
         'authenticated',
         'service_role',
         'supabase_auth_admin'
       )`,
    );

    ensure(
      rs.length === 5 &&
        rs.every(
          (r) =>
            r.allowed === (r.rolname === 'tnm_backend'),
        ),
      'Session lookup ACL mismatch',
    );

    const result = await rows(
      db,
      'SELECT * FROM public.auth02_session_lookup($1::uuid)',
      [randomUUID()],
    );

    ensure(
      result.length === 0,
      'Unknown session must not resolve',
    );
  });

  await check(
    'IDV-01 RLS and basic column permissions',
    async () => {
      const tables = await rows(
        db,
        `SELECT
           relname,
           relrowsecurity,
           relforcerowsecurity
         FROM pg_class
         WHERE oid IN (
           'public.identity_verification_sessions'::regclass,
           'public.identity_verification_start_operations'::regclass,
           'public.identity_verification_evidence_receipts'::regclass
         )`,
      );

      ensure(
        tables.length === 3 &&
          tables.every(
            (r) =>
              r.relrowsecurity && r.relforcerowsecurity,
          ),
        'IDV-01 must FORCE RLS',
      );

      const grants = await one(
        db,
        `SELECT
           has_column_privilege(
             current_user,
             'public.identity_verification_sessions',
             'id',
             'SELECT'
           ) AS session_read,

           has_column_privilege(
             current_user,
             'public.identity_verification_sessions',
             'id',
             'INSERT'
           ) AS session_insert,

           has_column_privilege(
             current_user,
             'public.identity_verification_start_operations',
             'operation_id',
             'INSERT'
           ) AS operation_insert,

           has_table_privilege(
             current_user,
             'public.identity_verification_evidence_receipts',
             'SELECT'
           ) AS evidence_read,

           has_column_privilege(
             current_user,
             'public.users',
             'identity_verification_status',
             'UPDATE'
           ) AS mark_verified`,
      );

      ensure(
        grants.session_read &&
          grants.session_insert &&
          grants.operation_insert &&
          !grants.evidence_read &&
          !grants.mark_verified,
        'Unexpected IDV permissions',
      );
    },
  );

  // Privileged audit connection is optional.
  // Never replace DATABASE_URL with the audit connection.

  if (env.AUTH02_AUDIT_DATABASE_URL) {
    audit = new Pool({
      connectionString: env.AUTH02_AUDIT_DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 10000,
      statement_timeout: 15000,
    });

    await check(
      'AUTH-01 and AUTH-02 migration history (audit)',
      async () => {
        const r = await one(
          audit,
          `SELECT count(DISTINCT version)::int AS n
           FROM supabase_migrations.schema_migrations
           WHERE version IN (
             '20261011055444',
             '20261011115607',
             '20261011150647',
             '20261011150938',
             '20261011154226',
             '20261011164730'
           )`,
        );

        ensure(r.n === 6, 'Missing AUTH/IDV migrations');
      },
    );

    await check(
      'Supabase Auth Hook permissions (audit)',
      async () => {
        const r = await one(
          audit,
          `SELECT
             has_function_privilege(
               'supabase_auth_admin',
               'public.auth02_session_admission(jsonb)',
               'EXECUTE'
             ) AS hook,

             has_table_privilege(
               'supabase_auth_admin',
               'auth.sessions',
               'SELECT'
             ) AS sessions,

             has_table_privilege(
               'supabase_auth_admin',
               'public.app_session_bindings',
               'SELECT,INSERT'
             ) AS registry`,
        );

        ensure(
          Object.values(r).every(Boolean),
          'Hook grants incomplete',
        );
      },
    );

    await check(
      'Session binding integrity (audit)',
      async () => {
        const r = await one(
          audit,
          `SELECT
             count(*) FILTER (
               WHERE s.id IS NULL
                  OR s.user_id <> b.auth_user_id
             )::int AS invalid_owner,

             count(*) FILTER (
               WHERE b.admission_generation IS NULL
                 AND b.revoked_at IS NULL
             )::int AS invalid_admission

           FROM public.app_session_bindings b
           LEFT JOIN auth.sessions s
             ON s.id = b.session_id
           WHERE b.revoked_at IS NULL`,
        );

        ensure(
          r.invalid_owner === 0 &&
            r.invalid_admission === 0,
          'Invalid live session binding',
        );
      },
    );
  } else {
    log(
      'skip',
      'Privileged migration/Hook/integrity audits',
      'Set AUTH02_AUDIT_DATABASE_URL separately if required',
    );
  }

  // Live Auth tests are opt-in.

  if (env.AUTH02_RUN_AUTH_TESTS !== 'YES') {
    log('skip', 'Live GoTrue login and refresh');
    log('skip', 'NestJS endpoint tests');
    return;
  }

  ensure(
    env.AUTH02_TEST_EMAIL &&
      env.AUTH02_TEST_PASSWORD &&
      env.SUPABASE_URL &&
      env.SUPABASE_PUBLISHABLE_KEY,
    'Dedicated test account and Supabase settings required',
  );

  let token;
  let rotated;

  const loginOK = await check(
    'Supabase real password login',
    async () => {
      const response = await auth(
        'token?grant_type=password',
        {
          email: env.AUTH02_TEST_EMAIL,
          password: env.AUTH02_TEST_PASSWORD,
        },
      );

      ensure(
        response.status === 200,
        `Login HTTP ${response.status}`,
      );

      token = await response.json();

      ensure(
        token.access_token && token.refresh_token,
        'Missing GoTrue tokens',
      );
    },
  );

  if (!loginOK) return;

  const id = identity(token.access_token);

  await check('Hook admitted new session', async () => {
    const r = await one(
      db,
      `SELECT auth_user_id,
              admission_generation,
              revoked_at
       FROM public.app_session_bindings
       WHERE session_id = $1::uuid`,
      [id.sessionId],
    );

    ensure(
      r?.auth_user_id === id.userId &&
        r.admission_generation !== null &&
        r.revoked_at === null,
      'Session not correctly admitted',
    );
  });

  await check('Supabase refresh rotation', async () => {
    const response = await auth(
      'token?grant_type=refresh_token',
      {
        refresh_token: token.refresh_token,
      },
    );

    ensure(
      response.status === 200,
      `Refresh HTTP ${response.status}`,
    );

    rotated = await response.json();

    const next = identity(rotated.access_token);

    ensure(
      next.userId === id.userId &&
        next.sessionId === id.sessionId,
      'Refresh altered session identity',
    );

    const r = await one(
      db,
      `SELECT count(*)::int AS n
       FROM public.app_session_bindings
       WHERE session_id = $1::uuid`,
      [id.sessionId],
    );

    ensure(
      r.n === 1,
      'Duplicate registry binding',
    );
  });

  if (!env.AUTH02_BACKEND_URL) {
    log(
      'skip',
      'NestJS HTTP authentication',
      'AUTH02_BACKEND_URL not configured',
    );

    log('skip', 'Live revocation');
    return;
  }

  const accessToken =
    rotated?.access_token ?? token.access_token;

  await check(
    'NestJS Bearer authentication',
    async () => {
      const res = await backend(
        '/api/auth/me',
        accessToken,
      );

      if (res.status !== 200) {
        const response = await res.json().catch(() => ({}));

        throw new Error(
          `NestJS HTTP ${res.status}: ${response.message ?? 'Unknown error'}`,
        );
      }

      const body = await res.json();

      ensure(
        body.user?.id,
        'Invalid /auth/me response',
      );
    },
  );

  await check(
    'NestJS rejects invalid JWT',
    async () => {
      const res = await backend(
        '/api/auth/me',
        'invalid-auth02-token',
      );

      ensure(
        res.status === 401,
        `Expected 401, received ${res.status}`,
      );
    },
  );

  if (env.AUTH02_RUN_REVOCATION_TESTS !== 'YES') {
    log(
      'skip',
      'Live revoke-one and revoke-all',
    );
    return;
  }

  ensure(
    env.AUTH02_TEST_ACCOUNT_DISPOSABLE === 'YES',
    'Revocation requires disposable test-account confirmation',
  );

  await check(
    'Revoke-one and refresh rejection',
    async () => {
      const r = await auth(
        'token?grant_type=password',
        {
          email: env.AUTH02_TEST_EMAIL,
          password: env.AUTH02_TEST_PASSWORD,
        },
      );

      ensure(
        r.status === 200,
        'Test login failed',
      );

      const current = await r.json();

      const logout = await backend(
        '/api/auth/logout',
        current.access_token,
        'POST',
      );

      ensure(
        logout.status === 204,
        `Logout HTTP ${logout.status}`,
      );

      ensure(
        (
          await backend(
            '/api/auth/me',
            current.access_token,
          )
        ).status === 401,
        'Old access remains active',
      );

      ensure(
        (
          await auth(
            'token?grant_type=refresh_token',
            {
              refresh_token: current.refresh_token,
            },
          )
        ).status !== 200,
        'Old refresh remains active',
      );
    },
  );

  await check(
    'Revoke-all and safe retry',
    async () => {
      const credentials = {
        email: env.AUTH02_TEST_EMAIL,
        password: env.AUTH02_TEST_PASSWORD,
      };

      const a = await auth(
        'token?grant_type=password',
        credentials,
      );

      const b = await auth(
        'token?grant_type=password',
        credentials,
      );

      ensure(
        a.status === 200 && b.status === 200,
        'Could not establish two sessions',
      );

      const first = await a.json();
      const second = await b.json();
      const operationId = randomUUID();

      const out = await backend(
        '/api/auth/logout-all',
        first.access_token,
        'POST',
        { operationId },
      );

      ensure(
        out.status === 200,
        `Logout-all HTTP ${out.status}`,
      );

      const receipt = await out.json();

      ensure(
        receipt.localRevocation === 'committed',
        'Revocation was not committed',
      );

      for (const old of [first, second]) {
        ensure(
          (
            await backend(
              '/api/auth/me',
              old.access_token,
            )
          ).status === 401,
          'Old access remains active',
        );

        ensure(
          (
            await auth(
              'token?grant_type=refresh_token',
              {
                refresh_token: old.refresh_token,
              },
            )
          ).status !== 200,
          'Old refresh remains active',
        );
      }

      const freshLogin = await auth(
        'token?grant_type=password',
        credentials,
      );

      ensure(
        freshLogin.status === 200,
        'Fresh login failed',
      );

      const fresh = await freshLogin.json();

      const retry = await backend(
        '/api/auth/logout-all',
        fresh.access_token,
        'POST',
        { operationId },
      );

      ensure(
        retry.status === 200,
        'Logout-all retry failed',
      );

      const retryBody = await retry.json();

      ensure(
        retryBody.generation === receipt.generation,
        'Retry changed generation',
      );

      ensure(
        (
          await backend(
            '/api/auth/me',
            fresh.access_token,
          )
        ).status === 200,
        'Retry revoked fresh session',
      );
    },
  );
}

try {
  await main();
} catch (err) {
  log(
    'fail',
    'Test runner',
    `${err?.name ?? 'Error'}${
      err?.code ? ` (${err.code})` : ''
    }`,
  );
} finally {
  await Promise.allSettled(
    [db?.end(), audit?.end()].filter(Boolean),
  );

  console.log(
    '\n=========================================================',
  );

  console.log(
    `SUMMARY: ${state.pass} PASS | ` +
      `${state.fail} FAIL | ` +
      `${state.skip} SKIP | ` +
      `${state.warn} WARN`,
  );

  console.log(
    '=========================================================\n',
  );

  if (state.fail) {
    process.exitCode = 1;
  }
}
