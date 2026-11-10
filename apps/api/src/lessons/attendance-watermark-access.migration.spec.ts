import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { it, expect } from 'vitest';

it('resolves watermark through authorized RPC when participant direct SELECT is hidden by RLS', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE tnm_backend;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
      CREATE SCHEMA tnm_private;GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE tnm_private.lesson_evidence(id uuid,lesson_id uuid,status text,purpose text,object_path text,watermark_object_path text);
      ALTER TABLE tnm_private.lesson_evidence ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON tnm_private.lesson_evidence TO tnm_backend;
      -- Explicit authorization dependency double; the existing production helper is preserved by the migration.
      CREATE FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN
       IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM $1::text THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
       RETURN (SELECT jsonb_build_object('object_path',object_path) FROM tnm_private.lesson_evidence WHERE id=$3 AND lesson_id=$2);
      END $$;
      INSERT INTO tnm_private.lesson_evidence VALUES('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','ready','attendance','original.png','watermark.png');`);
    await db.exec(
      readFileSync(
        new URL(
          '../../../../supabase/migrations/20261107122755_attendance_authorized_watermark_access.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    await db.exec('SET ROLE tnm_backend');
    const actor = '33333333-3333-4333-8333-333333333333';
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
    expect(
      (await db.query('SELECT * FROM tnm_private.lesson_evidence')).rows,
    ).toEqual([]);
    const result = await db.query<{
      data: { object_path: string; watermark_object_path: string };
    }>('SELECT tnm_private.lesson_evidence_access($1,$2,$3) data', [
      actor,
      '22222222-2222-4222-8222-222222222222',
      '11111111-1111-4111-8111-111111111111',
    ]);
    expect(result.rows[0].data).toEqual({
      object_path: 'original.png',
      watermark_object_path: 'watermark.png',
    });
    await expect(
      db.query(
        'SELECT tnm_private.lesson_evidence_access_before_watermark($1,$2,$3)',
        [actor, actor, actor],
      ),
    ).rejects.toMatchObject({ code: '42501' });
  } finally {
    await db.close();
  }
}, 20000);
