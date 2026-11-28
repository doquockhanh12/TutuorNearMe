import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const [owner, other, group, grade, primary, university, archive, successor] = Array.from({length: 8}, randomUUID);
const migration = readFileSync(new URL(
  '../../../../supabase/migrations/20261128005405_learner_student_profile.sql', import.meta.url,
), 'utf8');
const adult = {
  fullName: '  Học  viên thử  ',
  ageCategory: 'adult',
  schoolAttendance: 'not_enrolled',
  authorizedToEnroll: true,
  voluntaryParticipation: true,
};
const enrolled = {
  ...adult,
  ageCategory: 'minor',
  schoolAttendance: 'enrolled',
  educationLevelId: grade,
  schoolId: primary,
  guardianConsent: true,
};

describe('private Learner student declaration', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend, authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text, legal_name text);
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, metadata jsonb);
      CREATE TABLE public.learner_profiles(user_id uuid PRIMARY KEY);
      CREATE TABLE public.education_levels(id uuid PRIMARY KEY, parent_id uuid, code text, name text,
        is_active boolean, is_selectable boolean);
      CREATE TABLE tnm_private.school_catalog(id uuid PRIMARY KEY, school_name text, status text, revision integer,
        school_levels text[], successor_id uuid);
      CREATE FUNCTION tnm_private.school_catalog_resolve(p_id uuid) RETURNS uuid LANGUAGE sql AS $$
        WITH RECURSIVE lineage AS (
          SELECT id, successor_id FROM tnm_private.school_catalog WHERE id=p_id
          UNION
          SELECT s.id,s.successor_id FROM tnm_private.school_catalog s JOIN lineage l ON s.id=l.successor_id
        ) SELECT id FROM lineage WHERE successor_id IS NULL
      $$;
      INSERT INTO public.users VALUES ('${owner}','learner','active','Tên pháp lý chủ tài khoản'),
        ('${other}','learner','active','Tài khoản độc lập');
      INSERT INTO public.learner_profiles VALUES ('${owner}'),('${other}');
      INSERT INTO public.education_levels VALUES ('${group}',NULL,'PRIMARY','Tiểu học',true,false),
        ('${grade}','${group}','GRADE_3','Lớp 3',true,true);
      INSERT INTO tnm_private.school_catalog VALUES
        ('${primary}','Trường chuẩn','active',5,ARRAY['PRIMARY','LOWER_SECONDARY'],NULL),
        ('${university}','Đại học','active',1,ARRAY['UNIVERSITY'],NULL),
        ('${archive}','Trường cũ','archived',2,ARRAY['PRIMARY'],NULL),
        ('${successor}','Trường kế thừa','active',9,ARRAY['PRIMARY'],NULL);
    `);
    await db.exec(migration);
  }, 60_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec('BEGIN; SET LOCAL ROLE tnm_backend');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [owner]);
  });
  afterEach(async () => { await db.exec('ROLLBACK'); });

  const write = (data: object | null, actor = owner) => db.query(
    'SELECT tnm_private.learner_student_profile_replace($1,$2::jsonb)', [actor, JSON.stringify(data)],
  );
  const read = (actor = owner) => db.query<{ profile: Record<string, unknown> | null }>(
    'SELECT tnm_private.learner_student_profile_for_owner($1) AS profile', [actor],
  );
  const reject = async (work: () => Promise<unknown>, code = '22023') => {
    await db.exec('SAVEPOINT reject');
    await expect(work()).rejects.toMatchObject({ code });
    await db.exec('ROLLBACK TO SAVEPOINT reject');
  };

  it('normalizes the actual student name, preserves the legal owner name and clears optional saved data', async () => {
    expect((await read()).rows[0].profile).toBeNull();
    await write(adult);
    await write(adult);
    expect((await read()).rows[0].profile).toMatchObject({
      fullName: 'Học viên thử', schoolId: null, educationLevelId: null, guardianConsent: null, revision: 1,
    });
    await write(null);
    expect((await read()).rows[0].profile).toBeNull();
    await db.exec('RESET ROLE');
    expect((await db.query('SELECT legal_name FROM public.users WHERE id=$1', [owner])).rows)
      .toEqual([{ legal_name: 'Tên pháp lý chủ tài khoản' }]);
    expect((await db.query('SELECT metadata FROM public.audit_logs ORDER BY (metadata->>\'revision\')::integer')).rows)
      .toEqual([{ metadata: { revision: 1, cleared: false } }, { metadata: { revision: 2, cleared: true } }]);
  });

  it('requires authority, independence from the owner, guardian permission, and an active matching selected school', async () => {
    await reject(() => write({...enrolled, authorizedToEnroll: false}));
    await reject(() => write({...enrolled, voluntaryParticipation: false}));
    await reject(() => write({...enrolled, guardianConsent: false}));
    await reject(() => write({...enrolled, schoolId: university}));
    await reject(() => write({...enrolled, schoolId: archive}));
    await reject(() => write({...enrolled, schoolId: 'Trường tự nhập'}));
    await reject(() => write({...enrolled, educationLevelId: group}));
    await reject(() => write({...adult, schoolId: primary}));
    await reject(() => write({...enrolled, schoolName: 'Tên tự nhập'}));
    await reject(() => write(enrolled, other), '42501');
    await reject(() => read(other), '42501');
    await write(enrolled);
    expect((await read()).rows[0].profile).toMatchObject({
      schoolId: primary, schoolName: 'Trường chuẩn', schoolCatalogRevision: 5,
      educationLevelId: grade, educationLevelName: 'Lớp 3',
    });
  });

  it('exposes only normalized non-PII admission facts and follows a catalog successor', async () => {
    await write(enrolled);
    await reject(() => db.query('SELECT * FROM tnm_private.learner_student_declaration_for_admission($1)', [owner]), '42501');
    await db.exec('RESET ROLE');
    await db.query("UPDATE tnm_private.school_catalog SET status='archived',successor_id=$2,revision=revision+1 WHERE id=$1",
      [primary, successor]);
    const admission = () => db.query('SELECT * FROM tnm_private.learner_student_declaration_for_admission($1)', [owner]);
    const result = (await admission()).rows[0];
    expect(result).toMatchObject({
      declaration_revision: 1, education_level_code: 'GRADE_3',
      submitted_school_id: primary, submitted_school_revision: 6,
      canonical_school_id: successor, canonical_school_revision: 9, current_catalog_valid: true,
    });
    expect(JSON.stringify(result)).not.toMatch(/Học viên thử|full_name|guardian/);
    await db.query("UPDATE tnm_private.school_catalog SET status='archived' WHERE id=$1", [successor]);
    expect((await admission()).rows[0]).toMatchObject({ current_catalog_valid: false });
  });
});
