import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The first suite only reads source files; the live suite requires both explicit opt-in variables.
// shortcut: SQL assertions cannot prove trigger/RLS behavior, run authorized PostgreSQL integration before activation.
const migrations = new URL('../../../supabase/migrations/', import.meta.url);
const migrationNames = readdirSync(migrations).filter((name) =>
  /^\d+_auth01_session_revocation\.sql$/.test(name),
);
const rawSql = migrationNames.length === 1
  ? readFileSync(new URL(migrationNames[0], migrations), 'utf8')
  : '';
const sql = rawSql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const tables = [
  'app_session_generation',
  'app_session_user_barriers',
  'app_session_bindings',
  'app_session_revoke_all_operations',
] as const;

function table(name: typeof tables[number]) {
  const match = sql.match(new RegExp(`create table public\\.${name} \\(([\\s\\S]*?)\\);`));
  expect(match, `missing SQL table ${name}`).not.toBeNull();
  return match![1];
}

function model(name: typeof tables[number]) {
  const match = schema.match(new RegExp(`model ${name} \\{([\\s\\S]*?)\\n\\}`));
  expect(match, `missing Prisma model ${name}`).not.toBeNull();
  return match![1];
}

function guardBranch(name: typeof tables[number]) {
  const match = sql.match(new RegExp(`(?:if|elsif) tg_table_name = '${name}' then ([\\s\\S]*?)(?= elsif tg_table_name| else raise)`));
  expect(match, `missing guard branch for ${name}`).not.toBeNull();
  return match![1];
}

describe('AUTH-01 persistence (STATIC SQL/Prisma contracts; PostgreSQL integration NOT RUN)', () => {
  it('has exactly one additive migration with only the four public registry tables', () => {
    expect(migrationNames).toHaveLength(1);
    expect(sql).toMatch(/^begin;/);
    expect(sql).toMatch(/commit;$/);
    const createdTables = [...sql.matchAll(/create\s+table\s+(\S+)\s*\(/g)].map((match) => match[1]);
    expect(createdTables.sort()).toEqual(tables.map((name) => `public.${name}`).sort());
    expect(sql).not.toMatch(/\bauth\s*\./);
    expect(sql).not.toMatch(/(?:^|;\s*)(?:drop|truncate|delete\s+from)\s/);
    expect(sql).not.toMatch(/\bcreate\s+(?:or\s+replace\s+)?(?:schema|type|extension|view)\b/);
    const alteredTables = [...sql.matchAll(/alter\s+table\s+(\S+)/g)].map((match) => match[1]);
    expect([...new Set(alteredTables)].sort()).toEqual(tables.map((name) => `public.${name}`).sort());
  });

  it('seeds the singleton at zero and rejects additional identity or negative generation', () => {
    const definition = table('app_session_generation');
    expect(definition).toContain('id smallint not null');
    expect(definition).toContain('primary key (id)');
    expect(definition).toContain('check (id = 1)');
    expect(definition).toContain('generation bigint not null default 0');
    expect(definition).toContain('check (generation >= 0)');
    expect(sql).toContain('insert into public.app_session_generation (id, generation) values (1, 0);');
    expect([...sql.matchAll(/insert into\s/g)]).toHaveLength(1);
  });

  it('allows a nullable-generation tombstone but rejects an unadmitted unrevoked binding', () => {
    const definition = table('app_session_bindings');
    expect(definition).toMatch(/(?:^|, )admission_generation bigint,/);
    expect(definition).toContain('check (admission_generation is null or admission_generation >= 0)');
    expect(definition).toContain('check (admission_generation is not null or revoked_at is not null)');
    expect(definition).toContain('primary key (session_id)');
    expect(model('app_session_bindings')).toMatch(/admission_generation\s+BigInt\?/);
    expect(model('app_session_bindings')).toMatch(/revoked_at\s+DateTime\?\s+@db.Timestamptz\(6\)/);
  });

  it('bounds owner counters and keys receipts by owner and operation for durable idempotency', () => {
    expect(table('app_session_user_barriers')).toContain('min_generation bigint not null default 0');
    expect(table('app_session_user_barriers')).toContain('check (min_generation >= 0)');
    const receipt = table('app_session_revoke_all_operations');
    expect(receipt).toContain('resulting_generation bigint not null');
    expect(receipt).toContain('check (resulting_generation > 0)');
    expect(receipt).toContain('primary key (auth_user_id, operation_id)');
    expect(model('app_session_revoke_all_operations')).toContain('@@id([auth_user_id, operation_id], map: "app_session_revoke_all_operations_pkey")');
  });

  it('rejects deletion and truncation before entering a row-specific guard', () => {
    expect(sql).toMatch(/if tg_op in \('delete', 'truncate'\) then raise exception [^;]+using errcode = '55000'; end if; if tg_table_name/);
    expect(sql).toContain("else raise exception 'unexpected auth-01 trigger target' using errcode = '55000';");
  });

  it('guards immutable identities and monotonically increasing global and owner counters', () => {
    expect(guardBranch('app_session_generation')).toMatch(/if new.id is distinct from old.id or new.generation < old.generation then raise exception [^;]+using errcode = '23514';/);
    expect(guardBranch('app_session_user_barriers')).toMatch(/if new.auth_user_id is distinct from old.auth_user_id or new.min_generation < old.min_generation then raise exception [^;]+using errcode = '23514';/);
  });

  it('locks binding identity, admission, creation time and committed revocation markers', () => {
    const branch = guardBranch('app_session_bindings');
    for (const field of ['session_id', 'auth_user_id', 'admission_generation', 'created_at']) {
      expect(branch).toContain(`new.${field} is distinct from old.${field}`);
    }
    expect(branch).toContain('(old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then raise exception');
    expect(branch).toContain("using errcode = '23514';");
    expect(branch).not.toContain('return');
    expect(guardBranch('app_session_revoke_all_operations')).toMatch(/^raise exception [^;]+using errcode = '23514';/);
  });

  it.each(tables)('installs UPDATE/DELETE row guards and a statement TRUNCATE guard on %s', (name) => {
    expect(sql).toContain(`create trigger ${name}_immutable before update or delete on public.${name} for each row execute function public.auth01_guard_session_persistence();`);
    expect(sql).toContain(`create trigger ${name}_no_truncate before truncate on public.${name} for each statement execute function public.auth01_guard_session_persistence();`);
  });

  it('has exactly eight guards and keeps the trigger function unprivileged with a fixed search path', () => {
    expect([...sql.matchAll(/\bcreate trigger\b/g)]).toHaveLength(8);
    expect([...sql.matchAll(/\bcreate function\b/g)]).toHaveLength(1);
    expect(sql).toContain('create function public.auth01_guard_session_persistence() returns trigger language plpgsql security invoker set search_path = pg_catalog');
    expect(sql).not.toContain('security definer');
  });

  it.each(tables)('enables and forces RLS on %s', (name) => {
    expect(sql).toContain(`alter table public.${name} enable row level security;`);
    expect(sql).toContain(`alter table public.${name} force row level security;`);
    expect(model(name)).toContain('@@schema("public")');
  });

  it('revokes client/function access and grants no guessed runtime role or Auth hook', () => {
    expect(sql).toContain(`revoke all on table ${tables.map((name) => `public.${name}`).join(', ')} from public, anon, authenticated, service_role, supabase_auth_admin;`);
    expect(sql).toContain('revoke all on function public.auth01_guard_session_persistence() from public, anon, authenticated, service_role, supabase_auth_admin;');
    expect(sql).not.toMatch(/\bgrant\b|\bcreate policy\b|\balter default privileges\b/);
    expect(sql).not.toMatch(/custom_access_token|\bon auth\./);
    expect(rawSql).toContain('Runtime role is UNKNOWN');
    expect(rawSql).toContain('Auth hook is intentionally omitted');
  });

  it('keeps SQL and Prisma foreign-key names/actions and lookup-index columns in parity', () => {
    for (const name of ['app_session_bindings', 'app_session_revoke_all_operations'] as const) {
      const foreignKey = `${name}_auth_user_id_fkey`;
      expect(table(name)).toContain(`constraint ${foreignKey} foreign key (auth_user_id) references public.app_session_user_barriers (auth_user_id) on delete restrict on update no action`);
      expect(model(name)).toContain(`@relation(fields: [auth_user_id], references: [auth_user_id], onDelete: Restrict, onUpdate: NoAction, map: "${foreignKey}")`);
    }
    expect(sql).toContain('create index app_session_bindings_owner_generation_idx on public.app_session_bindings (auth_user_id, admission_generation);');
    expect(model('app_session_bindings')).toContain('@@index([auth_user_id, admission_generation], map: "app_session_bindings_owner_generation_idx")');
    const sqlNames = [...sql.matchAll(/constraint\s+(\w+)\s+(?:primary key|foreign key)/g), ...sql.matchAll(/create index\s+(\w+)/g)].map((match) => match[1]).sort();
    const prismaNames = tables.flatMap((name) => [...model(name).matchAll(/map: "([^"]+)"/g)].map((match) => match[1])).sort();
    expect(prismaNames).toEqual(sqlNames);
    expect(sql).not.toMatch(/\bon delete cascade\b|\breferences auth\./);
  });
});

// NOT RUN by default. Only use a dedicated disposable DB already migrated by its operator.
// Committed security fixtures remain intentionally: deleting tombstones/receipts would defeat the contract.
const integrationUrl = process.env.AUTH01_TEST_DATABASE_URL;
const integrationEnabled = process.env.AUTH01_PERSISTENCE_DB_TESTS === '1' && Boolean(integrationUrl);

describe.runIf(integrationEnabled)('AUTH-01 LIVE PostgreSQL integration (NOT RUN without explicit opt-in)', () => {
  let pool: Pool;
  let prisma: import('../src/prisma/prisma.service.js').PrismaService;
  let service: import('../src/auth/session-revocation.service.js').SessionRevocationService;
  let ConfigService: typeof import('@nestjs/config').ConfigService;
  let PrismaService: typeof import('../src/prisma/prisma.service.js').PrismaService;
  let SessionRevocationService: typeof import('../src/auth/session-revocation.service.js').SessionRevocationService;

  beforeAll(async () => {
    if (!integrationUrl) throw new Error('AUTH01_TEST_DATABASE_URL must name an authorized disposable migrated DB');
    const target = new URL(integrationUrl);
    if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
      !target.pathname.toLowerCase().includes('test')) {
      throw new Error('AUTH-01 tests require a loopback disposable database with test in its name');
    }
    ({ ConfigService } = await import('@nestjs/config'));
    ({ PrismaService } = await import('../src/prisma/prisma.service.js'));
    ({ SessionRevocationService } = await import('../src/auth/session-revocation.service.js'));
    pool = new Pool({ connectionString: integrationUrl, connectionTimeoutMillis: 5000 });
    prisma = new PrismaService(new ConfigService({ DATABASE_URL: integrationUrl }));
    await prisma.$connect();
    service = new SessionRevocationService(prisma);
  }, 20000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    if (pool) await pool.end();
  });

  async function fixture() {
    const identity = { authUserId: randomUUID(), sessionId: randomUUID() };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ generation: string }>('SELECT generation FROM public.app_session_generation WHERE id = 1 FOR UPDATE');
      if (!rows[0]) throw new Error('Operator must apply the AUTH-01 migration before this suite');
      await client.query('INSERT INTO public.app_session_user_barriers (auth_user_id) VALUES ($1)', [identity.authUserId]);
      await client.query('INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation) VALUES ($1, $2, $3)', [identity.sessionId, identity.authUserId, rows[0].generation]);
      await client.query('COMMIT');
      return { identity, generation: BigInt(rows[0].generation) };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function rollbackProbe(probe: (client: PoolClient) => Promise<void>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await probe(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  // Test-only admission models the reviewed lock protocol; it is not an Auth hook or API.
  async function admitFixture(identity: { authUserId: string; sessionId: string }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ generation: string }>(
        'SELECT generation FROM public.app_session_generation WHERE id = 1 FOR SHARE',
      );
      await client.query('INSERT INTO public.app_session_user_barriers (auth_user_id) VALUES ($1) ON CONFLICT DO NOTHING', [identity.authUserId]);
      await client.query('SELECT min_generation FROM public.app_session_user_barriers WHERE auth_user_id = $1 FOR UPDATE', [identity.authUserId]);
      await client.query('INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation) VALUES ($1, $2, $3)', [identity.sessionId, identity.authUserId, rows[0].generation]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  it('revoke-one preserves another device and another owner across a fresh service connection', async () => {
    const { identity } = await fixture();
    const second = { ...identity, sessionId: randomUUID() };
    const { identity: foreign } = await fixture();
    await admitFixture(second);
    await service.revokeSession(identity);
    await expect(service.assertNotRevoked(identity)).rejects.toMatchObject({ status: 401 });
    await expect(service.assertNotRevoked(second)).resolves.toBeUndefined();
    await expect(service.assertNotRevoked(foreign)).resolves.toBeUndefined();
    await expect(service.revokeSession({ ...second, authUserId: foreign.authUserId })).rejects.toMatchObject({ status: 401 });
    await expect(service.assertNotRevoked(second)).resolves.toBeUndefined();
  }, 20000);

  it('serializes different revoke-all operations without losing either durable receipt', async () => {
    const { identity, generation } = await fixture();
    const operations = [randomUUID(), randomUUID()];
    const results = await Promise.all(operations.map((operation) => service.revokeAllSessions(identity, operation)));
    expect(results.map((result) => result.generation).sort((a, b) => a < b ? -1 : a > b ? 1 : 0))
      .toEqual([generation + 1n, generation + 2n]);
    for (let index = 0; index < operations.length; index++) {
      expect(await service.revokeAllSessions(identity, operations[index])).toEqual(results[index]);
    }
    const fresh = { ...identity, sessionId: randomUUID() };
    await admitFixture(fresh);
    await expect(service.assertNotRevoked(fresh)).resolves.toBeUndefined();
    await service.revokeAllSessions(identity, operations[0]);
    await expect(service.assertNotRevoked(fresh)).resolves.toBeUndefined();
  }, 20000);

  it('concurrent revoke-one and revoke-all preserve the source tombstone and allow only later admission', async () => {
    const { identity } = await fixture();
    const [single] = await Promise.all([
      service.revokeSession(identity), service.revokeAllSessions(identity, randomUUID()),
    ]);
    expect(await service.revokeSession(identity)).toEqual(single);
    await expect(service.assertNotRevoked(identity)).rejects.toMatchObject({ status: 401 });
    const fresh = { ...identity, sessionId: randomUUID() };
    await admitFixture(fresh);
    await expect(service.assertNotRevoked(fresh)).resolves.toBeUndefined();
    await service.revokeSession(identity);
    await expect(service.assertNotRevoked(fresh)).resolves.toBeUndefined();
  }, 20000);

  it('admission ordered before a waiting revoke-all is invalidated; admission after commit survives', async () => {
    const { identity } = await fixture();
    const admitted = { ...identity, sessionId: randomUUID() };
    const client = await pool.connect();
    let revocation: ReturnType<typeof service.revokeAllSessions> | undefined;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ generation: string }>('SELECT generation FROM public.app_session_generation WHERE id = 1 FOR SHARE');
      await client.query('SELECT min_generation FROM public.app_session_user_barriers WHERE auth_user_id = $1 FOR UPDATE', [identity.authUserId]);
      await client.query('INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation) VALUES ($1, $2, $3)', [admitted.sessionId, admitted.authUserId, rows[0].generation]);
      revocation = service.revokeAllSessions(identity, randomUUID());
      await client.query('COMMIT');
      await revocation;
    } finally {
      await client.query('ROLLBACK');
      client.release();
      if (revocation) await revocation;
    }
    await expect(service.assertNotRevoked(admitted)).rejects.toMatchObject({ status: 401 });
    const fresh = { ...identity, sessionId: randomUUID() };
    await admitFixture(fresh);
    await expect(service.assertNotRevoked(fresh)).resolves.toBeUndefined();
  }, 20000);

  it('an authorization read after revocation commit denies while an earlier completed check is not retroactively cancelled', async () => {
    const { identity } = await fixture();
    await expect(service.assertNotRevoked(identity)).resolves.toBeUndefined();
    await service.revokeSession(identity);
    await expect(service.assertNotRevoked(identity)).rejects.toMatchObject({ status: 401 });
  }, 20000);

  async function rejectsSql(client: PoolClient, text: string, values: unknown[], code: string) {
    await client.query('SAVEPOINT rejected_write');
    try {
      await expect(client.query(text, values)).rejects.toMatchObject({ code });
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT rejected_write');
    }
  }

  it('commits revocation, preserves it on a new connection and retries after the upstream session is absent', async () => {
    const { identity } = await fixture();
    const upstream = await pool.query('SELECT id FROM auth.sessions WHERE id = $1', [identity.sessionId]);
    expect(upstream.rowCount).toBe(0);
    const first = await service.revokeSession(identity);
    const freshPrisma = new PrismaService(new ConfigService({ DATABASE_URL: integrationUrl }));
    try {
      await freshPrisma.$connect();
      const freshService = new SessionRevocationService(freshPrisma);
      await expect(freshService.assertNotRevoked(identity)).rejects.toMatchObject({ status: 401 });
      expect(await freshService.revokeSession(identity)).toEqual(first);
    } finally {
      await freshPrisma.$disconnect();
    }
  }, 20000);

  it('serializes simultaneous single-session retries without changing the committed marker', async () => {
    const { identity } = await fixture();
    const results = await Promise.all([service.revokeSession(identity), service.revokeSession(identity)]);
    expect(results[0]).toEqual(results[1]);
    const { rows } = await pool.query<{ revoked_at: Date }>('SELECT revoked_at FROM public.app_session_bindings WHERE session_id = $1', [identity.sessionId]);
    expect(rows[0].revoked_at).toEqual(results[0].revokedAt);
  }, 20000);

  it('commits exactly one generation and receipt for concurrent revoke-all calls with the same operation ID', async () => {
    const { identity, generation } = await fixture();
    const operationId = randomUUID();
    const results = await Promise.all([service.revokeAllSessions(identity, operationId), service.revokeAllSessions(identity, operationId)]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0].generation).toBe(generation + 1n);
    const { rows } = await pool.query<{ generation: string; min_generation: string; receipt_count: string }>(
      `SELECT g.generation, u.min_generation,
        (SELECT count(*) FROM public.app_session_revoke_all_operations WHERE auth_user_id = $1 AND operation_id = $2) AS receipt_count
       FROM public.app_session_generation g CROSS JOIN public.app_session_user_barriers u
       WHERE g.id = 1 AND u.auth_user_id = $1`, [identity.authUserId, operationId],
    );
    expect(BigInt(rows[0].generation)).toBe(generation + 1n);
    expect(BigInt(rows[0].min_generation)).toBe(generation + 1n);
    expect(rows[0].receipt_count).toBe('1');
    await expect(service.assertNotRevoked(identity)).rejects.toMatchObject({ status: 401 });
  }, 20000);

  it('retries an old receipt without invalidating a session admitted after a newer revoke-all', async () => {
    const { identity } = await fixture();
    const operationId = randomUUID();
    const first = await service.revokeAllSessions(identity, operationId);
    const second = await service.revokeAllSessions(identity, randomUUID());
    const laterIdentity = { ...identity, sessionId: randomUUID() };
    await pool.query('INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation) VALUES ($1, $2, $3)', [laterIdentity.sessionId, laterIdentity.authUserId, second.generation.toString()]);
    expect(await service.revokeAllSessions(identity, operationId)).toEqual(first);
    await expect(service.assertNotRevoked(laterIdentity)).resolves.toBeUndefined();
    const { rows } = await pool.query<{ min_generation: string }>('SELECT min_generation FROM public.app_session_user_barriers WHERE auth_user_id = $1', [identity.authUserId]);
    expect(BigInt(rows[0].min_generation)).toBe(second.generation);
  }, 20000);

  it('enforces monotonic counters, immutable bindings/receipts, DELETE and statement TRUNCATE guards', async () => {
    const { identity } = await fixture();
    const operationId = randomUUID();
    await service.revokeAllSessions(identity, operationId);
    await service.revokeSession(identity);
    await rollbackProbe(async (client) => {
      await rejectsSql(client, 'UPDATE public.app_session_generation SET generation = generation - 1 WHERE id = 1', [], '23514');
      await rejectsSql(client, 'UPDATE public.app_session_user_barriers SET min_generation = min_generation - 1 WHERE auth_user_id = $1', [identity.authUserId], '23514');
      for (const assignment of ['session_id = gen_random_uuid()', 'auth_user_id = gen_random_uuid()', 'admission_generation = admission_generation + 1', "created_at = created_at + interval '1 second'", 'revoked_at = NULL', "revoked_at = revoked_at + interval '1 second'"]) {
        await rejectsSql(client, `UPDATE public.app_session_bindings SET ${assignment} WHERE session_id = $1`, [identity.sessionId], '23514');
      }
      await rejectsSql(client, 'UPDATE public.app_session_revoke_all_operations SET resulting_generation = resulting_generation + 1 WHERE auth_user_id = $1 AND operation_id = $2', [identity.authUserId, operationId], '23514');
      const deletions = [
        ['app_session_generation', 'id = 1', []],
        ['app_session_user_barriers', 'auth_user_id = $1', [identity.authUserId]],
        ['app_session_bindings', 'session_id = $1', [identity.sessionId]],
        ['app_session_revoke_all_operations', 'auth_user_id = $1', [identity.authUserId]],
      ] as const;
      for (const [name, where, values] of deletions) {
        await rejectsSql(client, `DELETE FROM public.${name} WHERE ${where}`, [...values], '55000');
        await rejectsSql(client, `TRUNCATE public.${name} CASCADE`, [], '55000');
      }
    });
  }, 20000);

  it('rejects invalid counter/admission data and duplicate operation identities in PostgreSQL', async () => {
    const { identity } = await fixture();
    const operationId = randomUUID();
    await service.revokeAllSessions(identity, operationId);
    await rollbackProbe(async (client) => {
      await rejectsSql(client, 'INSERT INTO public.app_session_generation (id, generation) VALUES (2, 0)', [], '23514');
      await rejectsSql(client, 'INSERT INTO public.app_session_user_barriers (auth_user_id, min_generation) VALUES ($1, -1)', [randomUUID()], '23514');
      await rejectsSql(client, 'INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation) VALUES ($1, $2, NULL)', [randomUUID(), identity.authUserId], '23514');
      await rejectsSql(client, 'INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation) VALUES ($1, $2, -1)', [randomUUID(), identity.authUserId], '23514');
      await rejectsSql(client, 'INSERT INTO public.app_session_revoke_all_operations (auth_user_id, operation_id, resulting_generation) VALUES ($1, $2, 0)', [identity.authUserId, randomUUID()], '23514');
      await rejectsSql(client, 'INSERT INTO public.app_session_revoke_all_operations (auth_user_id, operation_id, resulting_generation) VALUES ($1, $2, 1)', [identity.authUserId, operationId], '23505');
    });
  }, 20000);

  it('accepts a committed tombstone with nullable admission and keeps it revoked', async () => {
    const { identity } = await fixture();
    const tombstone = { ...identity, sessionId: randomUUID() };
    await pool.query('INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation, revoked_at) VALUES ($1, $2, NULL, clock_timestamp())', [tombstone.sessionId, tombstone.authUserId]);
    await expect(service.assertNotRevoked(tombstone)).rejects.toMatchObject({ status: 401 });
    const first = await service.revokeSession(tombstone);
    expect(await service.revokeSession(tombstone)).toEqual(first);
  }, 20000);

  it('observes FORCE RLS and denied client table/function privileges on the installed migration', async () => {
    const { rows } = await pool.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      'SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = ANY($1::regclass[])', [tables.map((name) => `public.${name}`)],
    );
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    for (const role of ['anon', 'authenticated']) {
      for (const name of tables) {
        const result = await pool.query<{ allowed: boolean }>("SELECT has_table_privilege($1, $2, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') AS allowed", [role, `public.${name}`]);
        expect(result.rows[0].allowed).toBe(false);
      }
      const result = await pool.query<{ allowed: boolean }>("SELECT has_function_privilege($1, 'public.auth01_guard_session_persistence()', 'EXECUTE') AS allowed", [role]);
      expect(result.rows[0].allowed).toBe(false);
    }
  }, 20000);
});
