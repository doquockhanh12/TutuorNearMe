// Isolated embedded PostgreSQL checks. Never connects to Supabase or an application DB.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const location = process.argv[2];
if (!location) throw new Error('Provide the installed PGlite module path');
const { PGlite } = await import(pathToFileURL(location).href);
const db = new PGlite();
const root = new URL('../../../', import.meta.url);
const source = (name) => readFile(new URL(name, root), 'utf8');
try {
  await db.exec(
    await source('apps/api/test/tutor-media-embedded-bootstrap.sql'),
  );
  for (const name of [
    '20261030174418_tutor_credential_uploads.sql',
    '20261030222159_tutor_credential_controlled_hard_delete.sql',
    '20261030222627_tutor_credential_finalizer_execute_acl.sql',
    '20261101155738_user_avatars_private_uploads.sql',
    '20261102041328_tutor_media_blind_review.sql',
    '20261102124724_tutor_video_processing_jobs.sql',
    '20261104035943_file_security_canonical_media.sql',
  ])
    await db.exec(await source(`supabase/migrations/${name}`));
  const results = await db.exec(
    await source('apps/api/test/file-security-db.sql'),
  );
  await db.exec("SELECT set_config('tnm.embedded_sql_test','file-security',false)");
  const reviewResults = await db.exec(
    await source('apps/api/test/file-security-review-db.sql'),
  );
  console.log(
    JSON.stringify({
      scope: 'embedded PostgreSQL only',
      assertions: results.flatMap((row) => row.rows),
      reviewAssertions: reviewResults.flatMap((row) => row.rows),
      result: 'PASS',
    }),
  );
} catch (error) {
  console.error(
    'FAIL file-security SQL',
    error.code,
    error.message,
    error.where,
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
