import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const apiRequire = createRequire(resolve(repo, 'apps/api/package.json'));
const webRequire = createRequire(resolve(repo, 'apps/web/package.json'));
const { PGlite } = apiRequire('@electric-sql/pglite');
const { chromium } = webRequire('playwright');

test('TF-OPS-05 clock — API, settlement worker SQL and browser advance together', { timeout: 45_000 }, async () => {
  const db = await PGlite.create();
  const OriginalDate = Date;
  let browser;
  const requestId = '00000000-0000-4000-8000-000000000001';
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE tnm_private.class_financial_closeouts (request_id uuid PRIMARY KEY, closed_at timestamptz);
      CREATE TABLE tnm_private.class_financial_settlements (request_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
      CREATE FUNCTION tnm_private.class_settlement_post_clean(uuid) RETURNS uuid LANGUAGE sql AS
        'INSERT INTO tnm_private.class_financial_settlements VALUES ($1) RETURNING request_id';
    `);
    const migration = readFileSync(resolve(repo, 'supabase/migrations/20261128005736_handle_due_class_settlement_sandbox.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    await db.exec(migration);
    await db.query('INSERT INTO tnm_private.class_financial_closeouts VALUES ($1, $2)', [requestId, '2030-01-04T00:00:00Z']);
    const apiBuild = resolve(repo, process.env.TNM_S0_API_BUILD ?? 'apps/api/dist');
    const { HealthController } = await import(pathToFileURL(resolve(apiBuild, 'health/health.controller.js')));
    const api = new HealthController({ $queryRaw: () => db.query('SELECT 1') });
    browser = await chromium.launch({
      executablePath: process.env.TNM_S0_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      args: ['--disable-background-networking'],
    });
    const context = await browser.newContext({ timezoneId: 'Asia/Ho_Chi_Minh' });
    await context.route('**/*', (route) => route.abort());
    const page = await context.newPage();

    const boundary = OriginalDate.parse('2030-01-05T00:00:00Z');
    let frozen = boundary - 1;
    class FrozenDate extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : [frozen])); }
      static now() { return frozen; }
    }
    globalThis.Date = FrozenDate;
    for (const instant of [boundary - 1, boundary, boundary + 1]) {
      frozen = instant;
      await page.clock.setFixedTime(instant);
      const apiResponse = await api.checkDatabase();
      const pg = await db.query('SELECT clock_timestamp() AS now');
      assert.equal(OriginalDate.parse(apiResponse.timestamp), instant);
      assert.equal(pg.rows[0].now.getTime(), instant);
      assert.equal(await page.evaluate(() => Date.now()), instant);

      const worker = await db.query('SELECT * FROM tnm_private.try_settle_next_sandbox_class(NULL)');
      assert.deepEqual(worker.rows, instant > boundary ? [{ request_id: requestId, posted: true }] : []);
    }
    const repeat = await db.query('SELECT * FROM tnm_private.try_settle_next_sandbox_class(NULL)');
    assert.deepEqual(repeat.rows, []);
  } finally {
    globalThis.Date = OriginalDate;
    if (browser) await browser.close();
    await db.close();
  }
});
