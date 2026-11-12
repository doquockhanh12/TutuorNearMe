import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  AccountSessionService,
  type AccountSessionResult,
} from './account-session.service.js';
import { hashAccountPassword } from './account-password.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const migration = readFileSync(
  new URL(
    '../../../../supabase/migrations/20261111105513_auth_v5_account_identity_credentials_sessions.sql',
    import.meta.url,
  ),
  'utf8',
);
const registry = readFileSync(
  new URL(
    '../../../../supabase/migrations/20261011055444_auth01_session_revocation.sql',
    import.meta.url,
  ),
  'utf8',
);
const uid = randomUUID(),
  oldLearner = randomUUID(),
  oldAdmin = randomUUID(),
  adminUid = randomUUID();
const fakeBcrypt = '$2b$04$' + 'a'.repeat(53);
const fakeScrypt =
  '$tnm$scrypt$v1$n=131072,r=8,p=1$' + 'A'.repeat(43) + '$' + 'A'.repeat(86);
let sequence = 0;
const digest = () => (++sequence).toString(16).padStart(64, '0');

describe('Auth V5 foundation on embedded PostgreSQL (not Cloud E2E)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,phone text,
        phone_confirmed_at timestamptz,encrypted_password text);
      CREATE TABLE auth.identities(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),provider text);
      CREATE TABLE public.users(id uuid PRIMARY KEY,auth_user_id uuid UNIQUE REFERENCES auth.users(id),
        role varchar(20) NOT NULL,status text NOT NULL DEFAULT 'active',email text,phone_e164 text);
      CREATE UNIQUE INDEX users_email_ci_uq ON public.users(lower(email));
      CREATE UNIQUE INDEX users_phone_uq ON public.users(phone_e164);
      CREATE TABLE public.audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_user_id uuid REFERENCES public.users(id),
        action text,entity_type text,entity_id uuid,created_at timestamptz DEFAULT now());
      CREATE TABLE public.user_identity_fingerprints(document_number_hash bytea PRIMARY KEY,user_id uuid REFERENCES public.users(id));
      CREATE TABLE public.user_identity_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES public.users(id),
        document_number_hash bytea,verification_status text DEFAULT 'pending');
      CREATE UNIQUE INDEX user_identity_documents_number_hash_uq ON public.user_identity_documents(document_number_hash)
        WHERE document_number_hash IS NOT NULL AND verification_status IN ('pending','verified');
      CREATE FUNCTION public.guard_identity_fingerprint_owner_v3() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
      CREATE TRIGGER fingerprint_guard BEFORE INSERT OR UPDATE ON public.user_identity_documents
        FOR EACH ROW EXECUTE FUNCTION public.guard_identity_fingerprint_owner_v3();`);
    await db.exec(registry);
    await db.query(
      `INSERT INTO auth.users(id,email,email_confirmed_at,encrypted_password) VALUES
      ($1,'existing@example.test',now(),$2),($3,'admin@example.test',now(),$2)`,
      [uid, fakeBcrypt, adminUid],
    );
    await db.query(
      `INSERT INTO public.users(id,auth_user_id,role,email) VALUES
      ($1,$2,'learner','existing@example.test'),($3,$4,'admin','admin@example.test')`,
      [oldLearner, uid, oldAdmin, adminUid],
    );
    await db.exec(migration);
  }, 60000);
  afterAll(async () => {
    await db?.close();
  });
  async function query<T = Record<string, unknown>>(
    sql: string,
    args: unknown[] = [],
  ) {
    return (await db.query<T>(sql, args)).rows;
  }
  async function rpc(name: string, args: unknown[]) {
    await db.exec('SET ROLE tnm_backend');
    try {
      return (
        await query<{ result: any }>(
          `SELECT tnm_private.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) AS result`,
          args,
        )
      )[0].result;
    } finally {
      await db.exec('RESET ROLE');
    }
  }
  async function account(role = 'learner', sharedUid?: string) {
    const owner = sharedUid ?? randomUUID(),
      id = randomUUID();
    if (!sharedUid)
      await db.query(
        `INSERT INTO auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at)
      VALUES($1,$2,now(),$3,now())`,
        [owner, `${owner}@example.test`, owner],
      );
    await db.query(
      'INSERT INTO public.users(id,auth_user_id,role) VALUES($1,$2,$3)',
      [id, owner, role],
    );
    await db.query(
      'INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',
      [id, fakeScrypt],
    );
    const grant = (
      await query<{ id: string }>(
        `INSERT INTO tnm_private.account_login_grants(account_id,method)
      VALUES($1,'email_password') RETURNING id`,
        [id],
      )
    )[0].id;
    return { id, uid: owner, grant };
  }
  async function open(a: Awaited<ReturnType<typeof account>>) {
    const session = randomUUID(),
      context = randomUUID(),
      refresh = digest();
    const result = await rpc('auth_v5_session_open', [
      a.id,
      a.grant,
      '1',
      '1',
      session,
      context,
      refresh,
      null,
    ]);
    return { ...result, refresh };
  }
  async function lookup(session: string) {
    await db.exec('SET ROLE tnm_backend');
    try {
      return await query(
        'SELECT * FROM tnm_private.auth_v5_session_lookup($1)',
        [session],
      );
    } finally {
      await db.exec('RESET ROLE');
    }
  }
  it('backfills existing account IDs, passwords and email grants; preserves legacy phone access', async () => {
    expect(
      await query(
        'SELECT account_id,legacy_phone_exempt FROM tnm_private.account_auth_state ORDER BY account_id',
      ),
    ).toEqual(
      [oldLearner, oldAdmin]
        .sort()
        .map((account_id) => ({ account_id, legacy_phone_exempt: true })),
    );
    await db.exec('SET ROLE tnm_backend');
    try {
      const rows = await query(
        `SELECT account_id,role,credential_revision FROM tnm_private.auth_v5_password_candidates('email_password','EXISTING@example.test')`,
      );
      expect(rows).toEqual([
        { account_id: oldLearner, role: 'learner', credential_revision: '1' },
      ]);
      expect(
        await query(
          `SELECT * FROM tnm_private.auth_v5_password_candidates('phone_password','existing@example.test')`,
        ),
      ).toEqual([]);
    } finally {
      await db.exec('RESET ROLE');
    }
  });
  it('allows at most one of each business role and preserves privileged identity exclusivity', async () => {
    const tutor = await account('tutor', uid);
    expect(tutor.uid).toBe(uid);
    await expect(
      db.query(
        `INSERT INTO public.users(id,auth_user_id,role) VALUES($1,$2,'tutor')`,
        [randomUUID(), uid],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    for (const [owner, role] of [
      [uid, 'admin'],
      [adminUid, 'learner'],
      [adminUid, 'super_admin'],
    ]) {
      await expect(
        db.query(
          'INSERT INTO public.users(id,auth_user_id,role) VALUES($1,$2,$3)',
          [randomUUID(), owner, role],
        ),
      ).rejects.toMatchObject({ code: '23514' });
    }
    await expect(
      db.query(`UPDATE public.users SET auth_user_id=$1 WHERE id=$2`, [
        randomUUID(),
        tutor.id,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });
  it('secondary contacts can duplicate another identity and never create a login grant', async () => {
    const a = await account();
    await db.query(
      `INSERT INTO tnm_private.account_secondary_contacts(account_id,kind,value)
      VALUES($1,'email','existing@example.test'),($1,'phone','0123456789')`,
      [a.id],
    );
    expect(
      await query(
        'SELECT method FROM tnm_private.account_login_grants WHERE account_id=$1',
        [a.id],
      ),
    ).toEqual([{ method: 'email_password' }]);
    await db.exec('SET ROLE tnm_backend');
    try {
      expect(
        await query(
          `SELECT account_id FROM tnm_private.auth_v5_password_candidates('email_password','existing@example.test')`,
        ),
      ).toEqual([{ account_id: oldLearner }]);
    } finally {
      await db.exec('RESET ROLE');
    }
  });
  it('requires confirmed primary phone for new accounts without inheriting old exemptions', async () => {
    const a = await account('tutor');
    await db.query(
      'UPDATE auth.users SET phone_confirmed_at=NULL WHERE id=$1',
      [a.uid],
    );
    await expect(open(a)).rejects.toMatchObject({ code: 'TA001' });
    expect(
      await query(
        'SELECT * FROM tnm_private.account_session_contexts WHERE account_id=$1',
        [a.id],
      ),
    ).toEqual([]);
  });
  it('keeps session account/method/grant/context immutable and ignores raw identity bindings', async () => {
    const a = await account(),
      session = await open(a);
    expect(await lookup(session.sessionId)).toMatchObject([
      {
        account_id: a.id,
        auth_user_id: a.uid,
        method: 'email_password',
        context_id: session.context,
      },
    ]);
    await expect(
      db.query(
        'UPDATE tnm_private.account_session_contexts SET account_id=$1,refresh_revision=refresh_revision+1 WHERE session_id=$2',
        [oldLearner, session.sessionId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db.query(
        "UPDATE public.app_session_bindings SET session_kind='supabase_identity' WHERE session_id=$1",
        [session.sessionId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    const raw = randomUUID();
    await db.query(
      'INSERT INTO public.app_session_bindings(session_id,auth_user_id,admission_generation) VALUES($1,$2,0)',
      [raw, a.uid],
    );
    expect(await lookup(raw)).toEqual([]);
  });
  it('logout-all revokes only that account, is idempotent and cannot be reused by a newer session', async () => {
    const a = await account(),
      sibling = await account('tutor', a.uid);
    const one = await open(a),
      two = await open(a),
      other = await open(sibling),
      op = randomUUID();
    const result = await rpc('auth_v5_session_revoke', [
      a.id,
      one.sessionId,
      true,
      op,
    ]);
    expect(await lookup(one.sessionId)).toEqual([]);
    expect(await lookup(two.sessionId)).toEqual([]);
    expect(await lookup(other.sessionId)).toHaveLength(1);
    expect(
      await rpc('auth_v5_session_revoke', [a.id, one.sessionId, true, op]),
    ).toEqual(result);
    const newer = await open(a);
    await expect(
      rpc('auth_v5_session_revoke', [a.id, newer.sessionId, true, op]),
    ).rejects.toMatchObject({ code: 'TA409' });
    expect(await lookup(newer.sessionId)).toHaveLength(1);
    await expect(
      rpc('auth_v5_session_revoke', [
        sibling.id,
        newer.sessionId,
        true,
        randomUUID(),
      ]),
    ).rejects.toMatchObject({ code: 'TA001' });
  });
  it('grant revocation takes effect immediately and does not invalidate sibling role grants', async () => {
    const a = await account(),
      sibling = await account('tutor', a.uid);
    const session = await open(a),
      other = await open(sibling);
    await db.query(
      'UPDATE tnm_private.account_login_grants SET enabled=false,revision=revision+1 WHERE id=$1',
      [a.grant],
    );
    expect(await lookup(session.sessionId)).toEqual([]);
    expect(await lookup(other.sessionId)).toHaveLength(1);
    await expect(open(a)).rejects.toMatchObject({ code: 'TA001' });
  });
  it('account suspension and credential revisions are revalidated from live state', async () => {
    const a = await account(),
      session = await open(a);
    await db.query("UPDATE public.users SET status='suspended' WHERE id=$1", [
      a.id,
    ]);
    expect(await lookup(session.sessionId)).toEqual([]);
    await db.query("UPDATE public.users SET status='active' WHERE id=$1", [
      a.id,
    ]);
    await db.query(
      'UPDATE tnm_private.account_auth_state SET credential_revision=credential_revision+1 WHERE account_id=$1',
      [a.id],
    );
    expect(await lookup(session.sessionId)).toEqual([]);
    await expect(open(a)).rejects.toMatchObject({ code: 'TA001' });
  });
  it('refresh rotates exactly once and returns the same encrypted receipt for a lost response', async () => {
    const a = await account(),
      session = await open(a),
      op = randomUUID(),
      next = digest(),
      cipher = 'a'.repeat(80);
    expect(
      await rpc('auth_v5_session_refresh', [
        session.sessionId,
        op,
        session.refresh,
        next,
        cipher,
      ]),
    ).toEqual({ replayed: false, ciphertext: cipher });
    expect(
      await rpc('auth_v5_session_refresh', [
        session.sessionId,
        op,
        session.refresh,
        digest(),
        'b'.repeat(80),
      ]),
    ).toEqual({ replayed: true, ciphertext: cipher });
    await expect(
      rpc('auth_v5_session_refresh', [
        session.sessionId,
        randomUUID(),
        session.refresh,
        digest(),
        cipher,
      ]),
    ).rejects.toMatchObject({ code: 'TA409' });
    await expect(
      rpc('auth_v5_session_refresh', [
        session.sessionId,
        op,
        next,
        digest(),
        cipher,
      ]),
    ).rejects.toMatchObject({ code: 'TA409' });
    expect(
      await query(
        'SELECT refresh_revision FROM tnm_private.account_session_contexts WHERE session_id=$1',
        [session.sessionId],
      ),
    ).toEqual([{ refresh_revision: 1 }]);
  });
  it('rolls refresh back when receipt persistence fails', async () => {
    const a = await account(),
      session = await open(a);
    await expect(
      rpc('auth_v5_session_refresh', [
        session.sessionId,
        randomUUID(),
        session.refresh,
        digest(),
        'short',
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      await query(
        'SELECT refresh_hash,refresh_revision FROM tnm_private.account_session_contexts WHERE session_id=$1',
        [session.sessionId],
      ),
    ).toEqual([{ refresh_hash: session.refresh, refresh_revision: 0 }]);
  });
  it('password change revokes only its own account and cannot be repeated with a different payload', async () => {
    const a = await account(),
      sibling = await account('tutor', a.uid);
    const session = await open(a),
      other = await open(sibling),
      op = randomUUID(),
      payload = digest();
    expect(
      await rpc('auth_v5_password_change', [
        a.id,
        session.sessionId,
        '1',
        fakeScrypt,
        op,
        payload,
      ]),
    ).toEqual({ changed: true, accountId: a.id });
    expect(await lookup(session.sessionId)).toEqual([]);
    expect(await lookup(other.sessionId)).toHaveLength(1);
    expect(
      await rpc('auth_v5_password_change', [
        a.id,
        session.sessionId,
        '1',
        fakeScrypt,
        op,
        payload,
      ]),
    ).toEqual({ changed: true, accountId: a.id });
    await expect(
      rpc('auth_v5_password_change', [
        a.id,
        session.sessionId,
        '1',
        fakeScrypt,
        op,
        digest(),
      ]),
    ).rejects.toMatchObject({ code: 'TA409' });
    expect(
      await query(
        'SELECT credential_revision FROM tnm_private.account_auth_state WHERE account_id=$1',
        [sibling.id],
      ),
    ).toEqual([{ credential_revision: 1 }]);
  });
  it('does not accept a provider identity belonging to another UID or another provider', async () => {
    const a = await account(),
      b = await account(),
      identity = randomUUID();
    await db.query(
      "INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'google')",
      [identity, a.uid],
    );
    for (const [owner, method] of [
      [b.id, 'google'],
      [a.id, 'facebook'],
    ]) {
      await expect(
        db.query(
          'INSERT INTO tnm_private.account_login_grants(account_id,method,provider_identity_id) VALUES($1,$2,$3)',
          [owner, method, identity],
        ),
      ).rejects.toMatchObject({ code: '23514' });
    }
  });
  it('switch locks both accounts, revokes only source SID and rejects a stale credential revision', async () => {
    const a = await account(),
      sibling = await account('tutor', a.uid);
    const source = await open(a),
      otherDevice = await open(a),
      target = randomUUID();
    await expect(
      rpc('auth_v5_session_switch', [
        source.sessionId,
        sibling.id,
        sibling.grant,
        '2',
        '1',
        target,
        randomUUID(),
        digest(),
        null,
      ]),
    ).rejects.toMatchObject({ code: 'TA001' });
    expect(await lookup(source.sessionId)).toHaveLength(1);
    await rpc('auth_v5_session_switch', [
      source.sessionId,
      sibling.id,
      sibling.grant,
      '1',
      '1',
      target,
      randomUUID(),
      digest(),
      null,
    ]);
    expect(await lookup(source.sessionId)).toEqual([]);
    expect(await lookup(target)).toHaveLength(1);
    expect(await lookup(otherDevice.sessionId)).toHaveLength(1);
  });
  it('runs the password service against SQL RPCs: role-password isolation, context, refresh, switch and revocation', async () => {
    const a = await account(),
      sibling = await account('tutor', a.uid);
    const tutorPassword = 'Tutor riêng 123!',
      learnerPassword = 'Learner riêng 456!';
    await db.query(
      'UPDATE tnm_private.account_auth_state SET password_record=$1,credential_revision=credential_revision+1 WHERE account_id=$2',
      [await hashAccountPassword(learnerPassword), a.id],
    );
    await db.query(
      'UPDATE tnm_private.account_auth_state SET password_record=$1,credential_revision=credential_revision+1 WHERE account_id=$2',
      [await hashAccountPassword(tutorPassword), sibling.id],
    );
    const prisma = {
      $queryRaw: async (
        strings: TemplateStringsArray,
        ...values: unknown[]
      ) => {
        const statement = strings.reduce(
          (sql, part, index) =>
            sql + part + (index < values.length ? `$${index + 1}` : ''),
          '',
        );
        await db.exec('SET ROLE tnm_backend');
        try {
          return (await db.query(statement, values)).rows;
        } finally {
          await db.exec('RESET ROLE');
        }
      },
    } as unknown as PrismaService;
    const service = new AccountSessionService(
      prisma,
      new ConfigService({
        CSRF_HMAC_KEY: Buffer.alloc(32, 1).toString('base64url'),
      }),
    );
    const email = `${a.uid}@example.test`;
    await expect(
      service.login({ email, password: learnerPassword, role: 'tutor' }),
    ).rejects.toMatchObject({ status: 401 });
    const login = await service.login({ email, password: learnerPassword });
    expect(login.state).toBe('authenticated');
    const learner = login as AccountSessionResult;
    expect(learner.user.id).toBe(a.id);
    const verified = await service.authenticate(
      learner.tokens.accessToken,
      learner.context,
    );
    await expect(
      service.authenticate(learner.tokens.accessToken, {
        accountId: sibling.id,
        context: learner.context.context,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.switchAccount(verified, sibling.id, learnerPassword),
    ).rejects.toMatchObject({ status: 401 });
    const operation = randomUUID();
    const refreshed = await service.refresh(
      learner.tokens.refreshToken,
      operation,
      learner.context,
    );
    expect(refreshed.tokens.refreshToken).not.toBe(learner.tokens.refreshToken);
    expect(
      await service.refresh(
        learner.tokens.refreshToken,
        operation,
        learner.context,
      ),
    ).toEqual(refreshed);
    await expect(
      service.refresh(
        learner.tokens.refreshToken,
        randomUUID(),
        learner.context,
      ),
    ).rejects.toMatchObject({ status: 409 });
    const switched = await service.switchAccount(
      verified,
      sibling.id,
      tutorPassword,
    );
    expect(switched.user.id).toBe(sibling.id);
    await expect(
      service.authenticate(learner.tokens.accessToken, learner.context),
    ).rejects.toMatchObject({ status: 401 });
    const tutor = await service.authenticate(
      switched.tokens.accessToken,
      switched.context,
    );
    await service.revoke(tutor, true, randomUUID());
    await expect(
      service.authenticate(switched.tokens.accessToken, switched.context),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      service.authenticate('untrusted.raw.jwt'),
    ).rejects.toMatchObject({ status: 401 });
  }, 60000);
  it('allows independent sibling eKYC records with the same document but blocks another UID', async () => {
    const a = await account(),
      sibling = await account('tutor', a.uid),
      outsider = await account(),
      fingerprint = Buffer.alloc(32, 17);
    await db.query(
      'INSERT INTO public.user_identity_documents(user_id,document_number_hash) VALUES($1,$2)',
      [a.id, fingerprint],
    );
    await db.query(
      'INSERT INTO public.user_identity_documents(user_id,document_number_hash) VALUES($1,$2)',
      [sibling.id, fingerprint],
    );
    expect(
      await query(
        'SELECT verification_status FROM public.user_identity_documents WHERE document_number_hash=$1',
        [fingerprint],
      ),
    ).toEqual([
      { verification_status: 'pending' },
      { verification_status: 'pending' },
    ]);
    await expect(
      db.query(
        'INSERT INTO public.user_identity_documents(user_id,document_number_hash) VALUES($1,$2)',
        [outsider.id, fingerprint],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db.query(
        'INSERT INTO public.user_identity_documents(user_id,document_number_hash) VALUES($1,$2)',
        [a.id, fingerprint],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });
  it('does not allow credential rollback, grandfather promotion or deleting security history', async () => {
    const a = await account(),
      session = await open(a);
    await expect(
      db.query(
        'UPDATE tnm_private.account_auth_state SET credential_revision=0 WHERE account_id=$1',
        [a.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db.query(
        'UPDATE tnm_private.account_auth_state SET legacy_phone_exempt=true WHERE account_id=$1',
        [a.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db.query(
        'DELETE FROM tnm_private.account_session_contexts WHERE session_id=$1',
        [session.sessionId],
      ),
    ).rejects.toMatchObject({ code: '55000' });
    await expect(
      db.query('DELETE FROM tnm_private.account_login_grants WHERE id=$1', [
        a.grant,
      ]),
    ).rejects.toMatchObject({ code: '55000' });
  });
  it('denies runtime and browser direct access to private auth tables and public RPC exposure', async () => {
    const tables = await query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
      allowed: boolean;
    }>(
      `SELECT relname,relrowsecurity,relforcerowsecurity,has_table_privilege('tnm_backend',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS allowed
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='tnm_private' AND c.relkind='r'`,
    );
    expect(tables).toHaveLength(6);
    expect(
      tables.every(
        (t) => t.relrowsecurity && t.relforcerowsecurity && !t.allowed,
      ),
    ).toBe(true);
    for (const role of [
      'anon',
      'authenticated',
      'service_role',
      'supabase_auth_admin',
    ]) {
      expect(
        (
          await query<{ allowed: boolean }>(
            `SELECT has_function_privilege($1,'tnm_private.auth_v5_password_candidates(text,text)','EXECUTE') AS allowed`,
            [role],
          )
        )[0].allowed,
      ).toBe(false);
    }
    await db.exec('SET ROLE tnm_backend');
    try {
      await expect(
        db.query('SELECT * FROM tnm_private.account_auth_state'),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await db.exec('RESET ROLE');
    }
  });
  it('blocks Facebook/unknown signups before creating an Auth UID and ignores user_metadata claims', async () => {
    await db.exec('SET ROLE supabase_auth_admin');
    try {
      for (const provider of ['facebook', 'unknown']) {
        const event = {
          user: {
            app_metadata: { provider },
            user_metadata: { provider: 'google' },
          },
        };
        expect(
          (
            await query<{ result: any }>(
              'SELECT tnm_private.auth_v5_before_user_created($1) AS result',
              [JSON.stringify(event)],
            )
          )[0].result,
        ).toMatchObject({ error: { http_code: 403 } });
      }
      for (const provider of ['email', 'phone', 'google']) {
        expect(
          (
            await query<{ result: any }>(
              'SELECT tnm_private.auth_v5_before_user_created($1) AS result',
              [JSON.stringify({ user: { app_metadata: { provider } } })],
            )
          )[0].result,
        ).toEqual({});
      }
    } finally {
      await db.exec('RESET ROLE');
    }
    await db.exec('SET ROLE tnm_backend');
    try {
      await expect(
        db.query('SELECT tnm_private.auth_v5_before_user_created($1)', [
          JSON.stringify({ user: { app_metadata: { provider: 'google' } } }),
        ]),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await db.exec('RESET ROLE');
    }
  });
  it('does not allow a UID to link two Facebook identities', async () => {
    const a = await account(),
      one = randomUUID();
    await db.query(
      "INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'facebook')",
      [one, a.uid],
    );
    await expect(
      db.query(
        "INSERT INTO auth.identities(id,user_id,provider) VALUES($1,$2,'facebook')",
        [randomUUID(), a.uid],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    expect(
      await query(
        "SELECT id FROM auth.identities WHERE user_id=$1 AND provider='facebook'",
        [a.uid],
      ),
    ).toEqual([{ id: one }]);
  });
});
