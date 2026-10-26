import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('operator backfill environment guard (no database or HERE request)', () => {
  const stage = 'gxplhjprdiomwdrmjwge';
  const run = (url: string, args: string[] = []) => spawnSync(process.execPath,
    [fileURLToPath(new URL('./here-address-maintenance.mjs', import.meta.url)), ...args], {
      encoding: 'utf8', timeout: 5000,
      env: { ...process.env, DOTENV_CONFIG_PATH: '__absent_here_guard_fixture__',
        SUPABASE_URL: `https://${stage}.supabase.co`, DATABASE_URL: url, HERE_BACKFILL_DATABASE_URL: url, HERE_API_KEY: '' },
    });
  it.each([
    'postgresql://synthetic:synthetic@db.pwvvbcmdgepxetczlbvg.supabase.co/postgres',
    `postgresql://synthetic:synthetic@db.${stage}.supabase.co/postgres?host=production.invalid`,
    `https://db.${stage}.supabase.co/postgres`,
  ])('refuses a wrong target, protocol or hidden connection override', url => {
    const result = run(url);
    expect(result.status).toBe(1); expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Backfill refuses any database outside the designated Staging project');
    expect(result.stderr).not.toContain(url);
  });
  it('does not echo malformed connection secrets or accept an unvalidated cursor', () => {
    const result = run('synthetic-secret-not-a-url');
    expect(result.status).toBe(1); expect(result.stderr).not.toContain('synthetic-secret-not-a-url');
    const cursor = run(`postgresql://synthetic:synthetic@db.${stage}.supabase.co/postgres`, ['--after=not-uuid']);
    expect(cursor.status).toBe(1); expect(cursor.stderr).toContain('Each batch contains at most 20 addresses');
  });
});
