import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { startPortableAuthProfile } from './gotrue-profile.mjs';

const migration = '20261207100000_auth_uid_password_storage.sql';
const root = new URL('../../../../../', import.meta.url);
const hash = (char) => `$tnm$scrypt$v1$n=131072,r=8,p=1$${char.repeat(43)}$${char.repeat(86)}`;
const legacyBcrypt = `$2b$04$${'C'.repeat(53)}`;
const one = async (db, query, parameters) => (await db.query(query, parameters)).rows[0];

async function seed(db, scenario, records) {
  const uid = randomUUID();
  const email = `${scenario}@example.test`;
  await db.query(`INSERT INTO auth.users(id,aud,role,email,phone,email_confirmed_at,phone_confirmed_at,encrypted_password,created_at,updated_at)
    VALUES($1,'authenticated','authenticated',$2,$3,now(),now(),$4,now(),now())`,
  [uid,email,scenario === 'conflict' ? '12025550175' : '12025550176',`$2b$04$${'A'.repeat(53)}`]);
  const ids = [];
  for (const [index,role] of ['learner','tutor'].entries()) {
    const id = randomUUID();
    ids.push(id);
    await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
      VALUES($1,$2,$3,$4,'Synthetic Fixture','Synthetic Fixture')`, [id,uid,role,`${scenario}_${role}`]);
    await db.query(`INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)`, [id,records[index]]);
    await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method) VALUES($1,'email_password')`, [id]);
  }
  return { uid,email,ids };
}

test('UID storage preserves consistent credentials and stages legacy reset without removing role grants', { timeout: 180_000 }, async () => {
  let legacy, consistent;
  const preservedSession = randomUUID();
  const profile = await startPortableAuthProfile({ beforeMigration: async (name, db) => {
    if (name !== migration) return;
    legacy = await seed(db, 'conflict', [hash('A'),hash('B')]);
    consistent = await seed(db, 'consistent', [legacyBcrypt,legacyBcrypt]);
    const legacyGrant = await one(db, 'SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1', [legacy.ids[0]]);
    await db.query(`SELECT tnm_private.auth_v5_session_open($1,$2,1,1,$3,$4,$5)`,
      [legacy.ids[0],legacyGrant.id,randomUUID(),randomUUID(),'e'.repeat(64)]);
    const consistentGrant = await one(db, 'SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1', [consistent.ids[0]]);
    await db.query(`SELECT tnm_private.auth_v5_session_open($1,$2,1,1,$3,$4,$5)`,
      [consistent.ids[0],consistentGrant.id,preservedSession,randomUUID(),'f'.repeat(64)]);

    const sql = await readFile(new URL(`supabase/migrations/${name}`, root), 'utf8');
    await assert.rejects(db.query(sql), { code: '55000' });
    await db.query('ROLLBACK');
    assert.equal((await one(db, `SELECT count(*)::int AS count FROM tnm_private.account_auth_state WHERE account_id=ANY($1::uuid[]) AND password_record IS NOT NULL`, [legacy.ids])).count, 2);

    const cleanup = await readFile(new URL('apps/api/test/auth-web-uid-staging-cleanup.sql', root), 'utf8');
    await db.query('BEGIN');
    await assert.rejects(db.query(cleanup), { code: '42501' });
    await db.query('ROLLBACK');
    await db.query("BEGIN; SELECT set_config('tnm.auth_staging_cleanup_ref','gxplhjprdiomwdrmjwge',true)");
    await db.query(cleanup);
    assert.equal((await one(db,'SELECT count(*)::int AS count FROM legacy_uid_password_reset')).count, 1);
    await db.query('COMMIT');
  } });

  try {
    const db = profile.operator;
    assert.deepEqual(await one(db, `SELECT
      (SELECT count(*)::int FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$1) AS legacy_credentials,
      (SELECT count(*)::int FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$2) AS consistent_credentials,
      (SELECT count(s.password_record)::int FROM tnm_private.account_auth_state s WHERE s.account_id=ANY($3::uuid[])) AS role_credentials,
      (SELECT count(*)::int FROM tnm_private.account_login_grants g WHERE g.account_id=ANY($3::uuid[]) AND g.enabled) AS preserved_grants,
      (SELECT encrypted_password IS NULL FROM auth.users WHERE id=$1) AS legacy_provider_password_cleared,
      (SELECT count(*)::int FROM public.app_session_bindings WHERE auth_user_id=$1 AND revoked_at IS NULL) AS legacy_live_sessions,
      NOT has_table_privilege('tnm_backend','tnm_private.auth_uid_passwords','SELECT') AS private`,
    [legacy.uid,consistent.uid,[...legacy.ids,...consistent.ids]]), {
      legacy_credentials: 0, consistent_credentials: 1, role_credentials: 0, preserved_grants: 4,
      legacy_provider_password_cleared: true, legacy_live_sessions: 0, private: true,
    });

    const passwordCandidateCount = async email => (await one(db, `SELECT count(*)::int AS count
      FROM tnm_private.auth_v5_password_candidates('email_password',$1)`, [email])).count;
    assert.equal(await passwordCandidateCount(legacy.email), 0);
    assert.equal(await passwordCandidateCount(consistent.email), 2);
    assert.equal((await one(db, 'SELECT account_id FROM tnm_private.auth_v5_session_lookup($1)', [preservedSession])).account_id, consistent.ids[0]);
    const siblingGrant = await one(db, 'SELECT id FROM tnm_private.account_login_grants WHERE account_id=$1', [consistent.ids[1]]);
    const switched = await one(db, `SELECT tnm_private.auth_v5_session_switch($1,$2,$3,1,1,$4,$5,$6,$7) AS session`,
      [preservedSession,consistent.ids[1],siblingGrant.id,randomUUID(),randomUUID(),'b'.repeat(64),hash('C')]);
    assert.equal(switched.session.accountId, consistent.ids[1]);
    assert.equal((await one(db, 'SELECT password_record=$2 AS unchanged FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$1',
      [consistent.uid,legacyBcrypt])).unchanged, true);
    await assert.rejects(db.query('INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES($1,$2)',
      [consistent.uid,hash('E')]), { code: '23505' });
    const recovery = await one(db, `SELECT * FROM tnm_private.auth_v5_recovery_target('email',$1,'learner')`, [legacy.email]);
    assert.equal(recovery.account_id, legacy.ids[0]);
    await db.query(`SELECT tnm_private.auth_v5_password_reset($1,$2,$3,$4,$5,$6,'email_password',$7)`,
      [recovery.account_id,legacy.uid,recovery.credential_revision,hash('D'),randomUUID(),'d'.repeat(64),legacy.email]);
    assert.equal(await passwordCandidateCount(legacy.email), 2);
    assert.equal((await one(db, `SELECT count(*)::int AS count FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$1`, [legacy.uid])).count, 1);
    await assert.rejects(db.query(`UPDATE tnm_private.account_auth_state SET password_record=$1,credential_revision=credential_revision+1 WHERE account_id=$2`,
      [hash('E'),legacy.ids[0]]), { code: '23514' });
  } finally { await profile.stop(); }
});
