import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('notifies active Admin accounts once per overdue unresolved case and leaves the case unchanged', async () => {
  const database = new PGlite();
  try {
    await database.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend,authenticated;
      CREATE TABLE public.users(id integer PRIMARY KEY,role text,status text);
      CREATE TABLE public.notifications(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,recipient_id integer,type text,title text,body text);
      CREATE TABLE tnm_private.class_appeal_cases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        review_deadline_at timestamptz NOT NULL,resolved_at timestamptz,finalized_at timestamptz,revision integer DEFAULT 1);
      INSERT INTO tnm_private.class_appeal_cases(review_deadline_at,resolved_at,finalized_at) VALUES
        (statement_timestamp()-interval '1 minute',NULL,NULL),
        (statement_timestamp()+interval '1 hour',NULL,NULL),
        (statement_timestamp()-interval '1 hour',statement_timestamp(),NULL),
        (statement_timestamp()-interval '1 hour',statement_timestamp(),statement_timestamp());
    `);
    const migration = new URL('../../../../supabase/migrations/20261129100000_class_appeal_sla_notifications.sql', import.meta.url);
    await database.exec(readFileSync(migration, 'utf8'));
    const cases = await database.query('TABLE tnm_private.class_appeal_cases');
    const notify = async () => (await database.query<{sent:number}>('SELECT tnm_private.send_due_class_appeal_sla_warnings() AS sent')).rows[0].sent;
    expect(await notify()).toBe(0);
    await database.exec("INSERT INTO public.users VALUES (1,'admin','active'),(2,'admin','active'),(3,'admin','disabled'),(4,'learner','active')");
    await database.exec('SET ROLE tnm_backend');
    expect(await notify()).toBe(1);
    expect(await notify()).toBe(0);
    await database.exec('SET ROLE authenticated');
    await expect(notify()).rejects.toMatchObject({code:'42501'});
    await database.exec('RESET ROLE');
    expect((await database.query('SELECT recipient_id,type FROM public.notifications ORDER BY recipient_id')).rows).toEqual([
      {recipient_id:1,type:'class_appeal_sla_overdue'}, {recipient_id:2,type:'class_appeal_sla_overdue'},
    ]);
    expect((await database.query('TABLE tnm_private.class_appeal_cases')).rows).toEqual(cases.rows);
  } finally {
    await database.close();
  }
}, 60000);
