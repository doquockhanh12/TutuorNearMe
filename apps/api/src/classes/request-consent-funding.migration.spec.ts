import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tutor = id(1), learner = id(2), profile = id(3), request = id(4), offering = id(5);
const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const migration = (name: string) => readFile(new URL(name, migrations), 'utf8');

const fixture = `
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
 CREATE SCHEMA tnm_private;
 GRANT USAGE ON SCHEMA tnm_private TO tnm_backend,authenticated;
 CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text,identity_verification_status text,
   auth_user_id uuid,date_of_birth date);
 CREATE TABLE public.user_identity_documents(user_id uuid,document_number_hash bytea,extracted_date_of_birth date,verification_status text);
 CREATE TABLE public.user_identity_fingerprints(document_number_hash bytea PRIMARY KEY,auth_user_id uuid);
 CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid,moderation_status text);
 CREATE TABLE public.account_restrictions(user_id uuid,lifted_at timestamptz,starts_at timestamptz,ends_at timestamptz,restriction_type text);
 CREATE TABLE tnm_private.wallet_sandbox_users(user_id uuid PRIMARY KEY);
 CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,offering_id uuid,
   class_post_id uuid,class_application_id uuid,discipline_id uuid,address_id uuid,goal text,source_type text,
   status text CONSTRAINT tutoring_requests_status_v3_ck CHECK (status IN ('pending','accepted','rejected','cancelled','schedule_conflict')),
   fee_per_session_minor bigint,currency text,created_at timestamptz);
 CREATE TABLE public.tutor_offerings(id uuid PRIMARY KEY,tutor_id uuid,status text);
 CREATE TABLE public.class_posts(id uuid PRIMARY KEY,learner_id uuid,status text,selected_application_id uuid,expires_at timestamptz);
 CREATE TABLE public.class_post_schedule_slots(class_post_id uuid, starts_at timestamptz);
 CREATE TABLE tnm_private.class_post_schedule_proposals(class_post_id uuid, weekday smallint, starts_local time,
   timezone text, created_at timestamptz, retired_at timestamptz);
 CREATE TABLE public.class_applications(id uuid PRIMARY KEY,class_post_id uuid,tutor_id uuid,status text,
   created_at timestamptz,proposed_fee_minor bigint,currency text,updated_at timestamptz);
 CREATE TABLE public.class_listing_prices(class_post_id uuid,tutor_offering_id uuid,fee_per_session_minor bigint,currency text);
 CREATE TABLE public.request_formats(request_id uuid,format text);
 CREATE TABLE public.request_levels(request_id uuid,education_level_id uuid);
 CREATE TABLE public.request_skill_levels(request_id uuid,skill_level_id uuid);
 CREATE TABLE public.request_schedule_slots(id uuid PRIMARY KEY,request_id uuid,starts_at timestamptz,ends_at timestamptz,
   status text,source_tutor_availability_slot_id uuid,source_class_post_schedule_slot_id uuid,source_offer_session_slot_id uuid);
 CREATE TABLE public.confirmed_schedule_slots(request_id uuid);
 CREATE TABLE public.lessons(request_id uuid);
 CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY,transaction_type text,status text);
 CREATE TABLE public.ledger_entries(transaction_id uuid,financial_account_id uuid,amount_minor bigint);
 CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,owner_user_id uuid,account_type text,currency text);
 CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
 CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid PRIMARY KEY,learner_id uuid,tutor_user_id uuid,
   fee_per_session_minor bigint,amount_minor bigint,currency text,session_count integer,slots_snapshot jsonb,status text,
   initial_transaction_id uuid,final_transaction_id uuid,expires_at timestamptz,
   created_at timestamptz DEFAULT clock_timestamp(),released_at timestamptz);
 CREATE TABLE tnm_private.request_tuition_allocations(request_id uuid);
 CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
 CREATE FUNCTION tnm_private.wallet_sandbox_authorize(uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
 CREATE FUNCTION tnm_private.tutor_new_class_allowed(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
 CREATE FUNCTION tnm_private.wallet_sandbox_post(p_type text,p_ref uuid,p_from uuid,p_to uuid,p_amount bigint,p_key text)
 RETURNS uuid LANGUAGE plpgsql AS $$
 DECLARE txn uuid:=gen_random_uuid();
 BEGIN
  INSERT INTO public.ledger_transactions VALUES(txn,p_type,'posted');
  INSERT INTO public.ledger_entries VALUES(txn,p_from,-p_amount),(txn,p_to,p_amount);
  RETURN txn;
 END $$;
`;

describe('preliminary consent and pending funding in isolated PostgreSQL', () => {
  let db: PGlite;
  const run = <T>(sql: string, args: unknown[] = []) => db.query<T>(sql, args);
  const role = async (actor: string) => {
    await db.exec('SET ROLE tnm_backend');
    await run("SELECT set_config('tnm.actor_user_id',$1,false)", [actor]);
  };
  const approve = (operation = id(20), requestId = request) =>
    run<{ result: { consentDeadline: string; fundingRequestedAt: string; fundingDeadline: string; status: string } }>(
      'SELECT tnm_private.accept_direct_request_consent($1,$2) AS result', [requestId, operation]);
  const reserve = (requestId = request) => run<{ result: { expiresAt: string; amountMinor: string } }>(
    'SELECT tnm_private.reserve_request_tuition($1) AS result', [requestId]);
  const queue = (actor = learner, operation = id(21)) =>
    run<{ result: { status: string } }>('SELECT tnm_private.enqueue_scheduling_candidate($1,$2,$3) AS result',
      [actor, request, operation]);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(fixture);
    const baseline = await migration('20261018081009_pre_match_tuition_reservations.sql');
    for (const name of ['request_tuition_slots', 'request_tuition_lock']) {
      const source = baseline.match(new RegExp(`CREATE FUNCTION tnm_private\\.${name}\\([^]*?\\$\\$;`));
      if (!source) throw new Error(`Missing baseline function ${name}`);
      await db.exec(source[0]);
    }
    await db.exec(await migration('20261020175141_scheduling_v3_microbatches.sql'));
    await db.exec(await migration('20261127161208_request_consent_funding.sql'));
    await db.exec(await migration('20261127161907_pending_request_deadlines.sql'));
    await db.exec(await migration('20261128033240_class_application_consent_cutoff.sql'));
    await db.exec(`
      CREATE TRIGGER terminal_release AFTER UPDATE OF status ON public.tutoring_requests FOR EACH ROW
      EXECUTE FUNCTION tnm_private.release_terminal_request_tuition();
      CREATE TRIGGER application_source BEFORE UPDATE OR DELETE ON public.class_applications FOR EACH ROW
      EXECUTE FUNCTION public.guard_selected_application_source();
      GRANT EXECUTE ON FUNCTION tnm_private.reserve_request_tuition(uuid),tnm_private.expire_request_tuitions(integer) TO tnm_backend;
    `);
  }, 30_000);

  beforeEach(async () => {
    await db.exec(`
      RESET ROLE;
      TRUNCATE public.tutoring_requests,public.users,public.tutor_profiles,public.tutor_offerings,
        public.class_listing_prices,public.class_posts,public.class_applications,public.request_formats,
        public.class_post_schedule_slots,tnm_private.class_post_schedule_proposals,
        public.request_schedule_slots,public.financial_accounts,public.ledger_transactions,public.ledger_entries,
        public.audit_logs,public.user_identity_documents,public.user_identity_fingerprints,
        tnm_private.wallet_sandbox_users,tnm_private.direct_request_consents,
        tnm_private.request_tuition_reservations,tnm_private.scheduling_batches,tnm_private.scheduling_candidates;
    `);
    await run("INSERT INTO public.users VALUES($1,'tutor','active','verified',$3,'1995-01-01'),($2,'learner','active','verified',$4,'1999-01-01')",
      [tutor, learner, id(31), id(32)]);
    await run("INSERT INTO public.user_identity_fingerprints VALUES(decode(repeat('a1',32),'hex'),$1),(decode(repeat('b2',32),'hex'),$2)", [id(31), id(32)]);
    await run(`INSERT INTO public.user_identity_documents
      VALUES($1,decode(repeat('a1',32),'hex'),'1995-01-01','verified'),($2,decode(repeat('b2',32),'hex'),'1999-01-01','verified')`, [tutor, learner]);
    await run('INSERT INTO tnm_private.wallet_sandbox_users VALUES($1),($2)', [tutor, learner]);
    await run("INSERT INTO public.tutor_profiles VALUES($1,$2,'approved')", [profile, tutor]);
    await run("INSERT INTO public.tutor_offerings VALUES($1,$2,'active')", [offering, profile]);
    await run("INSERT INTO public.class_listing_prices VALUES(NULL,$1,220000,'VND')", [offering]);
    await run(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,offering_id,source_type,status,fee_per_session_minor,currency,created_at)
      VALUES($1,$2,$3,$4,'direct','pending',220000,'VND',clock_timestamp())`, [request, learner, profile, offering]);
    await run("INSERT INTO public.request_formats VALUES($1,'online')", [request]);
    await run(`INSERT INTO public.request_schedule_slots
      VALUES($1,$2,clock_timestamp()+interval '3 days',clock_timestamp()+interval '3 days 1 hour','proposed',NULL,NULL,NULL)`, [id(11), request]);
    await run("INSERT INTO public.financial_accounts VALUES($1,$2,'user_available','VND'),($3,NULL,'escrow_liability','VND')",
      [id(8), learner, id(9)]);
  });
  afterAll(async () => { await db?.close(); });

  it('denies funding first, records a server deadline once, then admits only the funded Learner', async () => {
    await role(learner);
    await expect(reserve()).rejects.toMatchObject({ code: 'TS007' });
    await expect(approve()).rejects.toMatchObject({ code: 'TF003' });
    await role(tutor);
    const consent = (await approve()).rows[0].result;
    expect(consent.status).toBe('pending');
    expect(Date.parse(consent.fundingDeadline) - Date.parse(consent.fundingRequestedAt)).toBe(86_400_000);
    expect((await approve()).rows[0].result).toEqual(consent);
    await expect(approve(id(22))).rejects.toMatchObject({ code: 'TS002' });
    await expect(queue(tutor)).rejects.toMatchObject({ code: 'TS007' });
    await role(learner);
    const funding = (await reserve()).rows[0].result;
    expect(funding).toMatchObject({ amountMinor: '220000', expiresAt: consent.fundingDeadline });
    expect((await queue()).rows[0].result).toMatchObject({ status: 'queued' });
    expect((await reserve()).rows[0].result).toEqual(funding);
    await db.exec('RESET ROLE');
    expect((await run('SELECT count(*)::int AS count FROM public.ledger_transactions')).rows).toEqual([{ count: 1 }]);
    expect((await run('SELECT status FROM public.tutoring_requests')).rows).toEqual([{ status: 'pending' }]);
  });

  it('uses the first proposed lesson as the earlier cap and rejects changed terms', async () => {
    const slots = await run<{ starts_at: Date }>(
      "UPDATE public.request_schedule_slots SET starts_at=clock_timestamp()+interval '1 hour' RETURNING starts_at");
    await role(tutor);
    const consent = (await approve()).rows[0].result;
    expect(Date.parse(consent.consentDeadline)).toBe(slots.rows[0].starts_at.getTime());
    expect(Date.parse(consent.fundingDeadline)).toBe(slots.rows[0].starts_at.getTime());
    await db.exec("RESET ROLE; UPDATE public.request_formats SET format='in_person'");
    await role(learner);
    await expect(reserve()).rejects.toMatchObject({ code: 'TF010' });
  });

  it('rejects elapsed preliminary consent and expires an unfunded request with no posting', async () => {
    await db.exec("UPDATE public.tutoring_requests SET created_at=clock_timestamp()-interval '25 hours'");
    await role(tutor);
    await expect(approve()).rejects.toMatchObject({ code: 'TS006' });
    await run('SELECT tnm_private.expire_request_tuitions(10)');
    await db.exec('RESET ROLE');
    expect((await run('SELECT status FROM public.tutoring_requests')).rows).toEqual([{ status: 'expired' }]);
    expect((await run('SELECT id FROM public.ledger_transactions')).rows).toHaveLength(0);
  });

  it('ends post application consent at the first VN occurrence offered when the Tutor applied', async () => {
    const classId = id(50), applicationId = id(51), classRequest = id(52);
    await run(`INSERT INTO public.class_posts VALUES($1,$2,'open',NULL,clock_timestamp()+interval '3 days')`,
      [classId, learner]);
    await run(`INSERT INTO public.class_applications VALUES(
      $1,$2,$3,'submitted',clock_timestamp()-interval '2 hours',220000,'VND',clock_timestamp())`,
      [applicationId, classId, profile]);
    const [first] = (await run<{ instant: Date }>(`
      WITH old_slot AS (
        SELECT date_trunc('minute', clock_timestamp() - interval '1 hour') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS start_local
      ), insert_proposal AS (
        INSERT INTO tnm_private.class_post_schedule_proposals
        SELECT $1, extract(isodow FROM start_local)::smallint, start_local::time, 'Asia/Ho_Chi_Minh',
          clock_timestamp()-interval '3 hours', clock_timestamp()-interval '30 minutes' FROM old_slot
      )
      SELECT start_local AT TIME ZONE 'Asia/Ho_Chi_Minh' AS instant FROM old_slot`, [classId])).rows;
    await run(`INSERT INTO tnm_private.class_post_schedule_proposals
      SELECT $1, extract(isodow FROM next.start_local)::smallint, next.start_local::time, 'Asia/Ho_Chi_Minh',
        clock_timestamp()-interval '30 minutes', NULL
      FROM (SELECT date_trunc('minute',clock_timestamp()+interval '1 day') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS start_local) next`,
      [classId]);
    const [deadline] = (await run<{ cutoff: Date }>(`SELECT tnm_private.class_application_consent_cutoff(
      c.id,a.created_at,c.expires_at) AS cutoff FROM public.class_posts c
      JOIN public.class_applications a ON a.class_post_id=c.id WHERE a.id=$1`, [applicationId])).rows;
    expect(deadline.cutoff).toEqual(first.instant);

    await role(learner);
    await expect(run('SELECT tnm_private.assert_class_application_consent_open($1,$2)', [classId, applicationId]))
      .rejects.toMatchObject({ code: 'TS006' });
    await db.exec('RESET ROLE');
    await expect(run(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,class_post_id,class_application_id,
      source_type,status,fee_per_session_minor,currency,created_at) VALUES($1,$2,$3,$4,$5,'class_application','pending',220000,'VND',clock_timestamp())`,
      [classRequest, learner, profile, classId, applicationId])).rejects.toMatchObject({ code: 'TS006' });
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 1 }]);
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 0 }]);
    expect((await run('SELECT status FROM public.class_applications WHERE id=$1', [applicationId])).rows)
      .toEqual([{ status: 'expired' }]);
    expect((await run('SELECT id FROM public.ledger_transactions')).rows).toHaveLength(0);
  });

  it('keeps a post application selectable before a first occurrence and caps a legacy dated post', async () => {
    const classId = id(53), applicationId = id(54), classRequest = id(55);
    await run(`INSERT INTO public.class_posts VALUES($1,$2,'open',NULL,clock_timestamp()+interval '3 days')`,
      [classId, learner]);
    await run(`INSERT INTO public.class_applications VALUES(
      $1,$2,$3,'submitted',clock_timestamp()-interval '1 hour',220000,'VND',clock_timestamp())`,
      [applicationId, classId, profile]);
    const [slot] = (await run<{ starts_at: Date }>(`
      INSERT INTO public.class_post_schedule_slots VALUES ($1,clock_timestamp()+interval '1 hour') RETURNING starts_at`,
      [classId])).rows;
    expect((await run(`SELECT tnm_private.class_application_consent_cutoff(c.id,a.created_at,c.expires_at) AS cutoff
      FROM public.class_posts c JOIN public.class_applications a ON a.class_post_id=c.id WHERE a.id=$1`, [applicationId])).rows)
      .toEqual([{ cutoff: slot.starts_at }]);
    await role(learner);
    await expect(run('SELECT tnm_private.assert_class_application_consent_open($1,$2)', [classId, applicationId])).resolves.toBeDefined();
    await db.exec('RESET ROLE');
    await run(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,class_post_id,class_application_id,
      source_type,status,fee_per_session_minor,currency,created_at) VALUES($1,$2,$3,$4,$5,'class_application','pending',220000,'VND',clock_timestamp())`,
      [classRequest, learner, profile, classId, applicationId]);
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 0 }]);
  });

  it('reconciles a failed batch once without accepting the request', async () => {
    await role(tutor);
    await approve();
    await role(learner);
    await reserve();
    await queue();
    await db.exec("RESET ROLE; UPDATE tnm_private.scheduling_batches SET status='failed'");
    await role(learner);
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 1 }]);
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 0 }]);
    await db.exec('RESET ROLE');
    expect((await run('SELECT status FROM public.tutoring_requests')).rows).toEqual([{ status: 'schedule_conflict' }]);
    expect((await run('SELECT status FROM tnm_private.request_tuition_reservations')).rows).toEqual([{ status: 'refunded' }]);
    expect((await run('SELECT transaction_type FROM public.ledger_transactions ORDER BY transaction_type')).rows)
      .toEqual([{ transaction_type: 'escrow_hold' }, { transaction_type: 'refund' }]);
  });

  it('releases only the Learner-selected Tutor after a failed BIND and keeps the other application available', async () => {
    const secondTutor = id(60), secondProfile = id(61), secondUid = id(62), post = id(63);
    const first = { application: id(64), request: id(66), profile, operation: id(68), slot: id(70) };
    const second = { application: id(65), request: id(67), profile: secondProfile, operation: id(69), slot: id(71) };
    await run(`INSERT INTO public.users VALUES ($1,'tutor','active','verified',$2,'1993-01-01')`, [secondTutor, secondUid]);
    await run(`INSERT INTO public.user_identity_fingerprints VALUES (decode(repeat('c3',32),'hex'),$1)`, [secondUid]);
    await run(`INSERT INTO public.user_identity_documents VALUES ($1,decode(repeat('c3',32),'hex'),'1993-01-01','verified')`, [secondTutor]);
    await run('INSERT INTO tnm_private.wallet_sandbox_users VALUES ($1)', [secondTutor]);
    await run(`INSERT INTO public.tutor_profiles VALUES ($1,$2,'approved')`, [secondProfile, secondTutor]);
    await run(`INSERT INTO public.class_posts VALUES ($1,$2,'open',NULL,clock_timestamp()+interval '3 days')`, [post, learner]);
    await run(`INSERT INTO public.class_listing_prices VALUES ($1,NULL,63000,'VND')`, [post]);
    await run(`INSERT INTO public.class_applications VALUES
      ($1,$3,$4,'submitted',clock_timestamp(),63000,'VND',clock_timestamp()),
      ($2,$3,$5,'submitted',clock_timestamp(),63000,'VND',clock_timestamp())`, [first.application, second.application, post, profile, secondProfile]);

    const select = (candidate: typeof first) => db.transaction(async tx => {
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [learner]);
      await tx.query('SELECT id FROM public.class_posts WHERE id=$1 FOR UPDATE', [post]);
      await tx.query('SELECT tnm_private.assert_class_application_consent_open($1,$2)', [post, candidate.application]);
      await tx.query("UPDATE public.class_applications SET status='selected' WHERE id=$1", [candidate.application]);
      await tx.query('UPDATE public.class_posts SET selected_application_id=$1 WHERE id=$2', [candidate.application, post]);
      await tx.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,class_post_id,class_application_id,
        source_type,status,fee_per_session_minor,currency,created_at)
        VALUES($1,$2,$3,$4,$5,'class_application','pending',63000,'VND',clock_timestamp())`,
      [candidate.request, learner, candidate.profile, post, candidate.application]);
      await tx.query("INSERT INTO public.request_formats VALUES ($1,'online')", [candidate.request]);
      await tx.query(`INSERT INTO public.request_schedule_slots
        SELECT CASE WHEN week=0 THEN $1::uuid ELSE gen_random_uuid() END,$2,start_at,start_at+interval '1 hour','proposed',NULL,NULL,NULL
        FROM generate_series(0,3) AS week
        CROSS JOIN LATERAL (SELECT statement_timestamp()+interval '3 days'+week*interval '7 days' AS start_at) AS dates`,
      [candidate.slot, candidate.request]);
      await tx.query('SELECT tnm_private.reserve_request_tuition($1)', [candidate.request]);
      return (await tx.query('SELECT tnm_private.enqueue_scheduling_candidate($1,$2,$3) AS result',
        [learner, candidate.request, candidate.operation])).rows;
    });
    const selected = async () => (await run('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [post])).rows;
    const applications = async () => (await run('SELECT id,status FROM public.class_applications WHERE class_post_id=$1 ORDER BY id', [post])).rows;
    const requests = async () => (await run('SELECT id,status FROM public.tutoring_requests WHERE class_post_id=$1 ORDER BY id', [post])).rows;
    const ledger = async () => (await run(`SELECT r.request_id,t.id,t.transaction_type,t.status,
      array_agg(e.amount_minor::text ORDER BY e.financial_account_id) AS entries
      FROM tnm_private.request_tuition_reservations r JOIN public.ledger_transactions t ON t.id IN (r.initial_transaction_id,r.final_transaction_id)
      JOIN public.ledger_entries e ON e.transaction_id=t.id
      GROUP BY r.request_id,t.id ORDER BY r.request_id,t.transaction_type`)).rows;
    const ledgerTotals = async () => (await run(`SELECT (SELECT count(*)::int FROM public.ledger_transactions) AS transactions,
      count(*)::int AS entries, coalesce(sum(amount_minor),0)::text AS net FROM public.ledger_entries`)).rows;

    expect(await selected()).toEqual([{ status: 'open', selected_application_id: null }]);
    expect(await applications()).toEqual([{ id: first.application, status: 'submitted' }, { id: second.application, status: 'submitted' }]);
    expect(await requests()).toEqual([]);
    expect(await ledger()).toEqual([]);
    expect(await ledgerTotals()).toEqual([{ transactions: 0, entries: 0, net: '0' }]);
    expect(await select(first)).toEqual([{
      result: expect.objectContaining({ requestId: first.request, status: 'queued' }),
    }]);
    await expect(select(second)).rejects.toMatchObject({ code: 'TF003' });
    expect(await selected()).toEqual([{ status: 'open', selected_application_id: first.application }]);
    expect(await applications()).toEqual([{ id: first.application, status: 'selected' }, { id: second.application, status: 'submitted' }]);
    expect(await requests()).toEqual([{ id: first.request, status: 'pending' }]);
    const held = await ledger();
    expect(held).toEqual([expect.objectContaining({ request_id: first.request, id: expect.any(String),
      transaction_type: 'escrow_hold', status: 'posted', entries: ['-252000', '252000'] })]);

    for (const attempt of [1, 2, 3]) {
      await run(`SELECT pg_sleep(greatest(0,extract(epoch FROM greatest(b.closes_at,b.retry_after)-clock_timestamp())))
        FROM tnm_private.scheduling_batches b JOIN tnm_private.scheduling_candidates c ON c.batch_id=b.id
        WHERE c.request_id=$1`, [first.request]);
      const [{ result: lease }] = (await run<{ result: { id: string; leaseToken: string } }>(
        'SELECT tnm_private.claim_scheduling_batch() AS result',
      )).rows;
      expect(lease).toMatchObject({ attempt, members: [{ requestId: first.request, actorId: learner, operationId: first.operation }] });
      await run('SELECT tnm_private.retry_scheduling_batch($1,$2,$3)', [lease.id, lease.leaseToken, 'INVALID_SCHEDULE']);
      if (attempt < 3) {
        expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 0 }]);
        expect(await selected()).toEqual([{ status: 'open', selected_application_id: first.application }]);
        expect(await ledger()).toEqual(held);
      }
    }
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 1 }]);
    expect(await selected()).toEqual([{ status: 'open', selected_application_id: null }]);
    expect(await applications()).toEqual([{ id: first.application, status: 'schedule_conflict' }, { id: second.application, status: 'submitted' }]);
    expect(await requests()).toEqual([{ id: first.request, status: 'schedule_conflict' }]);
    const released = await ledger();
    expect(released).toEqual([...held, expect.objectContaining({ request_id: first.request, id: expect.any(String),
      transaction_type: 'refund', status: 'posted', entries: ['252000', '-252000'] })]);
    expect(await ledgerTotals()).toEqual([{ transactions: 2, entries: 4, net: '0' }]);

    expect(await select(second)).toEqual([{
      result: expect.objectContaining({ requestId: second.request, status: 'queued' }),
    }]);
    const afterReselection = await ledger();
    expect(afterReselection).toEqual([...released, expect.objectContaining({ request_id: second.request, id: expect.any(String),
      transaction_type: 'escrow_hold', status: 'posted', entries: ['-252000', '252000'] })]);
    expect((await run('SELECT tnm_private.close_due_pending_request($1,false) AS changed', [first.request])).rows).toEqual([{ changed: false }]);
    expect((await run('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 0 }]);
    expect(await applications()).toEqual([{ id: first.application, status: 'schedule_conflict' }, { id: second.application, status: 'selected' }]);
    expect(await selected()).toEqual([{ status: 'open', selected_application_id: second.application }]);
    expect(await requests()).toEqual([{ id: first.request, status: 'schedule_conflict' }, { id: second.request, status: 'pending' }]);
    expect(await ledger()).toEqual(afterReselection);
    expect(await ledgerTotals()).toEqual([{ transactions: 3, entries: 6, net: '0' }]);
    expect((await run('SELECT count(*)::int AS bound FROM public.lessons')).rows).toEqual([{ bound: 0 }]);
    expect((await run('SELECT count(*)::int AS bound FROM public.confirmed_schedule_slots')).rows).toEqual([{ bound: 0 }]);
  });

  it('keeps authenticated clients out of the direct RPC and consent store', async () => {
    await db.exec('SET ROLE authenticated');
    await expect(approve()).rejects.toMatchObject({ code: '42501' });
    await expect(run('SELECT * FROM tnm_private.direct_request_consents')).rejects.toMatchObject({ code: '42501' });
  });

  it('rejects shared Auth UID even when separate role accounts exist', async () => {
    await run('UPDATE public.users SET auth_user_id=$1 WHERE id=$2', [id(31), learner]);
    await role(tutor);
    await expect(approve()).rejects.toMatchObject({ code: 'TE002' });
    await role(learner);
    await expect(reserve()).rejects.toMatchObject({ code: 'TE002' });
  });

  it('rechecks verified subject at funding, then again before admission', async () => {
    await role(tutor);
    await approve();
    await db.exec('RESET ROLE');
    await run("UPDATE public.user_identity_documents SET verification_status='superseded' WHERE user_id=$1", [learner]);
    await role(learner);
    await expect(reserve()).rejects.toMatchObject({ code: 'TE003' });
    await db.exec('RESET ROLE');
    await run("UPDATE public.user_identity_documents SET verification_status='verified' WHERE user_id=$1", [learner]);
    await role(learner);
    await reserve();
    await db.exec('RESET ROLE');
    await run('UPDATE public.user_identity_documents SET document_number_hash=decode(repeat(\'a1\',32),\'hex\') WHERE user_id=$1', [learner]);
    await role(learner);
    await expect(queue()).rejects.toMatchObject({ code: 'TE003' });
  });
});
