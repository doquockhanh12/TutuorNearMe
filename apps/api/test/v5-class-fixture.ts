import type { Pool } from 'pg';
import { expect } from 'vitest';

export async function acceptRoleTerms(admin: Pool, userId: string, tutorId?: string) {
  const role = tutorId ? 'tutor' : 'learner';
  const run = process.env.AUTH02_TEST_RUN_ID;
  if (!run?.startsWith('auth02-disposable-') || new URL(admin.options.connectionString!).hostname !== '127.0.0.1')
    throw new Error('Fixture limited to a marked test database');
  expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows).toEqual([{run_id:run}]);
  await admin.query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
    SELECT $1,k.kind,'v5-class-fixture',clock_timestamp()-interval '1 hour','Synthetic role policy',
      encode(sha256(convert_to('Synthetic role policy','UTF8')),'hex'),ARRAY['https://example.test/policy']
    FROM unnest(ARRAY['terms_and_policy','role_commitment']) AS k(kind)
    WHERE NOT EXISTS(SELECT 1 FROM tnm_private.role_policy_documents d WHERE d.role=$1 AND d.kind=k.kind AND d.effective_at<=clock_timestamp())
    ON CONFLICT DO NOTHING`, [role]);
  await admin.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
      session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
      SELECT $1,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),'email_password',gen_random_uuid(),1,1,gen_random_uuid()
      FROM public.users u CROSS JOIN LATERAL (
        SELECT DISTINCT ON(kind) id,role,kind,content_hash FROM tnm_private.role_policy_documents
        WHERE role=$2 AND effective_at<=clock_timestamp() ORDER BY kind,effective_at DESC
      ) d WHERE u.id=$1 ON CONFLICT(account_id,role,kind,document_id) DO NOTHING`, [userId,role]);
  if (tutorId) {
    await admin.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
      VALUES($1,'other','Synthetic tutor','Synthetic workplace') ON CONFLICT(tutor_id) DO NOTHING`, [tutorId]);
  } else {
    await admin.query('INSERT INTO public.learner_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING',[userId]);
    await admin.query(`INSERT INTO tnm_private.learner_student_profiles(account_id,full_name,age_category,school_attendance,authorized_to_enroll,voluntary_participation)
      VALUES($1,'Synthetic adult','adult','not_enrolled',true,true) ON CONFLICT DO NOTHING`, [userId]);
  }
}
