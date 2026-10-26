import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const output = path.join(root, 'docs/api/database-conformance.json');
const hash = value => createHash('sha256').update(value).digest('hex');
const kyc = value => /identity|idv01|kyc|cccd|nfc|face|verification_documents|verification_sessions/i.test(value);
const unique = values => [...new Set(values)].sort();

// Split SQL without interpreting statements or opening a database connection.
export function splitSql(source) {
  const statements = []; let current = ''; let quote = ''; let dollar = ''; let block = 0; let escapeQuoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i], next = source[i + 1];
    if (block) {
      if (c === '/' && next === '*') { block++; i++; }
      else if (c === '*' && next === '/') { block--; i++; }
      continue;
    }
    if (dollar) {
      if (source.startsWith(dollar, i)) { current += dollar; i += dollar.length - 1; dollar = ''; }
      else current += c;
      continue;
    }
    if (quote) {
      current += c;
      if (c === quote && next === quote) { current += next; i++; }
      else if (c === quote) quote = '';
      else if (c === '\\' && quote === "'" && escapeQuoted && next) { current += next; i++; }
      continue;
    }
    if (c === '-' && next === '-') { while (i < source.length && source[i] !== '\n') i++; current += ' '; continue; }
    if (c === '/' && next === '*') { block = 1; i++; current += ' '; continue; }
    if (c === "'" || c === '"') { quote = c; escapeQuoted = /(?:^|\W)E$/i.test(source.slice(Math.max(0, i - 2), i)); current += c; continue; }
    const tag = c === '$' ? source.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/)?.[0] : null;
    if (tag) { dollar = tag; current += tag; i += tag.length - 1; continue; }
    if (c === ';') { if (current.trim()) statements.push(current.trim()); current = ''; }
    else current += c;
  }
  if (quote || dollar || block) throw new Error('Unterminated SQL literal or comment');
  if (current.trim()) statements.push(current.trim());
  return statements;
}

export function normalizeSql(source) {
  return splitSql(source).filter(s => !/^(BEGIN|COMMIT|START TRANSACTION)$/i.test(s)).map(statement => {
    // Formatting-only fingerprint, never a claim of semantic equivalence or executable compatibility.
    return statement.replace(/\r\n/g, '\n').trim();
  });
}

const refs = source => unique([...source.matchAll(/\b(public|tnm_private|auth|storage)\.([a-z_][a-z_0-9]*)\s*\(/gi)].map(m => `${m[1]}.${m[2]}`.toLowerCase()));
const definitions = source => [...source.matchAll(/\bCREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+((?:public|tnm_private)\.[a-z_][a-z_0-9]*)\s*\(([\s\S]*?)\)\s*RETURNS\s+([\s\S]*?)(?=\bLANGUAGE\b|\bAS\s*\$)/gi)].map(m => ({ name: m[2].toLowerCase(), signature: m[3].replace(/\s+/g, ' ').trim(), result: m[4].replace(/\s+/g, ' ').trim(), replace: !!m[1], offset: m.index }));
const tables = source => unique([...source.matchAll(/\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:public|tnm_private)\.[a-z_][a-z_0-9]*)/gi)].map(m => m[1].toLowerCase()));
const views = source => unique([...source.matchAll(/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+((?:public|tnm_private)\.[a-z_][a-z_0-9]*)/gi)].map(m => m[1].toLowerCase()));
const relations = source => unique([...source.matchAll(/\b(public|tnm_private)\.([a-z_][a-z_0-9]*)/gi)].map(m => `${m[1]}.${m[2]}`.toLowerCase()));
const aliases = source => [...source.matchAll(/\bALTER\s+FUNCTION\s+((public|tnm_private)\.[a-z_][a-z_0-9]*)\s*\(([\s\S]*?)\)\s+RENAME\s+TO\s+([a-z_][a-z_0-9]*)/gi)].map(m => ({ name: `${m[2]}.${m[4]}`.toLowerCase(), renamedFrom: m[1].toLowerCase(), signature: m[3].replace(/\s+/g, ' ').trim(), offset: m.index }));

export function argumentTypes(signature) {
  const parts = []; let start = 0; let depth = 0; let quoted = false;
  for (let i = 0; i < signature.length; i++) {
    const c = signature[i];
    if (c === "'") { if (quoted && signature[i + 1] === "'") i++; else quoted = !quoted; }
    if (quoted) continue;
    if (c === '(') depth++; else if (c === ')') depth--;
    if (c === ',' && depth === 0) { parts.push(signature.slice(start, i)); start = i + 1; }
  }
  if (signature.trim()) parts.push(signature.slice(start));
  return parts.map(arg => arg.trim().replace(/\s+(?:DEFAULT|=)[\s\S]*$/i, '').replace(/^(?:IN|INOUT|VARIADIC)\s+/i, '')
    .replace(/^[a-z_][a-z_0-9]*\s+(?=(?:uuid|text|jsonb|json|integer|int|int4|int8|bigint|boolean|bool|numeric|varchar|character|timestamptz|timestamp|date|time|interval|double|real|bytea)\b)/i, '')
    .toLowerCase().replace(/\s+/g, ' ').replace(/\btimestamptz\b/g, 'timestamp with time zone').replace(/\b(?:int|int4)\b/g, 'integer').replace(/\bint8\b/g, 'bigint').replace(/\bbool\b/g, 'boolean'));
}

export function equivalentNativeType(prisma, postgres) {
  const normalize = type => type.replace(/\b(timestamp|time)\(6\)/g, '$1');
  return normalize(prisma) === normalize(postgres);
}

export async function verifyRuntime({ probes = false } = {}) {
  const env = parseEnv(await readFile(path.join(root, 'apps/api/.env'), 'utf8'));
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error('Runtime database URL is missing or invalid; value redacted'); }
  if (decodeURIComponent(url.username).split('.')[0] !== 'tnm_backend' || !/\.supabase\.(?:com|co)$/.test(url.hostname)
    || (!url.username.includes('gxplhjprdiomwdrmjwge') && !url.hostname.includes('gxplhjprdiomwdrmjwge'))
    || url.searchParams.get('sslmode') !== 'verify-full') throw new Error('Runtime audit requires the authorized project, restricted role and verified TLS');
  const { Client } = await import('pg');
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 15000, statement_timeout: 10000 });
  try {
    await client.connect();
    if (client.connection.stream.authorized !== true) throw new Error('Database TLS certificate not verified');
    await client.query('BEGIN READ ONLY');
    const { rows } = await client.query(`SELECT current_user AS role, current_setting('transaction_read_only') AS read_only,
      r.rolsuper AS superuser, r.rolbypassrls AS bypass_rls, s.ssl AS tls
      FROM pg_roles r JOIN pg_stat_ssl s ON s.pid=pg_backend_pid() WHERE r.rolname=current_user`);
    if (rows[0]?.role !== 'tnm_backend' || rows[0]?.read_only !== 'on' || rows[0]?.bypass_rls || rows[0]?.superuser) throw new Error('Restricted read-only runtime identity was not established');
    const functions = await client.query(`SELECT n.nspname AS schema,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS signature,p.provolatile AS volatility,
      has_function_privilege(current_user,p.oid,'EXECUTE') AS runtime_execute
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','tnm_private') AND p.prokind='f' ORDER BY n.nspname,p.proname,p.oid`);
    const evidence = probes ? await runReadOnlyProbes(client, functions.rows) : null;
    await client.query('ROLLBACK');
    const { tls: poolerBackendTls, ...identity } = rows[0];
    return { checkedAt: new Date().toISOString(), status: 'READ_ONLY_RUNTIME_METADATA_OBSERVED', ...identity, clientToPoolerTls: true, tlsCertificateAuthorized: true, poolerBackendTls, functions: functions.rows,
      ...(evidence ? { probes: evidence } : {}),
      limitations: probes ? 'Empty-result reads, EXPLAIN without ANALYZE and known STABLE functions only; no positive authorized fixtures, migrations or mutations' : 'Metadata only: no function invocation, application rows, migrations or mutations' };
  } finally { await client.end(); }
}

export const readOnlyProjectionProbes = [
  { name: 'published_offering_projection', sql: `SELECT o.id,o.title,o.session_minutes,p.fee_per_session_minor::text,u.display_name
    FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id JOIN public.users u ON u.id=t.user_id
    JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id JOIN public.disciplines d ON d.id=o.discipline_id
    WHERE o.status='active' AND t.moderation_status='approved' AND u.role='tutor' AND u.status='active' AND d.is_active
    ORDER BY p.fee_per_session_minor,o.created_at DESC,o.id DESC LIMIT 0` },
  { name: 'learner_class_projection', sql: `SELECT c.id,c.title,c.format,c.session_minutes,p.fee_per_session_minor::text,d.name
    FROM public.class_posts c JOIN public.class_listing_prices p ON p.class_post_id=c.id JOIN public.disciplines d ON d.id=c.discipline_id
    WHERE c.status='open' AND c.moderation_status='approved' ORDER BY c.created_at DESC,c.id DESC LIMIT 0` },
  { name: 'owned_request_projection', sql: `SELECT r.id,r.status,r.fee_per_session_minor::text,d.name,s.starts_at,s.ends_at
    FROM public.tutoring_requests r JOIN public.disciplines d ON d.id=r.discipline_id LEFT JOIN public.request_schedule_slots s ON s.request_id=r.id
    WHERE r.learner_id='00000000-0000-0000-0000-000000000000'::uuid ORDER BY r.created_at DESC,r.id DESC LIMIT 0` },
  { name: 'lesson_projection', sql: `SELECT l.id,l.request_id,l.status,l.starts_at,l.ends_at,l.fee_per_session_minor::text
    FROM public.lessons l WHERE l.learner_id='00000000-0000-0000-0000-000000000000'::uuid ORDER BY l.starts_at,l.id LIMIT 0` },
  { name: 'owned_profile_projection', sql: `SELECT u.id,u.display_name,p.account_type FROM public.users u LEFT JOIN public.learner_profiles p ON p.user_id=u.id
    WHERE u.id='00000000-0000-0000-0000-000000000000'::uuid AND u.role='learner' LIMIT 0` },
];

async function runReadOnlyProbes(client, functions) {
  const results = [];
  const run = async (name, sql, expectedErrors = []) => {
    await client.query('SAVEPOINT audit_read_probe');
    try {
      const response = await client.query(sql);
      const plan = name.startsWith('explain:') ? response.rows[0]?.['QUERY PLAN']?.[0] : null;
      results.push({ name, status: 'READ_QUERY_EXECUTED', rowCount: response.rowCount,
        ...(plan ? { planNode: plan.Plan?.['Node Type'], planTotalCost: plan.Plan?.['Total Cost'] } : {}),
        ...(typeof response.rows[0]?.absent === 'boolean' ? { resultIsNull: response.rows[0].absent } : {}),
        limitation: 'Empty-result/plan evidence, not successful authorized business behavior' });
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT audit_read_probe');
      results.push({ name, status: expectedErrors.includes(error.code) ? 'EXPECTED_DENIAL_OBSERVED' : 'READ_QUERY_FAILED', sqlstate: error.code || 'UNCLASSIFIED', limitation: 'No application data or raw error text recorded' });
    } finally { await client.query('RELEASE SAVEPOINT audit_read_probe'); }
  };
  for (const probe of readOnlyProjectionProbes) {
    await run(probe.name, probe.sql);
    await run(`explain:${probe.name}`, 'EXPLAIN (FORMAT JSON) ' + probe.sql);
  }
  const zero = "'00000000-0000-0000-0000-000000000000'::uuid";
  const stableCalls = [
    { name: 'offering_schedule_public', args: zero },
    { name: 'request_tuition_summary', args: zero, errors: ['TF003','TF006'] },
    { name: 'scheduling_candidate_status', args: `${zero},${zero}`, errors: ['TS001'] },
    { name: 'scheduling_receipt', args: zero, errors: ['42501'] },
    { name: 'class_teaching_ended_at', args: zero, errors: ['42501'] },
  ];
  for (const call of stableCalls) {
    const matches = functions.filter(f => f.schema === 'tnm_private' && f.name === call.name);
    if (!matches.length || matches.some(f => f.volatility !== 's')) {
      results.push({ name: `stable:${call.name}`, status: 'NOT_INVOKED_FUNCTION_ABSENT_OR_NOT_STABLE' }); continue;
    }
    await run(`stable:${call.name}`, `SELECT tnm_private.${call.name}(${call.args}) IS NULL AS absent`, call.errors || []);
  }
  await run('private_reservation_direct_select_denied', 'SELECT request_id FROM tnm_private.request_tuition_reservations LIMIT 0', ['42501']);
  const privilegeResult = await client.query(`SELECT n.nspname AS schema,c.relname AS relation,c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,
    has_table_privilege(current_user,c.oid,'SELECT') AS select_granted,has_table_privilege(current_user,c.oid,'INSERT') AS insert_granted,
    has_table_privilege(current_user,c.oid,'UPDATE') AS update_granted,has_table_privilege(current_user,c.oid,'DELETE') AS delete_granted,
    has_table_privilege(current_user,c.oid,'TRUNCATE') AS truncate_granted,
    has_any_column_privilege(current_user,c.oid,'INSERT') AS any_column_insert,has_any_column_privilege(current_user,c.oid,'UPDATE') AS any_column_update
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname='public' AND c.relname IN('ledger_entries','ledger_transactions','financial_accounts'))
      OR (n.nspname='tnm_private' AND c.relname IN('request_tuition_reservations','request_tuition_allocations','wallet_sandbox_operations')) ORDER BY n.nspname,c.relname`);
  const policyResult = await client.query(`SELECT schemaname AS schema,tablename AS relation,policyname AS name,roles,cmd AS command,qual,with_check
    FROM pg_policies WHERE (schemaname='public' AND tablename IN('ledger_entries','ledger_transactions','financial_accounts'))
      OR (schemaname='tnm_private' AND tablename IN('request_tuition_reservations','request_tuition_allocations','wallet_sandbox_operations')) ORDER BY schemaname,tablename,policyname`);
  return { checkedAt: new Date().toISOString(), executionBoundary: 'BEGIN READ ONLY; SELECT and EXPLAIN without ANALYZE; savepoints recover expected read errors only',
    results, protectedWritePrivileges: privilegeResult.rows, protectedPolicies: policyResult.rows,
    noWritePrivilegeObserved: privilegeResult.rows.length === 6 && privilegeResult.rows.every(p => !p.insert_granted && !p.update_granted && !p.delete_granted && !p.truncate_granted && !p.any_column_insert && !p.any_column_update) };
}

async function filesBelow(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === 'generated') continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesBelow(absolute));
    else if (/\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)) result.push(absolute);
  }
  return result.sort();
}

export function prismaModels(source) {
  const blocks = [...source.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)];
  const names = new Set(blocks.map(m => m[1]));
  return blocks.map(([, name, body]) => {
    const schema = body.match(/@@schema\("([^"]+)"\)/)?.[1] || 'public';
    const table = body.match(/@@map\("([^"]+)"\)/)?.[1] || name;
    const fields = body.split('\n').flatMap(line => {
      const m = line.trim().match(/^(\w+)\s+([\w]+)([?\[\]]*)\s*(.*)$/);
      if (!m || names.has(m[2])) return [];
      const native = m[4].match(/@db\.([\w]+)(?:\(([^)]*)\))?/);
      return [{ name: m[4].match(/@map\("([^"]+)"\)/)?.[1] || m[1], type: m[2], nullable: m[3].includes('?'), array: m[3].includes('[]'), native: native?.[1], nativeArguments: native?.[2] }];
    });
    const indexes = [...body.matchAll(/@@(index|unique|id)\(\[([^\]]+)\][^\n]*?map:\s*"([^"]+)"/g)].map(m => ({ name: m[3], unique: m[1] !== 'index', columns: m[2].split(',').map(column => {
      const [, name, direction] = column.trim().match(/^(\w+)(?:\(sort:\s*(Asc|Desc)\))?/) || [];
      return { name, descending: direction === 'Desc' };
    }) }));
    return { model: name, schema, table, fields, indexes, namedIndexes: unique([...body.matchAll(/(?:@@(?:index|unique|id)|@(?:unique|id))\([^\n]*?map:\s*"([^"]+)"/g)].map(m => m[1])) };
  });
}

export async function buildAudit(snapshot, now = new Date().toISOString()) {
  if (snapshot.project && snapshot.project !== 'gxplhjprdiomwdrmjwge') throw new Error('Only the authorized project metadata snapshot is accepted');
  const cloud = structuredClone(snapshot); cloud.project = 'gxplhjprdiomwdrmjwge';
  const migrationDir = path.join(root, 'supabase/migrations');
  const migrationFiles = (await readdir(migrationDir)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort();
  const baseline = JSON.parse(await readFile(path.join(root, 'docs/api/conformance-baseline.json'), 'utf8'));
  const baselineByVersion = new Map(baseline.migrations.map(m => [m.version, m]));
  const cloudByVersion = new Map((cloud.migrations || []).map(m => [m.version, m]));
  const latestCloudVersion = [...cloudByVersion.keys()].sort().at(-1);
  const functionsByName = new Map(); const tableCreatedAt = new Map(); const localSources = new Map();
  const migrations = [];
  for (const name of migrationFiles) {
    const source = await readFile(path.join(migrationDir, name), 'utf8');
    const version = name.slice(0, 14); const filename = `supabase/migrations/${name}`;
    const statements = normalizeSql(source); localSources.set(version, source);
    const functions = definitions(source); const functionAliases = aliases(source); const createdTables = tables(source); const createdViews = views(source);
    for (const fn of functions) { const previous = functionsByName.get(fn.name) || []; previous.push({ ...fn, version, file: filename }); functionsByName.set(fn.name, previous); }
    for (const fn of functionAliases) { const previous = functionsByName.get(fn.name) || []; previous.push({ ...fn, version, file: filename }); functionsByName.set(fn.name, previous); }
    for (const table of createdTables) if (!tableCreatedAt.has(table)) tableCreatedAt.set(table, version);
    for (const view of createdViews) if (!tableCreatedAt.has(view)) tableCreatedAt.set(view, version);
    const applied = cloudByVersion.get(version);
    const localStatementHashes = statements.map(hash);
    const appliedHashes = applied?.statementHashes || (applied?.statements ? normalizeSql(applied.statements.join(';\n')).map(hash) : null);
    const exact = applied?.statements ? hash(source.replace(/\r\n/g, '\n')) === hash(applied.statements.join('\n').replace(/\r\n/g, '\n')) : null;
    migrations.push({ version, name: name.slice(15, -4), file: filename, sha256: hash(source), statementCount: statements.length,
      baselineSha256: baselineByVersion.get(version)?.sha256 ?? null, baselineChanged: baselineByVersion.has(version) ? baselineByVersion.get(version).sha256 !== hash(source) : null,
      cloud: applied ? { name: applied.name, status: 'APPLIED_VERSION_OBSERVED', exactJoinedTextMatch: exact,
        statementFingerprintMatch: appliedHashes ? JSON.stringify(localStatementHashes) === JSON.stringify(appliedHashes) : null,
        statementCount: appliedHashes?.length ?? null, localOnlyStatementHashes: appliedHashes ? localStatementHashes.filter(s => !appliedHashes.includes(s)) : [],
        cloudOnlyStatementHashes: appliedHashes ? appliedHashes.filter(s => !localStatementHashes.includes(s)) : [] } : { status: 'PENDING_NOT_EXECUTED', insertionBeforeLatestCloudVersion: !!latestCloudVersion && version < latestCloudVersion },
      kycSpecific: kyc(name), createdTables, createdViews, functions: functions.map(({ name, signature, result, replace }) => ({ name, signature, result, replace })), functionAliases,
      dependencies: relations(source), calledObjects: refs(source), transactionWrapped: /^\s*(?:--[^\n]*\n\s*)*BEGIN\s*;/i.test(source), syntaxStatus: 'LEXICALLY_SPLIT_ONLY_NOT_POSTGRES_VALIDATED' });
  }
  const localVersions = new Set(migrations.map(m => m.version));
  const functionNames = new Set([...functionsByName.keys(), ...(cloud.functions || []).map(f => `${f.schema}.${f.name}`)]);
  const cloudRelations = new Set((cloud.tables || []).map(t => `${t.schema}.${t.name}`));
  const migrationGraph = migrations.map(m => ({ version: m.version, kycSpecific: m.kycSpecific, edges: m.dependencies.map(ref => {
    const defs = functionsByName.get(ref) || []; const earlier = defs.filter(d => d.version <= m.version);
    const tableVersion = tableCreatedAt.get(ref); const definedAt = functionNames.has(ref) ? earlier.at(-1)?.version ?? defs[0]?.version : tableVersion;
    return { object: ref, kind: functionNames.has(ref) ? 'FUNCTION' : tableVersion || cloudRelations.has(ref) ? 'RELATION' : 'UNRESOLVED_REFERENCE_REQUIRES_REVIEW', definedAt: definedAt ?? null,
      resolution: definedAt ? definedAt > m.version ? 'LATER_MIGRATION_REQUIRES_REVIEW' : definedAt === m.version ? 'SAME_MIGRATION' : 'EARLIER_MIGRATION' : cloudRelations.has(ref) || functionNames.has(ref) ? 'CLOUD_ONLY' : 'UNRESOLVED' };
  }) }));
  const calls = new Map();
  for (const file of await filesBelow(path.join(root, 'apps/api/src'))) {
    if (kyc(file)) continue;
    const source = await readFile(file, 'utf8');
    for (const name of refs(source).filter(ref => ref.startsWith('tnm_private.') || functionNames.has(ref))) {
      if (kyc(name)) continue;
      const list = calls.get(name) || []; list.push(path.relative(root, file).replaceAll('\\', '/')); calls.set(name, list);
    }
  }
  const backendCalls = [...calls].sort(([a], [b]) => a.localeCompare(b)).map(([name, files]) => {
    const live = (cloud.functions || []).filter(f => `${f.schema}.${f.name}` === name);
    const local = functionsByName.get(name) || [];
    return { name, files: unique(files), localDefinitions: local, cloudOverloads: live.map(f => ({ signature: f.signature, result: f.result, runtimeExecute: f.runtimeExecute })),
      status: !live.length ? local.length ? 'MISSING_ON_CLOUD_PENDING_LOCAL_DEFINITION' : 'MISSING_BOTH_LOCAL_AND_CLOUD' : live.some(f => f.runtimeExecute) ? 'CLOUD_SIGNATURE_AND_RUNTIME_GRANT_OBSERVED_NOT_CALLED' : 'CLOUD_FUNCTION_WITHOUT_RUNTIME_EXECUTE' };
  });
  const models = prismaModels(await readFile(path.join(root, 'apps/api/prisma/schema.prisma'), 'utf8')).filter(m => m.schema === 'public');
  const prisma = models.map(model => {
    const live = (cloud.columns || []).filter(c => c.schema === model.schema && c.table === model.table);
    const liveColumns = new Map(live.map(c => [c.column, c]));
    const liveIndexes = (cloud.indexes || []).filter(i => i.schema === model.schema && i.table === model.table);
    const typeMap = { String: ['text','varchar','bpchar','uuid','citext','inet'], Int: ['int2','int4'], BigInt: ['int8'], Boolean: ['bool'], DateTime: ['timestamp','timestamptz','date','time','timetz'], Decimal: ['numeric','money'], Json: ['json','jsonb'], Bytes: ['bytea'], Float: ['float4','float8'] };
    return { model: model.model, schema: model.schema, table: model.table, kycExcluded: kyc(model.table), fieldCount: model.fields.length,
      tableExists: live.length > 0, missingColumns: model.fields.filter(f => !liveColumns.has(f.name)).map(f => f.name),
      unmodeledColumns: live.filter(c => !model.fields.some(f => f.name === c.column)).map(c => c.column),
      typeMismatches: model.fields.flatMap(f => { const c = liveColumns.get(f.name); const accepted = typeMap[f.type]; return c && accepted && !accepted.includes(c.udt.replace(/^_/, '')) ? [{ column: f.name, prisma: f.type, database: c.udt }] : []; }),
      nullabilityMismatches: model.fields.flatMap(f => { const c = liveColumns.get(f.name); return c && f.nullable !== (c.nullable === 'YES') ? [{ column: f.name, prismaNullable: f.nullable, databaseNullable: c.nullable === 'YES' }] : []; }),
      nativeTypeMismatches: model.fields.flatMap(f => {
        const c = (cloud.columnDetails || []).find(c => c.schema === model.schema && c.table === model.table && c.column === f.name);
        const map = { Uuid: 'uuid', Inet: 'inet', SmallInt: 'smallint', Integer: 'integer', BigInt: 'bigint', Boolean: 'boolean', JsonB: 'jsonb', ByteA: 'bytea', Text: 'text', VarChar: 'character varying', Char: 'character', Decimal: 'numeric', Timestamptz: 'timestamp', Timestamp: 'timestamp', Date: 'date', Time: 'time' };
        const base = map[f.native]; if (!c || !base) return [];
        const suffix = f.native === 'Timestamptz' ? ' with time zone' : ['Timestamp','Time'].includes(f.native) ? ' without time zone' : '';
        const expected = base + (f.nativeArguments ? `(${f.nativeArguments.replace(/\s+/g, '')})` : '') + suffix + (f.array ? '[]' : '');
        return equivalentNativeType(expected, c.type) ? [] : [{ column: f.name, prismaNative: expected, databaseNative: c.type }];
      }),
      missingNamedIndexes: model.namedIndexes.filter(name => !liveIndexes.some(i => i.name === name)),
      indexDefinitionMismatches: model.indexes.flatMap(index => {
        const live = liveIndexes.find(i => i.name === index.name); if (!live) return [];
        const fields = live.definition.match(/\bUSING\s+\w+\s*\((.+?)\)(?:\s+WHERE|$)/i)?.[1]; if (!fields) return [{ name: index.name, issue: 'EXPRESSION_INDEX_REQUIRES_MANUAL_REVIEW' }];
        const observed = fields.split(',').map(column => ({ name: column.trim().match(/^"?([a-z_][a-z_0-9]*)"?/i)?.[1], descending: /\bDESC\b/i.test(column) }));
        return JSON.stringify(index.columns) === JSON.stringify(observed) && index.unique === /^CREATE UNIQUE INDEX/i.test(live.definition) ? [] : [{ name: index.name, prisma: index, observed, databaseDefinition: live.definition }];
      }), indexesObserved: liveIndexes.length };
  });
  const securityDefiners = (cloud.functions || []).filter(f => f.definer && !kyc(f.name)).map(f => ({ name: `${f.schema}.${f.name}`, signature: f.signature,
    owner: f.owner, config: f.config, runtimeExecute: f.runtimeExecute, anonExecute: f.anonExecute, authenticatedExecute: f.authenticatedExecute, publicExecute: f.publicExecute,
    pinnedSearchPath: !!f.config?.some(c => c.startsWith('search_path=')), references: f.references || refs(f.definition || '') }));
  const grantsByTable = table => (cloud.grants || []).filter(g => g.schema === table.schema && g.table === table.name);
  const securityTables = (cloud.tables || []).filter(t => !kyc(t.name)).map(t => ({ ...t, grants: grantsByTable(t), policies: (cloud.policies || []).filter(p => p.schema === t.schema && p.table === t.name) }));
  let configuredRole = null; let configurationSource = null;
  for (const file of ['apps/api/.env', '.env']) {
    try { const env = await readFile(path.join(root, file), 'utf8'); const line = env.match(/^\s*(?:export\s+)?DATABASE_URL\s*=\s*(.+)$/m)?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2'); if (line) { configuredRole = decodeURIComponent(new URL(line).username).split('.')[0]; configurationSource = file; break; } } catch {}
  }
  const findings = [];
  const add = (severity, code, evidence) => findings.push({ severity, code, evidence, verification: 'METADATA_OR_STATIC_COUNTEREXAMPLE_NOT_RUNTIME_PASS' });
  const pending = migrations.filter(m => m.cloud.status === 'PENDING_NOT_EXECUTED');
  if (pending.length) add('high', 'PENDING_LOCAL_MIGRATIONS', pending.map(m => ({ version: m.version, file: m.file })));
  for (const migration of migrations.filter(m => m.statementCount === 0)) add('high', 'EMPTY_MIGRATION_FILE', { version: migration.version, file: migration.file });
  const gapVersions = pending.filter(m => m.cloud.insertionBeforeLatestCloudVersion).map(m => m.version);
  if (gapVersions.length) add('review', 'PENDING_VERSION_GAPS_BEFORE_LATEST_CLOUD_MIGRATION', { latestCloudVersion, gapVersions, requirement: 'Explicitly plan dependency order before any authorized application; no execution attempted' });
  const duplicateVersions = unique(migrations.filter((m, i) => migrations.findIndex(other => other.version === m.version) !== i).map(m => m.version));
  if (duplicateVersions.length) add('high', 'DUPLICATE_LOCAL_MIGRATION_VERSIONS', duplicateVersions);
  for (const m of migrations.filter(m => m.cloud.statementFingerprintMatch === false && !m.kycSpecific)) add('review', 'APPLIED_VERSION_SQL_FINGERPRINT_DIFFERS', { version: m.version, file: m.file, localOnlyStatements: m.cloud.localOnlyStatementHashes.length, cloudOnlyStatements: m.cloud.cloudOnlyStatementHashes.length, limit: 'Comments, statement segmentation and wrapper formatting may differ; compare statements before calling semantic drift' });
  for (const call of backendCalls.filter(c => c.status.startsWith('MISSING') || c.status === 'CLOUD_FUNCTION_WITHOUT_RUNTIME_EXECUTE')) add('high', call.status, call);
  for (const model of prisma.filter(m => !m.kycExcluded && (!m.tableExists || m.missingColumns.length || m.typeMismatches.length || m.nativeTypeMismatches.length || m.nullabilityMismatches.length || m.missingNamedIndexes.length || m.indexDefinitionMismatches.length))) add('high', 'PRISMA_CLOUD_METADATA_DRIFT', model);
  for (const migration of pending) for (const fn of migration.functions) {
    const live = (cloud.functions || []).filter(f => `${f.schema}.${f.name}` === fn.name && JSON.stringify(argumentTypes(f.signature)) === JSON.stringify(argumentTypes(fn.signature)));
    const renamed = migration.functionAliases.some(a => a.renamedFrom === fn.name && JSON.stringify(argumentTypes(a.signature)) === JSON.stringify(argumentTypes(fn.signature)));
    if (!fn.replace && live.length && !renamed) add('high', 'PENDING_CREATE_FUNCTION_SIGNATURE_ALREADY_EXISTS', { file: migration.file, function: fn.name, signature: fn.signature });
    if (fn.replace && live.length && !renamed) {
      const signatureWithoutDefaults = value => value.toLowerCase().replace(/\s+default\s+[^,]+/g, '').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').trim();
      if (live.some(f => signatureWithoutDefaults(f.signature) !== signatureWithoutDefaults(fn.signature))) add('review', 'REPLACEMENT_INPUT_ARGUMENT_NAMES_REQUIRE_REVIEW', { file: migration.file, function: fn.name, localSignature: fn.signature, cloudSignatures: live.map(f => f.signature) });
      if (live.some(f => JSON.stringify(argumentTypes(f.result)) !== JSON.stringify(argumentTypes(fn.result)))) add('high', 'REPLACEMENT_RETURN_TYPE_DIFFERS', { file: migration.file, function: fn.name, localResult: fn.result, cloudResults: live.map(f => f.result) });
    }
  }
  for (const migration of migrationGraph.filter(m => pending.some(p => p.version === m.version))) {
    const unresolved = migration.edges.filter(e => e.resolution === 'UNRESOLVED' || e.resolution === 'LATER_MIGRATION_REQUIRES_REVIEW');
    if (unresolved.length) add('review', 'PENDING_SQL_DEPENDENCY_REVIEW', { version: migration.version, edges: unresolved });
  }
  for (const fn of securityDefiners.filter(f => f.publicExecute || f.anonExecute || f.authenticatedExecute || !f.pinnedSearchPath)) add('high', 'SECURITY_DEFINER_PRIVILEGE_OR_PATH_REVIEW', fn);
  for (const table of securityTables.filter(t => t.schema === 'tnm_private' && t.grants.some(g => ['PUBLIC','anon','authenticated'].includes(g.grantee)))) add('high', 'PRIVATE_TABLE_CLIENT_GRANT', table);
  for (const table of securityTables.filter(t => !t.rls && t.grants.some(g => ['PUBLIC','anon','authenticated'].includes(g.grantee)))) add('high', 'NO_RLS_WITH_CLIENT_GRANT_OR_VIEW', table);
  if (configuredRole !== 'tnm_backend') add('high', configuredRole ? 'CONFIGURED_DATABASE_ROLE_NOT_RUNTIME_ROLE' : 'RUNTIME_DATABASE_CONFIGURATION_NOT_VERIFIED', { configuredRole, configurationSource, requiredRole: 'tnm_backend', secretValues: 'NOT_RECORDED' });
  // Keep reproducible metadata and hashes, never migration SQL bodies, connection strings or application rows.
  cloud.migrations = (cloud.migrations || []).map(({ statements, ...m }) => ({ ...m, statementHashes: m.statementHashes || normalizeSql((statements || []).join(';\n')).map(hash) }));
  cloud.functions = (cloud.functions || []).map(({ definition, ...f }) => ({ ...f, definitionSha256: f.definitionSha256 || hash(definition || ''), references: f.references || refs(definition || '') }));
  return { generatedAt: now, project: cloud.project, status: 'AUDITED_METADATA_MIGRATION_REPLAY_BLOCKED', guard: { cloudWrites: false, userDataQueries: false, docker: false, migrationExecution: false, kycChanges: false, secretsRecorded: false },
    limitations: ['No PostgreSQL migration replay or SQL compiler was run', 'Cloud column/index/policy snapshot comes from administrative MCP; runtime function metadata has separate evidence when --verify-runtime is used', 'Function name resolution does not prove argument coercion, overload choice or body execution', 'PLpgSQL dependencies include a conservative static scan; pg_depend does not resolve every procedural reference', 'KYC-specific migration versions are inventoried, implementation and behavior excluded', 'SQL fingerprints establish text differences only; pending dependencies need a disposable DB before compatibility can pass', 'Index comparison checks named index columns/order/uniqueness; predicate expression equivalence is not asserted'],
    summary: { localMigrations: migrations.length, appliedCloudMigrations: cloud.migrations.length, pendingMigrations: pending.length, functionsObserved: cloud.functions.length, tablesObserved: cloud.tables.length, columnsObserved: cloud.columns.length, indexesObserved: cloud.indexes.length, policiesObserved: cloud.policies.length, backendFunctionNames: backendCalls.length, prismaModelsCompared: prisma.length, findings: findings.length },
    findings, migrations, cloudVersionsMissingLocally: cloud.migrations.filter(m => !localVersions.has(m.version)).map(({ version, name }) => ({ version, name })), migrationGraph, backendCalls, prisma, securityDefiners, securityTables, cloudSnapshot: cloud,
    reference: 'https://supabase.com/docs/guides/database/postgres/row-level-security' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const previous = JSON.parse(await readFile(output, 'utf8'));
  const report = await buildAudit(previous.cloudSnapshot);
  report.runtime = process.argv.includes('--verify-runtime') || process.argv.includes('--probe-readonly') ? await verifyRuntime({ probes: process.argv.includes('--probe-readonly') }) : previous.runtime || { status: 'NOT_CHECKED' };
  if (report.runtime.probes) {
    const failed = report.runtime.probes.results.filter(p => p.status === 'READ_QUERY_FAILED');
    if (failed.length) report.findings.push({ severity: 'high', code: 'READ_ONLY_RUNTIME_PROBE_FAILURE', evidence: failed, verification: 'ACTUAL_RESTRICTED_ROLE_READ_ONLY_EXECUTION' });
    if (!report.runtime.probes.noWritePrivilegeObserved) report.findings.push({ severity: 'high', code: 'PROTECTED_TABLE_WRITE_DENIAL_NOT_ESTABLISHED', evidence: report.runtime.probes.protectedWritePrivileges, verification: 'ACTUAL_ROLE_PRIVILEGE_METADATA_NO_WRITES_ATTEMPTED' });
    report.summary.findings = report.findings.length;
  }
  if (report.runtime.functions) for (const call of report.backendCalls) {
    const matches = report.runtime.functions.filter(f => `${f.schema}.${f.name}` === call.name);
    call.nativeRuntime = { checkedAt: report.runtime.checkedAt, overloadsObserved: matches.length, executeGranted: matches.some(f => f.runtime_execute), status: matches.length ? 'METADATA_OBSERVED_NOT_INVOKED' : 'ABSENCE_OBSERVED' };
  }
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ output: path.relative(root, output).replaceAll('\\', '/'), status: report.status, ...report.summary }));
}
