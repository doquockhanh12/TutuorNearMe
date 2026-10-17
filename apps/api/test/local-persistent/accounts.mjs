import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { adminToken, loadContext, pool } from './runtime.mjs';

export const seedVersion = 'persistent-v1';
export async function assertFixtureContext(ctx) {
  const trusted = await loadContext();
  for (const key of ['environmentId', 'namespace', 'adminDatabaseUrl', 'runtimeDatabaseUrl', 'authUrl', 'supabaseUrl', 'accountsPath', 'artifactDir']) {
    if (ctx[key] !== trusted[key]) throw new Error(`Refusing untrusted local fixture context: ${key}`);
  }
}
export function fixtureId(ctx, key) {
  const hex = createHash('sha256').update(`${ctx.namespace}:${seedVersion}:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function writeAccounts(ctx, accounts) {
  mkdirSync(dirname(ctx.accountsPath), { recursive: true });
  const temporary = `${ctx.accountsPath}.tmp`;
  writeFileSync(temporary, JSON.stringify({ namespace: ctx.namespace, environmentId: ctx.environmentId,
    seedVersion, warning: 'SYNTHETIC LOCAL TEST IDENTITIES — TEST MONEY HAS NO REAL VALUE', accounts }, null, 2), { mode: 0o600 });
  renameSync(temporary, ctx.accountsPath);
}
export function readAccounts(ctx) {
  const manifest = JSON.parse(readFileSync(ctx.accountsPath, 'utf8'));
  assert.equal(manifest.environmentId, ctx.environmentId, 'Account environment mismatch');
  assert.equal(manifest.namespace, ctx.namespace, 'Account namespace mismatch');
  assert.equal(manifest.seedVersion, seedVersion, 'Account seed version mismatch');
  return manifest.accounts;
}
const family = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ'];
const names = ['Minh An', 'Hoài Bình', 'Gia Chi', 'Nhật Dương', 'Bảo Hà', 'Khánh Linh', 'Tuấn Minh', 'Diệu Ngọc', 'Thanh Phúc', 'Mai Quỳnh'];
function planned(ctx) {
  return ['learner', 'tutor'].flatMap(role => Array.from({ length: 20 }, (_, offset) => {
    const n = offset + 1;
    const kyc = role === 'learner' ? n <= 7 ? 'verified' : n <= 12 ? 'unverified' : n <= 16 ? 'pending' : 'rejected'
      : n <= 12 ? 'verified' : n <= 15 ? 'unverified' : n <= 18 ? 'pending' : 'rejected';
    const moderation = role === 'tutor' ? n <= 7 ? 'approved' : n <= 10 ? 'pending' : n <= 12 || n >= 19 ? 'rejected' : 'pending' : undefined;
    const status = role === 'learner' ? n === 7 ? 'suspended' : n === 18 ? 'disabled' : n === 19 ? 'deactivated' : 'active'
      : n === 18 ? 'suspended' : n === 19 ? 'disabled' : n === 20 ? 'deactivated' : 'active';
    const email = `${role}${String(n).padStart(2, '0')}@example.test`;
    return { id: fixtureId(ctx, `user:${email}`), userId: fixtureId(ctx, `user:${email}`), role, email, kyc, moderation, status,
      name: `${family[offset % 10]} ${names[(offset + (role === 'tutor' ? 3 : 0)) % 10]} (giả lập ${String(n).padStart(2, '0')})`,
      dateOfBirth: `${role === 'tutor' ? 1990 + offset % 10 : 2003 + offset % 5}-05-12`,
      ...(role === 'tutor' ? { tutorId: fixtureId(ctx, `tutor:${email}`) } : {}) };
  }));
}

export async function seedAccounts(ctx) {
  await assertFixtureContext(ctx);
  const saved = existsSync(ctx.accountsPath) ? readAccounts(ctx) : [];
  const expected = planned(ctx);
  const accounts = expected.map(account => {
    const old = saved.find(row => row.email === account.email);
    if (old) { assert.equal(old.id, account.id); assert.equal(typeof old.password, 'string'); }
    return { ...account, ...old, password: old?.password ?? `Tnm!${randomBytes(24).toString('base64url')}9a` };
  });
  assert.equal(new Set(accounts.map(row => row.password)).size, 40, 'Every test account needs a unique password');
  // Persist each generated credential before Auth creation so an interruption never loses its password.
  writeAccounts(ctx, accounts);
  const token = await adminToken(ctx), db = pool(ctx), created = [];
  let committed = false;
  try {
    for (const account of accounts) {
      if (account.authUserId) {
        const response = await fetch(`${ctx.authUrl}/admin/users/${account.authUserId}`, { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(response.status, 200, `Existing Auth identity lookup failed (${response.status})`);
        const user = await response.json(); assert.equal(user.email, account.email);
        assert.equal(user.app_metadata?.local_test_environment, ctx.environmentId, 'Auth identity is outside fixture namespace');
        continue;
      }
      const interrupted = (await db.query('SELECT id,raw_app_meta_data FROM auth.users WHERE lower(email)=lower($1)', [account.email])).rows;
      if (interrupted.length) {
        assert.equal(interrupted.length, 1);
        assert.equal(interrupted[0].raw_app_meta_data?.local_test_environment, ctx.environmentId, 'Refusing an Auth identity outside this fixture');
        assert.equal(interrupted[0].raw_app_meta_data?.fixture_namespace, ctx.namespace);
        account.authUserId = interrupted[0].id;
        writeAccounts(ctx, accounts);
        continue;
      }
      const response = await fetch(`${ctx.authUrl}/admin/users`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: account.email, password: account.password, email_confirm: true,
          app_metadata: { local_test_environment: ctx.environmentId, fixture_namespace: ctx.namespace },
          user_metadata: { display_name: account.name, synthetic: true } }),
      });
      if (response.status !== 200) throw new Error(`Local Auth account creation failed: HTTP ${response.status}; existing identities are never overwritten`);
      account.authUserId = (await response.json()).id;
      created.push(account);
      writeAccounts(ctx, accounts);
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const account of accounts) {
        await client.query(`INSERT INTO public.users(id,auth_user_id,role,full_name,display_name,email,status,date_of_birth,metadata,deactivated_at)
          VALUES($1,$2,$3,$4,$4,$5,$6::varchar,$7,$8::jsonb,CASE WHEN $6::varchar='deactivated' THEN now() ELSE NULL END)
          ON CONFLICT(id) DO NOTHING`, [account.id, account.authUserId, account.role, account.name, account.email,
          account.status, account.dateOfBirth, JSON.stringify({ fixture_namespace: ctx.namespace, seed_version: seedVersion,
            synthetic: true, region: 'Khu vực mô phỏng A', learning_goal: 'Củng cố kiến thức và luyện tập chủ động', gender: account.id.endsWith('0') ? 'female' : 'unspecified' })]);
        const row = (await client.query('SELECT auth_user_id,role,metadata FROM public.users WHERE id=$1', [account.id])).rows[0];
        assert.equal(row.auth_user_id, account.authUserId); assert.equal(row.role, account.role);
        assert.equal(row.metadata.fixture_namespace, ctx.namespace, 'Existing user is not owned by this fixture');
        if (account.role === 'learner') await client.query('INSERT INTO public.learner_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING', [account.id]);
        else await client.query(`INSERT INTO public.tutor_profiles(id,user_id,public_slug,moderation_status,university,major,bio,teaching_approach,
          experience_months,approved_at,rejected_at,rejection_reason)
          VALUES($1,$2,$3,$4::varchar,'Đại học Mô phỏng — dữ liệu kiểm thử','Sư phạm tổng hợp',
          'Hồ sơ tổng hợp chỉ dùng kiểm thử local, không đại diện người thật.',
          'Giải thích theo từng bước, luyện bài và phản hồi sau buổi học.',$5,
          CASE WHEN $4::varchar='approved' THEN now() ELSE NULL END,CASE WHEN $4::varchar='rejected' THEN now() ELSE NULL END,
          CASE WHEN $4::varchar='rejected' THEN 'TEST FIXTURE: hồ sơ chưa đáp ứng yêu cầu mô phỏng' ELSE NULL END)
          ON CONFLICT(id) DO NOTHING`, [account.tutorId, account.id, `${seedVersion}-${account.email.split('@')[0]}`, account.moderation,
          12 + Number(account.email.match(/\d+/)[0]) * 3]);
        if (account.kyc !== 'unverified') {
          const documentId = fixtureId(ctx, `identity:${account.email}`);
          const hash = createHash('sha256').update(`NOT-A-DOCUMENT:${ctx.environmentId}:${account.email}`).digest();
          await client.query(`INSERT INTO public.user_identity_documents(id,user_id,document_type,storage_key,
            document_number_ciphertext,document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,
            mime_type,size_bytes,sha256,verification_status,verification_method,verified_at,rejection_reason)
            VALUES($1,$2,'other',$3,$4,$5,1,$6,$7,'application/x-tnm-synthetic-fixture',1,$8,$9::varchar,
            'local_test_fixture',CASE WHEN $9::varchar='verified' THEN now() ELSE NULL END,
            CASE WHEN $9::varchar='rejected' THEN 'LOCAL SYNTHETIC REJECTION — no provider interaction' ELSE NULL END)
            ON CONFLICT(id) DO NOTHING`, [documentId, account.id, `local-fixture/NOT-A-REAL-ID/${account.email}`,
            Buffer.from(`NOT-ENCRYPTED-PII:LOCAL-FIXTURE:${account.email}`), hash, account.name, account.dateOfBirth,
            hash.toString('hex'), account.kyc]);
          if (account.kyc === 'rejected') await client.query(`UPDATE public.users SET identity_verification_status='rejected'
            WHERE id=$1 AND identity_verification_status='unverified'`, [account.id]);
        }
      }
      await client.query('COMMIT'); committed = true;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  } catch (error) {
    if (!committed) for (const account of created.reverse()) {
      const response = await fetch(`${ctx.authUrl}/admin/users/${account.authUserId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) delete account.authUserId;
    }
    writeAccounts(ctx, accounts);
    throw error;
  } finally { await db.end(); }
  ctx.users = accounts;
  return accounts;
}

export async function verifyAccounts(ctx) {
  await assertFixtureContext(ctx);
  const accounts = readAccounts(ctx), db = pool(ctx);
  try {
    assert.equal(accounts.length, 40);
    const authCount = (await db.query(`SELECT count(*)::int AS count FROM auth.users
      WHERE raw_app_meta_data->>'local_test_environment'=$1`, [ctx.environmentId])).rows[0].count;
    assert.equal(authCount, 40, 'Fixture must not leave orphan Auth users');
    const identities = (await db.query(`SELECT count(*)::int AS count FROM auth.identities i JOIN auth.users a ON a.id=i.user_id
      WHERE a.raw_app_meta_data->>'local_test_environment'=$1 AND i.provider='email'`, [ctx.environmentId])).rows[0].count;
    assert.equal(identities, 40, 'Every local Auth account needs its real email identity');
    const rows = (await db.query(`SELECT u.id,u.auth_user_id,u.email,u.role,u.status,u.identity_verification_status AS kyc,
      t.id AS tutor_id,t.moderation_status AS moderation,l.user_id AS learner_profile_id,a.id AS auth_id
      FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id LEFT JOIN public.tutor_profiles t ON t.user_id=u.id
      LEFT JOIN public.learner_profiles l ON l.user_id=u.id WHERE u.metadata->>'fixture_namespace'=$1 ORDER BY u.email`, [ctx.namespace])).rows;
    assert.equal(rows.length, 40);
    for (const account of accounts) {
      const row = rows.find(row => row.id === account.id);
      assert.ok(row); assert.equal(row.email, account.email); assert.equal(row.auth_id, account.authUserId);
      assert.equal(row.role, account.role); assert.equal(row.kyc, account.kyc); assert.equal(row.status, account.status);
      if (account.role === 'tutor') { assert.equal(row.tutor_id, account.tutorId); assert.equal(row.moderation, account.moderation); }
      else assert.equal(row.learner_profile_id, account.id);
      const response = await fetch(`${ctx.authUrl}/token?grant_type=password`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password }) });
      assert.equal(response.status, 200, `Real GoTrue login failed for ${account.email}: HTTP ${response.status}`);
      const session = await response.json(); assert.equal(session.user.id, account.authUserId);
      assert.equal(typeof session.access_token, 'string');
    }
    ctx.users = accounts;
    return { accounts: 40, learners: 20, tutors: 20, authIdentities: identities, realAuthLogins: 40,
      kyc: rows.reduce((counts, row) => { const key = `${row.role}:${row.kyc}${row.moderation ? `:${row.moderation}` : ''}`;
        counts[key] = (counts[key] ?? 0) + 1; return counts; }, {}),
      statuses: rows.reduce((counts, row) => { counts[row.status] = (counts[row.status] ?? 0) + 1; return counts; }, {}) };
  } finally { await db.end(); }
}
