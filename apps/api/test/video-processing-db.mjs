// Embedded PostgreSQL only. No credentials, application database or network access.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const modulePath = process.argv[2];
if (!modulePath) throw new Error('Pass the local @electric-sql/pglite/dist/index.js path');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const repository = new URL('../../../', import.meta.url);
const read = path => readFile(new URL(path, repository), 'utf8');
const db = new PGlite();
let migrationSha256;
let migrationGateAssertions = 0;
try {
  await db.exec(await read('apps/api/test/tutor-media-embedded-bootstrap.sql'));
  for (const migration of ['20261030174418_tutor_credential_uploads.sql',
    '20261030222159_tutor_credential_controlled_hard_delete.sql',
    '20261030222627_tutor_credential_finalizer_execute_acl.sql',
    '20261102041328_tutor_media_blind_review.sql', '20261102124724_tutor_video_processing_jobs.sql']) {
    const sql = await read(`supabase/migrations/${migration}`);
    if (migration.endsWith('_tutor_video_processing_jobs.sql')) {
      // A rejected migration must retain existing metadata and roll back its own DDL.
      await db.exec(`INSERT INTO public.users(id,role) VALUES('11111111-1111-4111-8111-111111111111','tutor');
        INSERT INTO public.tutor_profiles(id,user_id) VALUES('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111');
        INSERT INTO tnm_private.tutor_videos(id,tutor_id,file_name,mime_type,size_bytes,state)
        VALUES('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','Synthetic legacy media','video/mp4',1024,'approved');`);
      let rejected = false;
      try { await db.exec(sql); } catch (error) { if (error.code !== '55000') throw error; rejected = true; }
      await db.exec('ROLLBACK');
      if (!rejected) throw new Error('Migration accepted unsealed active legacy media');
      migrationGateAssertions++;
      const gate = await db.query(`SELECT
        (SELECT state='approved' FROM tnm_private.tutor_videos WHERE id='33333333-3333-4333-8333-333333333333') AS preserved,
        NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='tnm_private.tutor_videos'::regclass AND attname='storage_etag' AND NOT attisdropped) AS ddl_rolled_back`);
      if (!gate.rows[0].preserved || !gate.rows[0].ddl_rolled_back) throw new Error('Rejected migration altered legacy metadata or retained partial DDL');
      migrationGateAssertions += 2;
      await db.exec(`DELETE FROM tnm_private.tutor_videos WHERE id='33333333-3333-4333-8333-333333333333';
        DELETE FROM public.tutor_profiles WHERE id='22222222-2222-4222-8222-222222222222';
        DELETE FROM public.users WHERE id='11111111-1111-4111-8111-111111111111';`);
    }
    await db.exec(sql);
    if (migration.endsWith('_tutor_video_processing_jobs.sql')) migrationSha256 = createHash('sha256').update(sql).digest('hex');
  }
  await db.exec("SELECT set_config('tnm.embedded_sql_test','video-jobs',false)");
  const checks = await db.exec(await read('apps/api/test/video-processing-db.sql'));
  const assertions = checks.flatMap(result => result.rows).find(row => 'assertions' in row)?.assertions;
  const result = await db.query('SELECT count(*)::integer AS users FROM public.users');
  if (result.rows[0].users !== 0) throw new Error('Rollback left synthetic users behind');
  console.log(`PASS ${assertions + migrationGateAssertions} embedded video job SQL assertions: rollout gate, ownership, grants/RLS, replay, cap2/cap100, leases/retries, validators, canonical commit, orphan exclusion, rollback`);
  console.log(`Migration SHA256 ${migrationSha256}`);
  console.log('Local embedded SQL evidence only; no Storage, Cloud grants, HTTP auth or concurrent-session proof.');
} catch (error) {
  console.error('FAIL embedded video job SQL:', error.message, error.code, error.where);
  process.exitCode = 1;
} finally { await db.close(); }
