import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, it, expect } from 'vitest';

describe('Existing private address owner trigger regression', () => {
  let db:PGlite;
  beforeAll(async()=>{
    db=new PGlite();
    // Initialize the embedded PostgreSQL engine in setup, outside the assertion deadline.
    await db.exec('SELECT 1');
  },60000);
  it('uses the correct record field for every table and still denies another owner', async () => {
    try {
      await db.exec(`CREATE TABLE public.user_addresses(id uuid,user_id uuid);
        CREATE TABLE public.class_posts(address_id uuid,learner_id uuid);
        CREATE TABLE public.tutoring_requests(address_id uuid,learner_id uuid);
        CREATE TABLE public.commercial_offers(address_id uuid,learner_user_id uuid);`);
      await db.exec(
        readFileSync(
          new URL(
            '../../../../supabase/migrations/20261107121812_attendance_address_owner_trigger_fix.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      );
      const address = '11111111-1111-4111-8111-111111111111',
        owner = '22222222-2222-4222-8222-222222222222';
      await db.query('INSERT INTO public.user_addresses VALUES($1,$2)', [
        address,
        owner,
      ]);
      for (const table of [
        'class_posts',
        'tutoring_requests',
        'commercial_offers',
      ]) {
        await db.exec(
          `CREATE TRIGGER owner_check BEFORE INSERT ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.validate_private_address_owner_v3()`,
        );
        await db.query(`INSERT INTO public.${table} VALUES($1,$2)`, [
          address,
          owner,
        ]);
        await expect(
          db.query(`INSERT INTO public.${table} VALUES($1,$2)`, [
            address,
            address,
          ]),
        ).rejects.toMatchObject({
          message: 'Address must belong to the learner',
        });
      }
    } finally {
      await db.close();
    }
  });
});
