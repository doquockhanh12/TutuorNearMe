// Explicit operator-only job; never imported by NestJS or started automatically.
import 'dotenv/config';
import { Client } from 'pg';
const target = 'gxplhjprdiomwdrmjwge';
const args = process.argv.slice(2);
if (
  args.some(
    (arg) =>
      !['--apply', '--dry-run'].includes(arg) &&
      !/^--after=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(arg),
  )
)
  throw new Error(
    'Use --dry-run (default) or --apply after approval, optionally --after=<previous nextCursor>. Each batch contains at most 20 addresses.',
  );
const apply = args.includes('--apply') && !args.includes('--dry-run');
const after = args.find((arg) => arg.startsWith('--after='))?.slice(8) || null;
const value =
  process.env.HERE_BACKFILL_DATABASE_URL || process.env.DATABASE_URL;
if (!value || !process.env.SUPABASE_URL)
  throw new Error('Local backend configuration is required');
let url, service;
try { url = new URL(value); service = new URL(process.env.SUPABASE_URL); }
catch { throw new Error('Invalid maintenance configuration; connection details are withheld'); }
if (
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  [...url.searchParams.keys()].some(key => ['host','hostaddr','port','user','username','password','database','dbname','options','ssl'].includes(key.toLowerCase())) ||
  service.hostname !== `${target}.supabase.co` ||
  !(
    url.hostname === `db.${target}.supabase.co` ||
    (url.hostname.endsWith('.pooler.supabase.com') &&
      decodeURIComponent(url.username).endsWith(`.${target}`))
  )
)
  throw new Error(
    'Backfill refuses any database outside the designated Staging project',
  );
const db = new Client({
  connectionString: value,
  connectionTimeoutMillis: 6000,
  query_timeout: 8000,
});
try {
  await db.connect();
  const { rows } = await db.query(
    `SELECT id,address_line,updated_at FROM public.user_addresses WHERE (latitude IS NULL OR longitude IS NULL OR updated_at<now()-interval '29 days') AND ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT 20`,
    [after],
  );
  const nextCursor = rows.length === 20 ? rows.at(-1).id : null;
  if (!apply) {
    console.log(
      JSON.stringify({
        dryRun: true,
        selected: rows.length,
        nextCursor,
        hereCalls: 0,
        writes: 0,
      }),
    );
  } else {
    if (!process.env.HERE_API_KEY)
      throw new Error(
        'HERE_API_KEY is required; do not place it in command arguments',
      );
    const permission = await db.query(
      "SELECT has_column_privilege(current_user,'public.user_addresses','latitude','UPDATE') AND has_column_privilege(current_user,'public.user_addresses','longitude','UPDATE') AND has_column_privilege(current_user,'public.user_addresses','updated_at','UPDATE') AS allowed",
    );
    if (!permission.rows[0]?.allowed)
      throw new Error(
        'Backfill requires a separately approved maintenance credential; runtime grants will not be widened',
      );
    const [{ConfigService}, {HereLocationService}] = await Promise.all([import('@nestjs/config'), import('../dist/common/here-location.service.js')]);
    const here = new HereLocationService(new ConfigService());
    let resolved = 0,
      changed = 0;
    for (const row of rows) {
      const point = await here.geocode(row.address_line);
      if (point) resolved++;
      // Failed revalidation clears stale coordinates; conditional update never overwrites a concurrent edit.
      const result = await db.query(
        'UPDATE public.user_addresses SET latitude=$1,longitude=$2,updated_at=clock_timestamp() WHERE id=$3 AND address_line=$4 AND updated_at=$5',
        [
          point?.lat ?? null,
          point?.lng ?? null,
          row.id,
          row.address_line,
          row.updated_at,
        ],
      );
      changed += result.rowCount || 0;
    }
    console.log(
      JSON.stringify({
        applied: true,
        selected: rows.length,
        resolved,
        changed,
        nextCursor,
      }),
    );
  }
} catch {
  console.error(
    'Address maintenance failed; check approved Staging configuration, permissions and provider availability. No credentials or addresses are logged.',
  );
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
