import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const uuid = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;

it('reads only the current documents for the scoped role and records individual acceptance receipts', async () => {
  const db = new PGlite();
  const [learner, tutor, learnerSession, tutorSession, context, authUser, grant, operation] = [1, 2, 3, 4, 5, 6, 7, 8].map(uuid);
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
      CREATE TABLE tnm_private.policy_test_sessions(
        session_id uuid,account_id uuid,context_id uuid,role text,auth_user_id uuid,expires_at timestamptz,
        method text,grant_id uuid,credential_revision bigint,grant_revision bigint
      );
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(uuid) RETURNS SETOF tnm_private.policy_test_sessions
        LANGUAGE sql AS 'SELECT * FROM tnm_private.policy_test_sessions WHERE session_id=$1 AND expires_at>clock_timestamp()';
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend,authenticated;
      INSERT INTO public.users VALUES ('${learner}','learner','active'), ('${tutor}','tutor','active');
      INSERT INTO tnm_private.policy_test_sessions VALUES
        ('${learnerSession}','${learner}','${context}','learner','${authUser}',now()+interval '1 hour','email_password','${grant}',1,1),
        ('${tutorSession}','${tutor}','${context}','tutor','${authUser}',now()+interval '1 hour','email_password','${grant}',1,1);
    `);
    await db.exec(migration('20261127111035_role_policy_acceptance_storage.sql'));
    await db.exec(migration('20261128004211_read_current_role_policies.sql'));
    await db.exec(`
      INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
      SELECT role,kind,version,now()+offset_at,content,encode(sha256(convert_to(content,'UTF8')),'hex'),ARRAY['fixture-source']
      FROM (VALUES ('learner','terms_and_policy','v1',interval '-2 days','Old terms'),
        ('learner','terms_and_policy','v2',interval '-1 day','Current terms'),
        ('learner','terms_and_policy','v3',interval '1 day','Future terms'),
        ('learner','role_commitment','v1',interval '-1 day','Current Learner commitment'),
        ('tutor','terms_and_policy','v4',interval '-1 day','Current Tutor terms')
      ) d(role,kind,version,offset_at,content);
    `);

    type Policies = { role: string; hasAllRequiredDocuments: boolean;
      documents: Array<{ kind: string; version: string; contentHash: string; acceptedAt: string | null }> };
    const read = (actor: string, session: string, scope = context) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actor]);
      return (await tx.query<{ policies: Policies }>(
        'SELECT tnm_private.current_role_policies($1,$2,$3) AS policies', [actor, session, scope],
      )).rows[0].policies;
    });
    const p = await read(learner, learnerSession);
    expect(p.documents.map(d => [d.kind, d.version])).toEqual([['terms_and_policy','v2'], ['role_commitment','v1']]);
    expect(p.hasAllRequiredDocuments).toBe(true);
    expect((await read(tutor, tutorSession)).hasAllRequiredDocuments).toBe(false);
    await expect(read(learner, tutorSession)).rejects.toMatchObject({ code: '42501' });
    await expect(read(learner, learnerSession, uuid(99))).rejects.toMatchObject({ code: '42501' });
    await db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner]);
      await tx.query(
        "SELECT tnm_private.accept_role_policy($1,$2,$3,'terms_and_policy','v2',$4,$5,true)",
        [learner, learnerSession, context, p.documents[0].contentHash, operation],
      );
    });
    const accepted = (await read(learner, learnerSession)).documents;
    expect(accepted[0].acceptedAt).toBeTruthy();
    expect(accepted[1].acceptedAt).toBeNull();
    expect((await read(tutor, tutorSession)).documents[0].acceptedAt).toBeNull();
  } finally {
    await db.close();
  }
}, 20_000);
