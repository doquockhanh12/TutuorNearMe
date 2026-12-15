import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Pool } from 'pg';

// Test only. The runner mounts this one directory read-only into a fresh
// PostgreSQL container. Never set the machine clock or rewrite a lesson date.
export async function withDisposableDatabaseTime<T>(admin: Pool, target: Date, test: () => Promise<T>): Promise<T> {
  const root = process.env.AUTH02_TEST_CLOCK_DIR ?? '';
  const run = process.env.AUTH02_TEST_RUN_ID;
  const url = new URL(admin.options.connectionString ?? '');
  if (!root || !run?.startsWith('auth02-disposable-') || url.hostname !== '127.0.0.1' ||
      url.pathname !== '/auth02_test' || url.username !== 'supabase_admin' ||
      readFileSync(join(root, 'run'), 'utf8') !== run ||
      (await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows[0]?.run_id !== run) {
    throw new Error('Clock only supported by this run’s disposable PostgreSQL container');
  }
  const offset = Math.ceil((target.getTime() - Date.now()) / 1000);
  if (!Number.isFinite(offset) || offset <= 0 || offset > 5 * 86400 ||
      readFileSync(join(root, 'offset'), 'ascii').trim() !== '+0') throw new Error('Invalid test clock offset');
  async function setOffset(seconds: number) {
    writeFileSync(join(root, 'next'), '+' + seconds + '\n');
    renameSync(join(root, 'next'), join(root, 'offset'));
    for (let attempt = 0; attempt < 50; attempt++) {
      await wait(100);
      const { rows } = await admin.query('SELECT clock_timestamp() AS now');
      if (Math.abs(rows[0].now.getTime() - Date.now() - seconds * 1000) < 2000) {
        // Allow other PostgreSQL processes one cache interval to observe the change.
        await wait(1100);
        return;
      }
    }
    throw new Error('Disposable PostgreSQL clock did not observe the requested offset');
  }
  try {
    await setOffset(offset);
    return await test();
  } finally {
    await setOffset(0);
  }
}
