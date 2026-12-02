import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../../../supabase/migrations/20261130102000_tutor_rewards_v2_policy_math.sql', import.meta.url),
  'utf8',
);

describe('Rewards V2 Vietnam review calendar and platform fee calculations', () => {
  const db = new PGlite();

  beforeAll(async () => {
    await db.exec(`
      CREATE SCHEMA tnm_private;
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin;
      CREATE ROLE tnm_backend;
    `);
    await db.exec(migration);
  }, 30_000);

  afterAll(async () => { await db.close(); });

  it('finds the first review instant at or after qualification in Vietnam time', async () => {
    const cases = [
      ['2026-02-28T17:00:00.000Z', '2026-02-28T17:00:00.000Z'],
      ['2026-02-28T17:00:00.001Z', '2026-05-31T17:00:00.000Z'],
      ['2026-05-31T16:59:59.999Z', '2026-05-31T17:00:00.000Z'],
      ['2026-08-31T17:00:00.000Z', '2026-08-31T17:00:00.000Z'],
      ['2026-12-31T17:00:00.000Z', '2026-12-31T17:00:00.000Z'],
      ['2026-12-31T17:00:00.001Z', '2027-02-28T17:00:00.000Z'],
    ];
    for (const [qualifiedAt, expected] of cases) {
      const { rows } = await db.query<{ next_review: Date }>(
        'SELECT tnm_private.tutor_rewards_review_at($1::timestamptz) AS next_review', [qualifiedAt],
      );
      expect(rows[0].next_review.toISOString(), qualifiedAt).toBe(expected);
    }
  });

  it('preserves exact hundredths, handles 0 and the cap, and reserves the maximum combined allocation', async () => {
    const allocate = (fee: string, rate: number | null) => db.query(
      'SELECT * FROM tnm_private.tutor_rewards_allocation($1::numeric,$2::integer)', [fee, rate],
    );
    const cases = [
      ['0', null, ['0', '0', '0']],
      ['1', 3000, ['0', '0', '1']],
      ['5', 5000, ['3', '0', '2']],
      ['1000000000', 4000, ['400000000', '100000000', '500000000']],
      ['40000000000', 3000, ['4000000000', '8000000000', '28000000000']],
      ['40000000000', 4999, ['4000000000', '4000000', '35996000000']],
      ['40000000000', 5000, ['4000000000', '0', '36000000000']],
      ['40000000000', 8000, ['4000000000', '0', '36000000000']],
    ] as const;
    for (const [fee, rate, expected] of cases) {
      const { rows } = await allocate(fee, rate);
      expect(Object.values(rows[0]), `F=${fee} R=${rate}`).toEqual(expected);
    }
    for (const invalid of ['NaN', 'Infinity', '-Infinity', '-1', '2.5']) {
      await expect(allocate(invalid, 5000)).rejects.toMatchObject({ code: '22023' });
    }
    const { rows } = await db.query(`
      SELECT tnm_private.tutor_rewards_max_exposure(40000000000) AS exposure,
        count(*)::int AS samples, count(*) FILTER (
          WHERE reward_hundredths < 0 OR donation_hundredths < 0 OR retained_hundredths < 0
            OR reward_hundredths + donation_hundredths + retained_hundredths <> fee
            OR reward_hundredths > 4000000000 OR (rate >= 5000 AND donation_hundredths <> 0)
        )::int AS inconsistent
      FROM unnest(ARRAY[0,1,2,5,10000,1000000,40000000000]::numeric[]) fee
      CROSS JOIN generate_series(3000,8000) rate
      CROSS JOIN LATERAL tnm_private.tutor_rewards_allocation(fee,rate)
    `);
    expect(rows).toEqual([{ exposure: '12000000000', samples: 35_007, inconsistent: 0 }]);
  }, 30_000);

  it('samples 50,000 actual SQL draws and checks group probability and within-group bins', async () => {
    await db.exec(`
      CREATE TEMP TABLE reward_draw_sample(draw_group text, rate int);
      DO $sample$
        BEGIN
          FOR sample IN 1..50000 LOOP
            INSERT INTO reward_draw_sample SELECT draw_group,rate_bps FROM tnm_private.tutor_rewards_random_rate();
          END LOOP;
        END
      $sample$;
    `);
    const { rows } = await db.query<{
      draw_group: 'standard' | 'high';
      samples: number;
      min_rate: number;
      max_rate: number;
      bin_counts: number[];
    }>(`
      SELECT draw_group, sum(bin_count)::int AS samples, min(min_rate) AS min_rate,
        max(max_rate) AS max_rate, array_agg(bin_count ORDER BY bin) AS bin_counts
      FROM (
        SELECT draw_group,width_bucket(rate,CASE WHEN draw_group='standard' THEN 3000 ELSE 5000 END,
          CASE WHEN draw_group='standard' THEN 5000 ELSE 8001 END,4) AS bin,
          count(*)::int AS bin_count,min(rate) AS min_rate,max(rate) AS max_rate
        FROM reward_draw_sample GROUP BY 1,2
      ) bins GROUP BY draw_group ORDER BY draw_group
    `);
    const [high, standard] = rows;
    expect(rows).toHaveLength(2);
    expect(high.draw_group).toBe('high');
    expect(standard.draw_group).toBe('standard');
    expect(high.samples + standard.samples).toBe(50_000);
    expect(high.samples).toBeGreaterThanOrEqual(2_250);
    expect(high.samples).toBeLessThanOrEqual(2_750);
    expect(high.min_rate).toBeGreaterThanOrEqual(5000);
    expect(high.max_rate).toBeLessThanOrEqual(8000);
    expect(standard.min_rate).toBeGreaterThanOrEqual(3000);
    expect(standard.max_rate).toBeLessThanOrEqual(4999);
    for (const group of rows) {
      expect(group.bin_counts).toHaveLength(4);
      for (const count of group.bin_counts) {
        expect(count / group.samples).toBeGreaterThanOrEqual(0.20);
        expect(count / group.samples).toBeLessThanOrEqual(0.30);
      }
    }
  }, 30_000);
});
