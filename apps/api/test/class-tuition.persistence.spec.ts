import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = readFileSync(new URL('../../../supabase/migrations/20261011063202_creator_owned_class_tuition_hardening.sql', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');

describe('creator tuition SQL contracts (static, not PostgreSQL execution)', () => {
  it('maps the actual canonical table with one-to-one owners', () => {
    const model = schema.match(/model class_listing_prices \{([\s\S]*?)\n\}/)![1];
    expect(model).toMatch(/class_post_id\s+String\? @unique @db.Uuid/);
    expect(model).toMatch(/tutor_offering_id\s+String\? @unique @db.Uuid/);
    expect(model).toContain('onDelete: Restrict, onUpdate: NoAction');
  });
  it('requires applied cloud prerequisites instead of recreating canonical prices', () => {
    expect(sql).toContain("to_regclass('public.class_listing_prices')");
    expect(sql).not.toMatch(/CREATE TABLE|DROP TABLE|DELETE FROM|TRUNCATE TABLE/i);
    expect(sql).not.toMatch(/\bauth\./);
  });
  it('retires subject tuition without replacing or deleting historical fees', () => {
    expect(sql).toContain('ALTER COLUMN fee_per_session_minor DROP NOT NULL');
    expect(sql).toContain('Subjects do not define tuition');
    expect(sql).not.toMatch(/UPDATE public.tutor_subjects SET/i);
  });
  it('serializes canonical price insertion on its owning listing', () => {
    expect(sql).toContain('WHERE id = NEW.tutor_offering_id FOR UPDATE');
    expect(sql).toContain('WHERE id = NEW.class_post_id FOR UPDATE');
  });
  it('protects financial/source snapshots in applications, offers, requests and lessons', () => {
    for (const table of ['class_applications', 'commercial_offers', 'tutoring_requests']) {
      expect(sql).toContain(`BEFORE UPDATE ON public.${table}`);
    }
    expect(sql).toContain('BEFORE INSERT OR UPDATE ON public.lessons');
    expect(sql).toContain('Lesson must snapshot the exact accepted request tuition');
    expect(sql).toContain('Request financial/source snapshot is immutable');
  });
  it('keeps privileged trigger functions private with a pinned search path', () => {
    expect(sql).toContain('SECURITY DEFINER SET search_path = pg_catalog');
    expect(sql).toContain('FROM PUBLIC, anon, authenticated, service_role');
    expect(sql).not.toMatch(/\bGRANT\b|DISABLE ROW LEVEL SECURITY|DISABLE TRIGGER/i);
  });
});

// Requires an explicitly authorized LOCAL disposable DB already migrated through this batch.
// Never falls back to DATABASE_URL, which may point at production.
const enabled = process.env.CLASS_TUITION_DB_TESTS === '1';
const url = process.env.CLASS_TUITION_TEST_DATABASE_URL;
describe.skipIf(!enabled)('creator tuition PostgreSQL execution (local DB opt-in)', () => {
  let pool: Pool;
  let tutorId: string;
  let disciplineId: string;
  let learnerId: string;
  let offeringId: string;
  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
      throw new Error('Only explicitly authorized LOCAL test PostgreSQL is permitted');
    }
    pool = new Pool({ connectionString: url, max: 4 });
    tutorId = (await pool.query("SELECT id FROM public.tutor_profiles ORDER BY id LIMIT 1")).rows[0]?.id;
    learnerId = (await pool.query("SELECT id FROM public.users WHERE role='learner' ORDER BY id LIMIT 1")).rows[0]?.id;
    disciplineId = (await pool.query('SELECT id FROM public.disciplines WHERE is_active ORDER BY id LIMIT 1')).rows[0]?.id;
    if (!tutorId || !learnerId || !disciplineId) throw new Error('Local test DB needs its existing learner/tutor/catalog fixtures');
    offeringId = randomUUID();
    // Only the empty draft fixture is committed; priced/financial test writes are always rolled back.
    await pool.query(`INSERT INTO public.tutor_offerings (id,tutor_id,discipline_id,title,status,session_minutes)
      VALUES ($1,$2,$3,'tuition integration test','draft',45)`, [offeringId, tutorId, disciplineId]);
  });
  afterAll(async () => {
    if (pool) {
      if (offeringId) await pool.query("DELETE FROM public.tutor_offerings WHERE id=$1 AND status='draft'", [offeringId]);
      await pool.end();
    }
  });
  async function rollbackTest(work: (client: PoolClient) => Promise<void>) {
    const client = await pool.connect();
    try { await client.query('BEGIN'); await work(client); }
    finally { await client.query('ROLLBACK'); client.release(); }
  }
  async function rejected(client: PoolClient, query: string, values: unknown[], reason: RegExp) {
    await client.query('SAVEPOINT expected_failure');
    await expect(client.query(query, values)).rejects.toThrow(reason);
    await client.query('ROLLBACK TO SAVEPOINT expected_failure');
  }
  async function price(client: PoolClient) {
    await client.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,220000)', [offeringId]);
  }

  it('stores immutable exact price and rejects update/delete', async () => rollbackTest(async (client) => {
    await price(client);
    expect((await client.query('SELECT fee_per_session_minor FROM public.class_listing_prices WHERE tutor_offering_id=$1', [offeringId])).rows[0].fee_per_session_minor).toBe('220000');
    await rejected(client, 'UPDATE public.class_listing_prices SET fee_per_session_minor=1 WHERE tutor_offering_id=$1', [offeringId], /immutable/i);
    await rejected(client, 'DELETE FROM public.class_listing_prices WHERE tutor_offering_id=$1', [offeringId], /immutable/i);
  }));
  it('prevents creator reassignment', async () => rollbackTest(async (client) => {
    await price(client);
    await rejected(client, 'UPDATE public.tutor_offerings SET tutor_id=$1 WHERE id=$2', [randomUUID(), offeringId], /creator\/currency is immutable/i);
  }));
  it('does not publish a Tutor class without canonical tuition', async () => rollbackTest(async (client) => {
    // The current moderation gate rejects a draft before the deferred tuition gate runs.
    await rejected(client, "UPDATE public.tutor_offerings SET status='active' WHERE id=$1", [offeringId], /Current Offering publication decision required/i);
    expect((await client.query('SELECT status FROM public.tutor_offerings WHERE id=$1', [offeringId])).rows[0].status).toBe('draft');
    // Exercise the actual deferred constraint independently on an operator-created row.
    // INSERT has no update-only moderation decision; no trigger or constraint is disabled.
    const independentId = randomUUID();
    await client.query(`INSERT INTO public.tutor_offerings (id,tutor_id,discipline_id,title,status,session_minutes)
      VALUES ($1,$2,$3,'tuition constraint probe','active',45)`, [independentId, tutorId, disciplineId]);
    await rejected(client, 'SET CONSTRAINTS ALL IMMEDIATE', [], /fixed creator-set fee/i);
  }));
  it('Learner class inserts fixed canonical fee and rejects mismatched applications', async () => rollbackTest(async (client) => {
    const result = await client.query(`INSERT INTO public.class_posts(learner_id,discipline_id,title,learning_goal,format,session_minutes,
      budget_mode,budget_min_minor,budget_max_minor,allow_negotiation)
      VALUES ($1,$2,'test class','test tuition','online',45,'fixed',220000,220000,false) RETURNING id`, [learnerId, disciplineId]);
    const classId = result.rows[0].id;
    expect((await client.query('SELECT fee_per_session_minor FROM public.class_listing_prices WHERE class_post_id=$1', [classId])).rows[0].fee_per_session_minor).toBe('220000');
    await rejected(client, 'UPDATE public.class_posts SET budget_min_minor=1,budget_max_minor=1 WHERE id=$1', [classId], /immutable/i);
    await rejected(client, `INSERT INTO public.class_applications(class_post_id,tutor_id,proposed_fee_minor,platform_fee_bps_snapshot)
      VALUES ($1,$2,1,1000)`, [classId, tutorId], /exact fee set by class creator/i);
  }));
  it('serializes concurrent price writes without changing the winning transaction fee', async () => {
    const a = await pool.connect(); const b = await pool.connect();
    try {
      await a.query('BEGIN'); await b.query('BEGIN');
      await price(a);
      await b.query("SET LOCAL lock_timeout = '200ms'");
      await expect(b.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,1)', [offeringId])).rejects.toMatchObject({ code: '55P03' });
      expect((await a.query('SELECT fee_per_session_minor FROM public.class_listing_prices WHERE tutor_offering_id=$1', [offeringId])).rows[0].fee_per_session_minor).toBe('220000');
    } finally { await a.query('ROLLBACK'); await b.query('ROLLBACK'); a.release(); b.release(); }
  });
});
