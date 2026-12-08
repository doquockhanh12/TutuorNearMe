import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');
const deadlines = read('20261127161907_pending_request_deadlines.sql');
const functionDefinition = (source: string, name: string) => {
  const definition = source.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION tnm_private\\.${name}\\([^]*?END \\$\\$;`));
  if (!definition) throw new Error(`Missing prior function ${name}`);
  return definition[0];
};

it('freezes legal participants and retires only pending requests on role, profile, or catalogue revision changes', async () => {
  const db = new PGlite();
  const [learner,tutor,learnerUid,tutorUid,profile,school,workplace,direct,post,renewal,accepted,
    legacy,invalid,policy,commitment,policyReceipt,commitmentReceipt,postId,application] = Array.from({length:19}, randomUUID);
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,auth_user_id uuid);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,source_type text,
        status text DEFAULT 'pending',class_application_id uuid,class_post_id uuid,created_at timestamptz DEFAULT now());
      CREATE TABLE public.class_posts(id uuid PRIMARY KEY,learner_id uuid,status text,selected_application_id uuid,expires_at timestamptz);
      CREATE TABLE public.class_applications(id uuid PRIMARY KEY,class_post_id uuid,tutor_id uuid,status text,created_at timestamptz);
      CREATE TABLE tnm_private.direct_request_consents(request_id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,status text);
      CREATE TABLE tnm_private.scheduling_candidates(request_id uuid,batch_id uuid);
      CREATE TABLE tnm_private.scheduling_batches(id uuid,status text);
      CREATE TABLE tnm_private.school_catalog(id uuid PRIMARY KEY,school_name text,revision int,status text, successor_id uuid);
      CREATE TABLE tnm_private.learner_student_profiles(account_id uuid, full_name text, school_id uuid, revision int,
        authorized_to_enroll bool, guardian_consent bool, updated_at timestamptz);
      CREATE TABLE tnm_private.tutor_occupations(tutor_id uuid,kind text,school_id uuid,occupation_name text,workplace_name text,revision int);
      CREATE TABLE tnm_private.tutor_school_workplace_declarations(id uuid,tutor_id uuid,school_id uuid,school_name text,
        school_revision int,ended_at timestamptz);
      CREATE TABLE tnm_private.role_policy_documents(id uuid,role text,kind text,version text,effective_at timestamptz,content_hash text);
      CREATE TABLE tnm_private.role_policy_acceptances(id uuid,document_id uuid,account_id uuid,auth_user_id uuid,role text,accepted_at timestamptz);
      CREATE TABLE tnm_private.fixture_refunds(request_id uuid PRIMARY KEY);
      CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
      CREATE FUNCTION tnm_private.guard_class_financial_closeout_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Fixture evidence is immutable' USING ERRCODE='23514'; END $$;
      CREATE FUNCTION tnm_private.school_catalog_resolve(p_id uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT coalesce(s.successor_id,s.id) FROM tnm_private.school_catalog s WHERE s.id=p_id
      $$;
      CREATE FUNCTION tnm_private.learner_student_declaration_for_admission(p_account uuid)
      RETURNS TABLE(declaration_revision int,current_catalog_valid bool) LANGUAGE sql STABLE AS $$
        SELECT p.revision,s.status='active' FROM tnm_private.learner_student_profiles p
        JOIN tnm_private.school_catalog s ON s.id=p.school_id WHERE p.account_id=p_account
      $$;
      CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid,p_authorize boolean)
      RETURNS public.tutoring_requests LANGUAGE sql AS $$
        SELECT r FROM public.tutoring_requests r WHERE r.id=p_request FOR UPDATE
      $$;
      CREATE FUNCTION tnm_private.pending_request_match_deadline(uuid) RETURNS timestamptz LANGUAGE sql AS $$
        SELECT clock_timestamp()+interval '1 day'
      $$;
      CREATE FUNCTION tnm_private.assert_new_class_identity(uuid,uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
      CREATE FUNCTION tnm_private.reserve_request_tuition(p_request uuid) RETURNS void LANGUAGE plpgsql AS $$
      DECLARE r public.tutoring_requests; BEGIN
       r:=tnm_private.request_tuition_lock(p_request,true);
       IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
       INSERT INTO tnm_private.request_tuition_reservations VALUES (p_request,'reserved') ON CONFLICT DO NOTHING;
      END $$;
      CREATE FUNCTION tnm_private.assert_request_tuition_reserved(p_request uuid) RETURNS void LANGUAGE plpgsql AS $$
      DECLARE r public.tutoring_requests; BEGIN
       r:=tnm_private.request_tuition_lock(p_request,true);
       IF r.status='pending' THEN
  PERFORM tnm_private.assert_new_class_identity(r.learner_id, r.tutor_id);
       END IF;
      END $$;
      CREATE FUNCTION tnm_private.class_restriction_active(uuid,bool) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v4(p_batch uuid,p_lease uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
      BEGIN RETURN jsonb_build_object('requests',(
        SELECT jsonb_agg(jsonb_build_object('id',r.data->>'id','contractValid',true
        AND NOT tnm_private.class_restriction_active((r.data->>'learner_id')::uuid,false)))
        FROM (SELECT jsonb_build_object('id',id,'learner_id',learner_id) AS data
          FROM public.tutoring_requests WHERE status='pending') r)); END $$;
      CREATE FUNCTION tnm_private.fixture_release() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE tnm_private.request_tuition_reservations SET status='refunded' WHERE request_id=NEW.id AND status='reserved';
        IF FOUND THEN INSERT INTO tnm_private.fixture_refunds VALUES (NEW.id); END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER fixture_release AFTER UPDATE OF status ON public.tutoring_requests FOR EACH ROW
        WHEN (OLD.status='pending' AND NEW.status='schedule_conflict') EXECUTE FUNCTION tnm_private.fixture_release();
      INSERT INTO public.users VALUES ('${learner}','learner','${learnerUid}'),('${tutor}','tutor','${tutorUid}');
      INSERT INTO public.tutor_profiles VALUES ('${profile}','${tutor}');
      INSERT INTO public.tutoring_requests (id,learner_id,tutor_id,source_type) VALUES ('${legacy}','${learner}','${profile}','class_application');
      INSERT INTO tnm_private.school_catalog VALUES ('${school}','School',1,'active',NULL);
      INSERT INTO tnm_private.learner_student_profiles VALUES ('${learner}','Fixture student','${school}',1,true,NULL,clock_timestamp());
      INSERT INTO tnm_private.tutor_occupations VALUES ('${profile}','other',NULL,'Teacher','Independent practice',1);
      INSERT INTO tnm_private.tutor_school_workplace_declarations VALUES ('${workplace}','${profile}','${school}','School',1,NULL);
      INSERT INTO public.class_posts VALUES ('${postId}','${learner}','open','${application}',NULL);
      INSERT INTO public.class_applications VALUES ('${application}','${postId}','${profile}','selected',clock_timestamp());
    `);
    await db.exec(functionDefinition(deadlines, 'close_due_pending_request'));
    await db.exec(functionDefinition(deadlines, 'expire_request_tuitions'));
    await db.exec(read('20261129111000_class_participant_legal_snapshots.sql'));
    const create = (id: string, source: string, selection = false) => db.query(
      'INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,class_application_id,class_post_id) VALUES($1,$2,$3,$4,$5,$6)',
      [id,learner,profile,source,selection ? application : null,selection ? postId : null],
    );
    const reserve = (id: string) => db.query('SELECT tnm_private.reserve_request_tuition($1)', [id]);
    const bindGuard = (id: string) => db.query('SELECT tnm_private.assert_request_tuition_reserved($1)', [id]);
    const snapshots = async () => (await db.query<{ request_id:string; participants:object }>(
      'SELECT request_id,participants FROM tnm_private.class_participant_legal_snapshots ORDER BY request_id',
    )).rows;
    await db.query(`INSERT INTO tnm_private.role_policy_documents VALUES
      ($1,'learner','terms_and_policy','Learner V1',clock_timestamp()-interval '2 days',repeat('1',64)),
      ($2,'learner','role_commitment','Learner C1',clock_timestamp()-interval '1 day',repeat('2',64)),
      (gen_random_uuid(),'tutor','terms_and_policy','Incomplete tutor pair',clock_timestamp()-interval '1 day',repeat('3',64)),
      (gen_random_uuid(),'tutor','role_commitment','Not yet effective',clock_timestamp()+interval '1 day',repeat('4',64))
    `, [policy,commitment]);
    await expect(create(invalid,'chat_offer')).rejects.toMatchObject({code:'TF010'});
    await db.query(`INSERT INTO tnm_private.role_policy_acceptances
      VALUES ($1,$2,$3,$4,'learner',clock_timestamp()),($5,$6,$3,$4,'learner',clock_timestamp())`,
    [policyReceipt,policy,learner,learnerUid,commitmentReceipt,commitment]);

    await create(direct,'direct');
    expect(await snapshots()).toEqual([]);
    await db.query('INSERT INTO tnm_private.direct_request_consents VALUES($1)',[direct]);
    await create(post,'class_application',true);
    await create(renewal,'renewal');
    await create(accepted,'chat_offer');
    await db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1",[accepted]);
    await reserve(post);
    await bindGuard(post);
    const original = await snapshots();
    expect(original).toHaveLength(4);
    expect(original.find(row => row.request_id===post)?.participants).toMatchObject({
      learner: { studentDeclaration:{full_name:'Fixture student',revision:1},
        school:{id:school,name:'School',revision:1},roleDocuments:expect.arrayContaining([
          expect.objectContaining({documentId:policy,acceptanceId:policyReceipt,contentHash:'1'.repeat(64),version:'Learner V1'}),
        ]) },
      tutor: { occupation:{source:'self_declared',occupation_name:'Teacher',workplace_name:'Independent practice'},
        currentWorkplaces:[expect.objectContaining({declarationId:workplace,schoolId:school})] },
    });
    for (const change of [
      "UPDATE tnm_private.learner_student_profiles SET full_name='Corrected student',revision=2",
      "UPDATE tnm_private.school_catalog SET school_name='Renamed school',revision=2",
      "UPDATE tnm_private.tutor_school_workplace_declarations SET ended_at=clock_timestamp()",
      `INSERT INTO tnm_private.role_policy_documents VALUES
        (gen_random_uuid(),'learner','terms_and_policy','Learner V2',clock_timestamp(),repeat('5',64))`,
    ]) {
      const revert = Error('revert fixture change');
      await expect(db.transaction(async tx => {
        await tx.exec(change);
        expect((await tx.query("SELECT tnm_private.frozen_class_legal_state_valid($1,clock_timestamp()) AS valid", [direct])).rows)
          .toEqual([{valid:false}]);
        throw revert;
      })).rejects.toBe(revert);
    }
    const v2 = randomUUID();
    const afterPublication = randomUUID();
    const restorePolicies = new Error('Restore policy fixture after checking V2');
    await expect(db.transaction(async tx => {
      await tx.query(`INSERT INTO tnm_private.role_policy_documents VALUES
        ($1,'learner','terms_and_policy','Learner V2',clock_timestamp(),repeat('5',64))`, [v2]);
      await tx.query('SELECT tnm_private.assert_request_tuition_reserved($1)', [accepted]);
      const snapshot = await tx.query('SELECT participants FROM tnm_private.class_participant_legal_snapshots WHERE request_id=$1', [accepted]);
      expect(snapshot.rows).toEqual(original.filter(row => row.request_id === accepted).map(({ participants }) => ({ participants })));
      await tx.exec('SAVEPOINT new_obligation');
      await expect(tx.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type)
        VALUES($1,$2,$3,'renewal')`, [afterPublication,learner,profile])).rejects.toMatchObject({code:'TF010'});
      await tx.exec('ROLLBACK TO SAVEPOINT new_obligation');
      await tx.query(`INSERT INTO tnm_private.role_policy_acceptances VALUES
        ($1,$2,$3,$4,'learner',clock_timestamp())`, [randomUUID(),v2,learner,learnerUid]);
      await tx.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type)
        VALUES($1,$2,$3,'renewal')`, [afterPublication,learner,profile]);
      const newSnapshot = await tx.query('SELECT participants FROM tnm_private.class_participant_legal_snapshots WHERE request_id=$1', [afterPublication]);
      expect(newSnapshot.rows).toEqual([expect.objectContaining({ participants: expect.objectContaining({
        learner: expect.objectContaining({ roleDocuments: expect.arrayContaining([
          expect.objectContaining({ documentId: v2, version: 'Learner V2', contentHash: '5'.repeat(64), acceptanceId: expect.any(String) }),
        ]) }),
      }) })]);
      throw restorePolicies;
    })).rejects.toBe(restorePolicies);
    await db.query("UPDATE tnm_private.tutor_occupations SET occupation_name='New occupation',revision=2");
    await expect(reserve(direct)).rejects.toMatchObject({code:'TF010'});
    await expect(bindGuard(post)).rejects.toMatchObject({code:'TF010'});
    await expect(bindGuard(accepted)).resolves.toBeDefined();
    const candidate = (await db.query<{ result:{ requests:{id:string;contractValid:boolean}[] } }>(
      'SELECT tnm_private.scheduling_batch_snapshot_v4(gen_random_uuid(),gen_random_uuid()) AS result',
    )).rows[0].result.requests;
    expect(candidate).toEqual(expect.arrayContaining([direct,post,renewal].map(id=>({id,contractValid:false}))));
    expect((await db.query('SELECT tnm_private.expire_request_tuitions(10) AS closed')).rows).toEqual([{closed:3}]);
    expect((await db.query('SELECT tnm_private.expire_request_tuitions(10) AS closed')).rows).toEqual([{closed:0}]);
    expect((await db.query('SELECT request_id FROM tnm_private.fixture_refunds')).rows).toEqual([{request_id:post}]);
    expect((await db.query('SELECT selected_application_id FROM public.class_posts')).rows).toEqual([{selected_application_id:null}]);
    expect((await db.query('SELECT status FROM public.class_applications')).rows).toEqual([{status:'schedule_conflict'}]);
    expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[accepted])).rows).toEqual([{status:'accepted'}]);
    expect(await snapshots()).toEqual(original);
    expect((await db.query(`SELECT has_table_privilege('tnm_backend','tnm_private.class_participant_legal_snapshots','SELECT') AS allowed`)).rows)
      .toEqual([{ allowed:false }]);
  } finally { await db.close(); }
}, 40_000);
