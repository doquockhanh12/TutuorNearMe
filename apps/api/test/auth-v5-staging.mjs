// Administrative cutover runner; identity/authorization E2E uses tnm_backend and real app sessions separately.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
} from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parse } from 'dotenv';
const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));
export const project = 'gxplhjprdiomwdrmjwge';
const destination = path.join(root, 'artifacts/auth-v5');
const localState = path.join(destination, 'cutover.local.json');
function fail(code) {
  throw Error(code);
}
export function testPhoneRestorePlan(config, before, fixture) {
  if (config.external_phone_enabled === before.external_phone_enabled &&
      (config.sms_test_otp || '') === (before.sms_test_otp || '') &&
      String(config.sms_test_otp_valid_until ?? '') === String(before.sms_test_otp_valid_until ?? '')) return 'unchanged';
  const entries = Object.entries(fixture?.codes ?? {});
  const expectedMap = entries.map(([phone, code]) => `${phone}=${code}`).join(',');
  if (fixture?.project !== project || entries.length !== 2 || entries.some(([phone, code]) =>
    !['12025550131','12025550132'].includes(phone) || !/^[0-9]{6}$/.test(code)) ||
    config.external_phone_enabled !== true || config.sms_test_otp !== expectedMap ||
    Date.parse(config.sms_test_otp_valid_until) !== Date.parse(fixture.validUntil)) fail('EXTERNAL_AUTH_CONFIG_CHANGED');
  return 'restore';
}
async function request(route, body, method = body ? 'POST' : 'GET') {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) fail('MANAGEMENT_AUTH_REQUIRED');
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${project}${route}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
    },
  );
  if (!response.ok) {
    if (route === '/database/query' && response.status === 400) {
      const body = await response.text();
      const state = body.match(/\b(?:42[0-9A-Z]{3}|TA[0-9]{3})\b/)?.[0];
      const missing = body.match(/(?:column|relation)\s+\\?"?([a-z_][a-z0-9_.]*)\\?"?\s+does not exist/i)?.[1];
      console.log(JSON.stringify({ diagnostic: 'STAGING_READ_ONLY_QUERY_REJECTED', sqlState: state ?? 'UNKNOWN', missingIdentifier: missing ?? null }));
    } else await response.body?.cancel();
    fail(`MANAGEMENT_HTTP_${response.status}`);
  }
  const reader = response.body.getReader();
  let size = 0;
  const parts = [];
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > 8 * 1024 * 1024) {
      await reader.cancel();
      fail('BACKUP_SIZE_LIMIT');
    }
    parts.push(part.value);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
async function query(query, parameters = []) {
  return request('/database/query', { query, parameters, read_only: true });
}
function ignored(file) {
  try {
    execFileSync('git', ['check-ignore', '--quiet', file], {
      cwd: root,
      stdio: 'ignore',
    });
  } catch {
    fail('ARTIFACT_NOT_GIT_IGNORED');
  }
}
function writePrivate(file, value) {
  ignored(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
}
function sealBackup(value, id) {
  const key = randomBytes(32),
    iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(project));
  const plain = Buffer.from(JSON.stringify(value)),
    bytes = Buffer.concat([cipher.update(plain), cipher.final()]);
  plain.fill(0);
  const file = path.join(destination, `backup-${id}.local.json`),
    keyFile = path.join(destination, `backup-${id}.key.local.json`);
  writePrivate(file, {
    project,
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    data: bytes.toString('base64url'),
  });
  writePrivate(keyFile, { key: key.toString('base64url') });
  key.fill(0);
  return { file, keyFile };
}
function readBackup(state) {
  const saved = JSON.parse(fs.readFileSync(state.file, 'utf8')),
    secret = JSON.parse(fs.readFileSync(state.keyFile, 'utf8'));
  if (saved.project !== project) fail('PROJECT_MISMATCH');
  const key = Buffer.from(secret.key, 'base64url');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(saved.iv, 'base64url'),
  );
  decipher.setAAD(Buffer.from(project));
  decipher.setAuthTag(Buffer.from(saved.tag, 'base64url'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(saved.data, 'base64url')),
    decipher.final(),
  ]);
  key.fill(0);
  try {
    return JSON.parse(plain.toString('utf8'));
  } finally {
    plain.fill(0);
  }
}
export function cutoverPatch(config) {
  if (
    !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(
      config.external_google_client_id ?? '',
    ) ||
    !/^[1-9][0-9]{5,30}$/.test(config.external_facebook_client_id ?? '') ||
    ['external_google_secret', 'external_facebook_secret'].some(
      (k) => typeof config[k] !== 'string' || !config[k].trim(),
    )
  )
    fail('OAUTH_CREDENTIALS_REQUIRED');
  return {
    hook_before_user_created_enabled: true,
    hook_before_user_created_uri:
      'pg-functions://postgres/tnm_private/auth_v5_before_user_created',
    security_manual_linking_enabled: true,
    external_google_enabled: true,
    external_facebook_enabled: true,
    uri_allow_list: [
      ...new Set(
        String(config.uri_allow_list || '')
          .split(',')
          .filter(Boolean)
          .concat(
            'http://127.0.0.1:5173/auth/callback',
            'tutornearme://auth/callback',
          ),
      ),
    ].join(','),
  };
}
const backupQuery = `SELECT jsonb_build_object(
 'captured_at',clock_timestamp(),'scope','auth-v5-affected-data-and-schema',
 'auth_users',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM auth.users t),
 'identities',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM auth.identities t),
 'accounts',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM public.users t),
 'identity_fingerprints',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM public.user_identity_fingerprints t),
 'identity_documents',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM public.user_identity_documents t),
 'bindings',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM public.app_session_bindings t),
 'barriers',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM public.app_session_user_barriers t),
 'generation',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM public.app_session_generation t),
 'routines',(SELECT coalesce(jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'definition',pg_get_functiondef(p.oid))),'[]')
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','tnm_private') AND p.prokind='f'),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_object('table',c.conrelid::regclass::text,'name',c.conname,'definition',pg_get_constraintdef(c.oid))),'[]')
 FROM pg_constraint c WHERE c.conrelid IN('public.users'::regclass,'public.user_identity_documents'::regclass,'public.user_identity_fingerprints'::regclass)),
 'indexes',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM pg_indexes t WHERE schemaname='public' AND tablename IN('users','user_identity_documents','user_identity_fingerprints')),
 'migration_history',(SELECT coalesce(jsonb_agg(jsonb_build_object('version',version,'name',name)),'[]') FROM supabase_migrations.schema_migrations)
 ) AS snapshot`;
export async function main(action) {
  const env = parse(fs.readFileSync(path.join(root, 'apps/api/.env'), 'utf8'));
  if (new URL(env.SUPABASE_URL).origin !== `https://${project}.supabase.co`)
    fail('PROJECT_MISMATCH');
  const metadata = await request('');
  if (metadata.id !== project && metadata.ref !== project)
    fail('PROJECT_MISMATCH');
  if (action === 'validate-migrations') {
    const files = [
      '20261111105513_auth_v5_account_identity_credentials_sessions.sql',
      '20261112055342_auth_v5_runtime_identity_flows.sql',
    ];
    const sql = files
      .map((name) => {
        const text = fs.readFileSync(
          path.join(root, 'supabase/migrations', name),
          'utf8',
        );
        if (
          (text.match(/^BEGIN;\r?$/gm) || []).length !== 1 ||
          (text.match(/^COMMIT;\r?$/gm) || []).length !== 1
        )
          fail('MIGRATION_TRANSACTION_SHAPE_INVALID');
        return text.replace(/^BEGIN;\r?$/m, '').replace(/^COMMIT;\r?$/m, '');
      })
      .join('\n');
    if (!fs.existsSync(localState)) fail('BACKUP_REQUIRED');
    await request('/database/query', {
      query: `BEGIN; SET LOCAL lock_timeout='5s'; ${sql}\nROLLBACK;`,
      read_only: false,
    });
    const after = await query(
      "SELECT to_regclass('tnm_private.account_auth_state') IS NULL AS foundation_absent,to_regclass('tnm_private.auth_flows') IS NULL AS runtime_absent",
    );
    if (!after[0]?.foundation_absent || !after[0]?.runtime_absent)
      fail('PROBE_ROLLBACK_UNCONFIRMED');
    console.log(
      JSON.stringify({
        project,
        action,
        migrations: files,
        actualPostgreSQL: true,
        rollbackVerified: true,
        historyUnchanged: true,
      }),
    );
    return;
  }
  if (action === 'recover-history') {
    const versions = [
      '20261026044048',
      '20261026054619',
      '20261026120635',
      '20261026161339',
      '20261026161848',
      '20261026162735',
      '20261026171104',
      '20261027020241',
    ];
    const rows = await query(
      'SELECT version,name,statements FROM supabase_migrations.schema_migrations WHERE version=ANY($1::text[]) ORDER BY version',
      [versions],
    );
    if (rows.length !== versions.length) fail('HISTORY_RECOVERY_INCOMPLETE');
    const recovered = [];
    for (const row of rows) {
      if (
        !versions.includes(row.version) ||
        !/^[a-z0-9_]+$/.test(row.name) ||
        !Array.isArray(row.statements) ||
        row.statements.some((s) => typeof s !== 'string')
      )
        fail('HISTORY_SHAPE_INVALID');
      const file = path.join(
        root,
        'supabase/migrations',
        `${row.version}_${row.name}.sql`,
      );
      const contents =
        row.statements
          .map((s) => s.trim().replace(/;\s*$/, '') + ';')
          .join('\n\n') + '\n';
      if (fs.existsSync(file)) {
        if (fs.readFileSync(file, 'utf8') !== contents)
          fail('LOCAL_MIGRATION_EXISTS_DIFFERENT');
      } else fs.writeFileSync(file, contents, { flag: 'wx' });
      recovered.push({
        version: row.version,
        name: row.name,
        sha256: createHash('sha256').update(contents).digest('hex'),
      });
    }
    console.log(
      JSON.stringify({ project, action, readOnlyCloud: true, recovered }),
    );
    return;
  }
  if (action === 'snapshot') {
    const prior = fs.existsSync(localState)
      ? JSON.parse(fs.readFileSync(localState, 'utf8'))
      : null;
    if (prior && prior.project !== project) fail('PROJECT_MISMATCH');
    const ready = await query(
      "SELECT to_regclass('tnm_private.account_auth_state') IS NULL AS before_cutover",
    );
    if (!ready[0]?.before_cutover) fail('BACKUP_AFTER_CUTOVER_NOT_ALLOWED');
    const config = await request('/config/auth'),
      backupAvailability = await request('/database/backups');
    const snapshot = (await query(backupQuery))[0].snapshot;
    const preflight = (
      await query(
        fs.readFileSync(
          path.join(root, 'supabase/verification/auth_v5_preflight.sql'),
          'utf8',
        ),
      )
    )[0].auth_v5_preflight;
    const id = new Date().toISOString().replace(/[^0-9]/g, '');
    const files = sealBackup(
      { config, snapshot, backupAvailability, preflight },
      id,
    );
    const preflightFile = path.join(destination, `snapshot-before-${id}.json`);
    const state = {
      project,
      ...files,
      preflightFile,
      createdAt: new Date().toISOString(),
    };
    if (prior)
      writePrivate(
        path.join(destination, `cutover-index-${id}.local.json`),
        prior,
      );
    ignored(localState);
    fs.writeFileSync(localState, JSON.stringify(state, null, 2), {
      mode: 0o600,
    });
    writePrivate(preflightFile, preflight);
    const restoreCheck = readBackup({ project, ...files });
    if (restoreCheck.snapshot.accounts.length !== snapshot.accounts.length)
      fail('BACKUP_READBACK_FAILED');
    console.log(
      JSON.stringify({
        project,
        action,
        accounts: snapshot.accounts.length,
        foreignKeys: preflight.foreignKeys.length,
        snapshotDigest: createHash('sha256')
          .update(JSON.stringify(snapshot))
          .digest('hex'),
        backupEncrypted: true,
        backupDecryptionVerified: true,
        providerBackupCount:
          backupAvailability.backups?.filter((b) => b.status === 'COMPLETED')
            .length ?? 0,
        pitrEnabled: backupAvailability.pitr_enabled === true,
      }),
    );
    return;
  }
  const config = await request('/config/auth');
  if (action === 'inspect-auth') {
    console.log(
      JSON.stringify({
        project,
        action,
        google: config.external_google_enabled,
        facebook: config.external_facebook_enabled,
        phone: config.external_phone_enabled,
        manualLinking: config.security_manual_linking_enabled,
        beforeUserHook: config.hook_before_user_created_enabled,
        beforeUserHookUri:
          /^pg-functions:\/\/postgres\/(?:public|tnm_private)\/[a-z0-9_]+$/.test(
            config.hook_before_user_created_uri ?? '',
          )
            ? config.hook_before_user_created_uri
            : 'unconfirmed',
        smsTestConfigured: !!config.sms_test_otp,
        fields: Object.keys(config).filter((k) =>
          /hook_before_user|sms_test|external_phone|manual_link/.test(k),
        ),
      }),
    );
    return;
  }
  if (action === 'configure-cutover') {
    const exists = await query(
      "SELECT to_regclass('tnm_private.account_auth_state') IS NOT NULL AS ready,(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tnm_private' AND p.proname='auth_v5_flow_claim')=1 AS flows,has_function_privilege('supabase_auth_admin','tnm_private.auth_v5_before_user_created(jsonb)','EXECUTE') AS hook_ready,(SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN('20261111105513','20261112055342'))=2 AS history_ready",
    );
    if (
      !exists[0]?.ready ||
      !exists[0]?.flows ||
      !exists[0]?.hook_ready ||
      !exists[0]?.history_ready
    )
      fail('RUNTIME_SCHEMA_NOT_READY');
    if (!fs.existsSync(localState)) fail('BACKUP_REQUIRED');
    readBackup(JSON.parse(fs.readFileSync(localState, 'utf8')));
    const patch = cutoverPatch(config);
    await request('/config/auth', patch, 'PATCH');
    // Auth configuration readback can lag a successful PATCH; retry reads, never the mutation.
    let mismatched = Object.keys(patch);
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 1000));
      const after = await request('/config/auth');
      mismatched = Object.keys(patch).filter(
        (k) => JSON.stringify(after[k]) !== JSON.stringify(patch[k]),
      );
      if (!mismatched.length) break;
    }
    if (mismatched.length) {
      console.log(
        JSON.stringify({ project, action, unconfirmedFields: mismatched }),
      );
      fail('CONFIG_READBACK_FAILED');
    }
    console.log(
      JSON.stringify({
        project,
        action,
        verified: true,
        fields: Object.keys(patch),
      }),
    );
    return;
  }
  if (action === 'configure-test') {
    if (!fs.existsSync(localState)) fail('BACKUP_REQUIRED');
    const phones = ['+12025550131', '+12025550132'];
    const validUntil = new Date(Date.now() + 90 * 60000).toISOString();
    const codes = Object.fromEntries(
      phones.map((p) => [p.slice(1), String(randomInt(100000, 1000000))]),
    );
    if (config.sms_test_otp) fail('EXISTING_TEST_PHONES_WOULD_CHANGE');
    const patch = {
      external_phone_enabled: true,
      sms_test_otp: Object.entries(codes)
        .map(([phone, code]) => `${phone}=${code}`)
        .join(','),
      sms_test_otp_valid_until: validUntil,
    };
    const testFile = path.join(destination, 'test-phone.local.json');
    const next = { project, phones, codes, validUntil };
    if (fs.existsSync(testFile)) {
      const previous = JSON.parse(fs.readFileSync(testFile, 'utf8'));
      if (previous.project !== project || JSON.stringify(previous.phones) !== JSON.stringify(phones)) fail('TEST_FIXTURE_FILE_MISMATCH');
      writePrivate(path.join(destination, `test-phone-history-${Date.now()}.local.json`), previous);
      ignored(testFile); fs.writeFileSync(testFile, JSON.stringify(next, null, 2), { mode: 0o600 });
    } else writePrivate(testFile, next);
    await request('/config/auth', patch, 'PATCH');
    const after = await request('/config/auth');
    if (
      after.external_phone_enabled !== true ||
      Date.parse(after.sms_test_otp_valid_until) !== Date.parse(validUntil) ||
      after.sms_test_otp !== patch.sms_test_otp
    )
      fail('CONFIG_READBACK_FAILED');
    console.log(
      JSON.stringify({
        project,
        action,
        testPhones: phones.length,
        validUntil,
        officialSupabaseTestMode: true,
      }),
    );
    return;
  }
  if (action === 'restore-test') {
    const state = JSON.parse(fs.readFileSync(localState, 'utf8')),
      before = readBackup(state).config;
    const patch = Object.fromEntries(
      [
        'external_phone_enabled',
        'sms_test_otp',
        'sms_test_otp_valid_until',
      ].map((k) => [k, before[k] ?? null]),
    );
    const fixture = JSON.parse(fs.readFileSync(path.join(destination, 'test-phone.local.json'), 'utf8'));
    if (testPhoneRestorePlan(config, before, fixture) === 'restore') {
      await request('/config/auth', patch, 'PATCH');
    }
    const after = await request('/config/auth');
    if (
      after.external_phone_enabled !== before.external_phone_enabled ||
      (after.sms_test_otp || '') !== (before.sms_test_otp || '') ||
      String(after.sms_test_otp_valid_until ?? '') !==
        String(before.sms_test_otp_valid_until ?? '')
    )
      fail('RESTORE_READBACK_UNCONFIRMED');
    console.log(
      JSON.stringify({
        project,
        action,
        restored: true,
        readbackVerified: true,
      }),
    );
    return;
  }
  if (action === 'verify-fixtures') {
    const original = readBackup(
      JSON.parse(fs.readFileSync(localState, 'utf8')),
    );
    const fixture = JSON.parse(
      fs.readFileSync(path.join(destination, 'accounts-v5.local.json'), 'utf8'),
    );
    if (fixture.project !== project) fail('FIXTURE_PROJECT_MISMATCH');
    const oldIds = original.snapshot.accounts.map((a) => a.id);
    const ids = [
      fixture.learner?.id,
      fixture.tutor?.id,
      fixture.adminFixture?.accountId,
    ].filter(Boolean);
    if (![...oldIds, ...ids].every((id) => /^[a-f0-9-]{36}$/i.test(id)))
      fail('ACCOUNT_ID_INVALID');
    const literals = (values) => values.map((id) => `'${id}'::uuid`).join(',');
    const current = (
      await query(
        fs.readFileSync(
          path.join(root, 'supabase/verification/auth_v5_preflight.sql'),
          'utf8',
        ),
      )
    )[0].auth_v5_preflight;
    const scoped = (
      await query(`SELECT jsonb_build_object(
      'oldCount',(SELECT count(*) FROM public.users WHERE id IN(${literals(oldIds)})),
      'oldMappingDigest',(SELECT encode(sha256(convert_to(coalesce(string_agg(id::text||auth_user_id::text||role||status,'|' ORDER BY id),''),'UTF8')),'hex') FROM public.users WHERE id IN(${literals(oldIds)})),
      'unexpectedAccounts',(SELECT count(*) FROM public.users WHERE id NOT IN(${literals([...oldIds, ...ids])})),
      'fixtureAccounts',(SELECT count(*) FROM public.users WHERE id IN(${literals(ids)})),
      'activeFixtureSessions',(SELECT count(*) FROM tnm_private.account_session_contexts c JOIN public.app_session_bindings b ON b.session_id=c.session_id WHERE c.account_id IN(${literals(ids)}) AND b.revoked_at IS NULL AND c.expires_at>clock_timestamp()),
      'privateRlsTables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='tnm_private' AND (c.relname LIKE 'auth_%' OR c.relname LIKE 'account_%') AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity),
      'browserExecutableAuthFunctions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tnm_private' AND p.proname LIKE 'auth_v5_%' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))),
      'runtimeDirectCredentialAccess',has_table_privilege('tnm_backend','tnm_private.account_auth_state','SELECT,INSERT,UPDATE,DELETE'),
      'runtimeDirectFlowAccess',has_table_privilege('tnm_backend','tnm_private.auth_flows','SELECT,INSERT,UPDATE,DELETE'),
      'duplicateUidRoles',(SELECT count(*) FROM(SELECT auth_user_id,role FROM public.users GROUP BY auth_user_id,role HAVING count(*)>1)x),
      'migrationCount',(SELECT count(*) FROM supabase_migrations.schema_migrations),
      'latestMigration',(SELECT max(version) FROM supabase_migrations.schema_migrations)
    ) AS result`)
    )[0].result;
    const before = original.preflight;
    const checks = [
      [
        'original_accounts_and_mapping_preserved',
        scoped.oldCount === before.accounts.count &&
          scoped.oldMappingDigest === before.accounts.mappingDigest,
      ],
      [
        'only_recorded_fixture_accounts_added',
        scoped.unexpectedAccounts === 0 &&
          scoped.fixtureAccounts === ids.length,
      ],
      ['no_orphan_accounts', current.accounts.missingAuthOwner === 0],
      [
        'ledger_unchanged',
        JSON.stringify(current.ledger) === JSON.stringify(before.ledger),
      ],
      [
        'lesson_ownership_unchanged',
        current.lessonOwnershipDigest === before.lessonOwnershipDigest,
      ],
      [
        'identity_ownership_unchanged',
        current.identityOwnershipDigest === before.identityOwnershipDigest,
      ],
      ['audit_not_removed', current.auditCount >= before.auditCount],
      [
        'original_foreign_keys_preserved',
        before.foreignKeys.every((f) =>
          current.foreignKeys.some(
            (c) =>
              c.schema_name === f.schema_name &&
              c.table_name === f.table_name &&
              c.constraint_name === f.constraint_name &&
              c.definition === f.definition &&
              (!f.validated || c.validated),
          ),
        ),
      ],
      ['no_live_fixture_sessions', scoped.activeFixtureSessions === 0],
      ['private_tables_forced_rls', scoped.privateRlsTables === 14],
      ['browser_has_no_auth_rpc', scoped.browserExecutableAuthFunctions === 0],
      [
        'runtime_no_direct_credential_or_flow_table_access',
        !scoped.runtimeDirectCredentialAccess &&
          !scoped.runtimeDirectFlowAccess,
      ],
      ['no_duplicate_uid_role', scoped.duplicateUidRoles === 0],
    ].map(([id, pass]) => ({ id, result: pass ? 'PASS' : 'FAIL' }));
    const evidence = {
      project,
      scope: 'post-http-read-only-reconciliation',
      capturedAt: new Date().toISOString(),
      originalAccounts: before.accounts.count,
      fixtureAccounts: ids.length,
      ledger: current.ledger,
      originalForeignKeys: before.foreignKeys.length,
      scoped,
      checks,
    };
    const file = path.join(
      destination,
      `post-http-reconciliation-${Date.now()}.json`,
    );
    writePrivate(file, evidence);
    console.log(JSON.stringify({ project, action, file, results: checks }));
    if (checks.some((c) => c.result !== 'PASS'))
      fail('POST_HTTP_RECONCILIATION_FAILED');
    return;
  }
  if (action === 'verify') {
    const result = (
      await query(
        fs.readFileSync(
          path.join(root, 'supabase/verification/auth_v5_preflight.sql'),
          'utf8',
        ),
      )
    )[0].auth_v5_preflight;
    const file = path.join(destination, `snapshot-after-${Date.now()}.json`);
    writePrivate(file, result);
    console.log(
      JSON.stringify({
        project,
        action,
        file,
        accounts: result.accounts.count,
        latestMigration: result.latestMigration,
        foreignKeys: result.foreignKeys.length,
        unbalanced: result.ledger.unbalancedPosted,
      }),
    );
    return;
  }
  fail('UNKNOWN_ACTION');
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main(process.argv[2] || 'inspect-auth');
  } catch (e) {
    console.error(
      JSON.stringify({
        project,
        result: 'BLOCKED',
        code: /^[A-Z_0-9]+$/.test(e.message)
          ? e.message
          : 'STAGING_OPERATION_UNCONFIRMED',
      }),
    );
    process.exitCode = 1;
  }
}
