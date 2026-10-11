import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const directory = new URL('../../../supabase/migrations/', import.meta.url);
const names = readdirSync(directory).filter((name) => name.endsWith('_auth02_trusted_session_admission.sql'));
const sql = names.length === 1 ? readFileSync(new URL(names[0], directory), 'utf8') : '';

describe('AUTH-LOOKUP-001 authoritative session accessor migration', () => {
  it('provides the accessor required by session validation and revocation without managed Auth DDL', () => {
    const accessors = readdirSync(directory).filter((name) => name.endsWith('_auth02_session_lookup.sql'));
    expect(accessors).toHaveLength(1);
    const accessor = readFileSync(new URL(accessors[0], directory), 'utf8');
    expect(accessor).toContain('public.auth02_session_lookup(session_key uuid)');
    expect(accessor).toContain('RETURNS TABLE (auth_user_id uuid, not_after timestamptz)');
    expect(accessor).toContain('SECURITY DEFINER');
    expect(accessor).toContain('SET search_path = pg_catalog');
    expect(accessor).toContain('OWNER TO postgres');
    expect(accessor).toContain('TO tnm_backend');
    expect(accessor).not.toMatch(/(?:ALTER TABLE|CREATE POLICY|GRANT[^;]*ON) auth\./);
  });
});

describe('AUTH-02 prepared SQL contract (not live hook verification)', () => {
  it('keeps the hook invoker-only with pinned paths and exclusively trusted execution', () => {
    expect(names).toHaveLength(1);
    expect(sql).toContain('SECURITY INVOKER');
    expect(sql).not.toContain('SECURITY DEFINER');
    expect(sql).toContain('SET search_path = pg_catalog');
    expect(sql).toContain("current_user <> 'supabase_auth_admin'");
    expect(sql).toContain('FROM PUBLIC, anon, authenticated, service_role');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.auth02_session_admission(jsonb) TO supabase_auth_admin');
  });

  it('derives ownership from trusted Auth context and auth.sessions, never client metadata or iat', () => {
    expect(sql).toContain("owner_id := (event->>'user_id')::uuid");
    expect(sql).toContain("session_key := (event->'claims'->>'session_id')::uuid");
    expect(sql).toContain('s.id = session_key AND s.user_id = owner_id');
    expect(sql).not.toContain("->'user_metadata'");
    expect(sql).not.toContain("->>'iat'");
    expect(sql).not.toMatch(/(?:UPDATE|DELETE FROM|ALTER TABLE) auth\./);
  });

  it('serializes admission through global SHARE then owner UPDATE locks', () => {
    const global = sql.indexOf('WHERE id = 1 FOR SHARE');
    const owner = sql.indexOf('WHERE auth_user_id = owner_id FOR UPDATE');
    expect(global).toBeGreaterThan(0);
    expect(owner).toBeGreaterThan(global);
    expect(sql.indexOf('SELECT * INTO binding')).toBeGreaterThan(owner);
  });

  it('never refreshes or overwrites an existing immutable admission/tombstone', () => {
    expect(sql).toContain('binding.revoked_at IS NOT NULL');
    expect(sql).toContain('binding.admission_generation < owner_barrier');
    expect(sql).toContain("IF method NOT IN ('password', 'oauth', 'otp', 'recovery', 'invite', 'sso/saml', 'magiclink', 'email/signup')");
    expect(sql).not.toMatch(/UPDATE public\.app_session_bindings/);
    expect(sql).not.toMatch(/ON CONFLICT[^;]*DO UPDATE/);
  });

  it('uses policies scoped to the Auth role and does not grant counter/tombstone writes', () => {
    expect(sql).toContain('GRANT UPDATE (updated_at)');
    expect(sql).not.toMatch(/GRANT UPDATE \((?:generation|min_generation|revoked_at|admission_generation)\)/);
    for (const policy of sql.matchAll(/CREATE POLICY[^;]+;/g)) expect(policy[0]).toContain('TO supabase_auth_admin');
    expect(sql).not.toMatch(/GRANT[^;]+TO (?:PUBLIC|anon|authenticated|service_role)\b/);
    expect(sql).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER ROLE)\b/);
  });
});

// Operator supplies a disposable, already-migrated DB and an existing test-only Supabase user.
// No production URL, migration execution, automatic Auth configuration or auth.users writes.
const url = process.env.AUTH02_TEST_DATABASE_URL;
const owner = process.env.AUTH02_TEST_AUTH_USER_ID;
const enabled = process.env.AUTH02_PERSISTENCE_DB_TESTS === '1' && Boolean(url);

describe.runIf(enabled)('AUTH-02 real PostgreSQL hook/RLS tests (opt-in only)', () => {
  let pool: Pool;
  beforeAll(async () => {
    if (!url || !owner || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner)) {
      throw new Error('Disposable AUTH02_TEST_DATABASE_URL and AUTH02_TEST_AUTH_USER_ID required');
    }
    const target = new URL(url);
    if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !target.pathname.toLowerCase().includes('test')) {
      throw new Error('AUTH-02 tests only allow a loopback database with test in its name');
    }
    pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
    const result = await pool.query("SELECT to_regprocedure('public.auth02_session_admission(jsonb)') AS hook");
    expect(result.rows[0].hook).not.toBeNull();
    const user = await pool.query('SELECT id FROM auth.users WHERE id = $1', [owner]);
    expect(user.rowCount).toBe(1);
  });
  afterAll(async () => { if (pool) await pool.end(); });

  async function probe(action: (client: PoolClient, sessionId: string) => Promise<void>) {
    const client = await pool.connect();
    const sessionId = randomUUID();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES ($1, $2, now(), now())', [sessionId, owner]);
      await action(client, sessionId);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  async function hook(client: PoolClient, sessionId: string, method = 'password', userId = owner) {
    await client.query('SET LOCAL ROLE supabase_auth_admin');
    try {
      const result = await client.query('SELECT public.auth02_session_admission($1::jsonb) AS result', [JSON.stringify({
        user_id: userId, authentication_method: method,
        claims: { sub: userId, session_id: sessionId, role: 'authenticated' },
      })]);
      return result.rows[0].result;
    } finally {
      await client.query('RESET ROLE');
    }
  }

  it('admits password login, preserves one binding through repeated refresh under the actual Auth role', async () => {
    await probe(async (client, sessionId) => {
      expect((await hook(client, sessionId)).claims.session_id).toBe(sessionId);
      const first = await client.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [sessionId]);
      expect((await hook(client, sessionId, 'token_refresh')).claims.session_id).toBe(sessionId);
      expect((await hook(client, sessionId, 'token_refresh')).claims.session_id).toBe(sessionId);
      const repeated = await client.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [sessionId]);
      expect(repeated.rows).toEqual(first.rows);
    });
  });

  it.each(['token_refresh', 'totp', 'email_change', 'oauth_provider/authorization_code'])('does not admit an unknown session for %s', async (method) => {
    await probe(async (client, sessionId) => {
      expect((await hook(client, sessionId, method)).error.http_code).toBe(401);
      expect((await client.query('SELECT session_id FROM public.app_session_bindings WHERE session_id = $1', [sessionId])).rowCount).toBe(0);
    });
  });

  it('denies an incorrect session owner without inserting a binding', async () => {
    await probe(async (client, sessionId) => {
      expect((await hook(client, sessionId, 'password', randomUUID())).error.http_code).toBe(401);
      expect((await client.query('SELECT session_id FROM public.app_session_bindings WHERE session_id = $1', [sessionId])).rowCount).toBe(0);
    });
  });

  it('revocation survives password and refresh attempts on the same binding', async () => {
    await probe(async (client, sessionId) => {
      await hook(client, sessionId);
      await client.query('UPDATE public.app_session_bindings SET revoked_at = clock_timestamp() WHERE session_id = $1', [sessionId]);
      const revoked = await client.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [sessionId]);
      expect((await hook(client, sessionId, 'password')).error.http_code).toBe(401);
      expect((await hook(client, sessionId, 'token_refresh')).error.http_code).toBe(401);
      expect((await client.query('SELECT * FROM public.app_session_bindings WHERE session_id = $1', [sessionId])).rows).toEqual(revoked.rows);
    });
  });

  it('revoke-all barrier denies old refresh and admits a later fresh ID at the current generation', async () => {
    await probe(async (client, sessionId) => {
      await hook(client, sessionId);
      const generation = await client.query('UPDATE public.app_session_generation SET generation = generation + 1 WHERE id = 1 RETURNING generation');
      await client.query('UPDATE public.app_session_user_barriers SET min_generation = $2 WHERE auth_user_id = $1', [owner, generation.rows[0].generation]);
      expect((await hook(client, sessionId, 'token_refresh')).error.http_code).toBe(401);
      const freshId = randomUUID();
      await client.query('INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES ($1, $2, now(), now())', [freshId, owner]);
      expect((await hook(client, freshId)).claims.session_id).toBe(freshId);
      const binding = await client.query('SELECT admission_generation FROM public.app_session_bindings WHERE session_id = $1', [freshId]);
      expect(binding.rows[0].admission_generation).toBe(generation.rows[0].generation);
    });
  });

  it('clients cannot execute admission or directly read/alter the registry', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const result = await pool.query("SELECT has_function_privilege($1, 'public.auth02_session_admission(jsonb)', 'EXECUTE') AS allowed", [role]);
      expect(result.rows[0].allowed).toBe(false);
      const writes = await pool.query("SELECT has_table_privilege($1, 'public.app_session_bindings', 'INSERT, UPDATE, DELETE, TRUNCATE') AS allowed", [role]);
      expect(writes.rows[0].allowed).toBe(false);
    }
  });
});
