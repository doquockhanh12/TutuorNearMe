import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
const migration = readFileSync(
  new URL(
    '../../../../supabase/migrations/20261107121539_attendance_capture_geofence_watermarks.sql',
    import.meta.url,
  ),
  'utf8',
);
const ids = {
  tutor: '11111111-1111-4111-8111-111111111111',
  learner: '22222222-2222-4222-8222-222222222222',
  profile: '33333333-3333-4333-8333-333333333333',
  lesson: '44444444-4444-4444-8444-444444444444',
  other: '55555555-5555-4555-8555-555555555555',
};
const dependencies = `
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE ROLE supabase_auth_admin;CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
GRANT USAGE ON SCHEMA public,tnm_private TO tnm_backend;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text DEFAULT 'active',identity_verification_status text DEFAULT 'verified');
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid REFERENCES public.users(id));
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,status text);
CREATE TABLE public.confirmed_schedule_slots(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid NOT NULL DEFAULT gen_random_uuid(),tutor_id uuid,learner_id uuid,format text DEFAULT 'in_person',status text DEFAULT 'scheduled',starts_at timestamptz,ends_at timestamptz,latitude numeric,longitude numeric,meeting_url text,updated_at timestamptz DEFAULT clock_timestamp(),confirmed_schedule_slot_id uuid);
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE tnm_private.lesson_evidence(id uuid PRIMARY KEY,lesson_id uuid REFERENCES public.lessons(id),owner_user_id uuid,purpose text,object_path text UNIQUE,status text DEFAULT 'pending',sha256 text,size_bytes integer,mime_type text,uploaded_at timestamptz);
CREATE TABLE tnm_private.lesson_completions(lesson_id uuid PRIMARY KEY,status text);
CREATE TABLE tnm_private.lesson_completion_windows(lesson_id uuid PRIMARY KEY, group_lesson_ids uuid[] NOT NULL, revision integer NOT NULL);
CREATE TABLE tnm_private.lesson_teaching_outcomes(lesson_id uuid PRIMARY KEY,outcome text NOT NULL DEFAULT 'completed');
CREATE TABLE tnm_private.lesson_no_show_decisions(lesson_id uuid,tutor_user_id uuid,revision integer,decision text);
CREATE TABLE tnm_private.lesson_absence_resolutions(lesson_id uuid,actor_role text,subject_account_id uuid,revision integer,decision text);
CREATE TABLE tnm_private.test_absence_appeal_verdicts(lesson_id uuid,actor_role text,subject_account_id uuid,decision text);
CREATE FUNCTION tnm_private.class_absence_appeal_verdict(uuid,text,uuid)
RETURNS TABLE(finalized_at timestamptz,outcome text) LANGUAGE sql AS $$
  SELECT clock_timestamp(), decision FROM tnm_private.test_absence_appeal_verdicts WHERE lesson_id=$1 AND actor_role=$2 AND subject_account_id=$3
$$;
CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(uuid) RETURNS text LANGUAGE sql AS $$
  SELECT outcome FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1
$$;
CREATE TABLE tnm_private.lesson_attendance_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lesson_id uuid,tutor_user_id uuid,event_type text,evidence_id uuid UNIQUE,recorded_at timestamptz,latitude numeric(9,6) NOT NULL,longitude numeric(9,6) NOT NULL,accuracy_m numeric NOT NULL,distance_m numeric(12,2),verification_result text,anomaly_flags jsonb);
CREATE VIEW tnm_private.lesson_attendance_effective_events AS SELECT * FROM tnm_private.lesson_attendance_events;
CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Immutable proof' USING ERRCODE='42501'; END $$;
CREATE FUNCTION tnm_private.validate_lesson_attendance_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER validate_attendance BEFORE INSERT ON tnm_private.lesson_attendance_events FOR EACH ROW EXECUTE FUNCTION tnm_private.validate_lesson_attendance_event();
CREATE FUNCTION tnm_private.wallet_sandbox_authorize(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION tnm_private.lesson_workflow_funded(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('attendance_test.funded',true) IS DISTINCT FROM 'false' $$;
CREATE FUNCTION tnm_private.lesson_attendance_case(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('events','[]'::jsonb) $$;
CREATE FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"legacy":true}'::jsonb $$;
REVOKE ALL ON tnm_private.lesson_evidence,tnm_private.lesson_attendance_events FROM PUBLIC,anon,authenticated,tnm_backend;
`;
// The new migration runs on actual embedded PostgreSQL. Prior funding/auth helpers above are explicit dependency doubles.
describe('Attendance capture migration and geofence invariants', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(dependencies);
    await db.exec(migration);
    await db.exec(
      readFileSync(
        new URL(
          '../../../../supabase/migrations/20261107123805_attendance_required_lesson_location.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    await db.exec(readFileSync(new URL(
      '../../../../supabase/migrations/20261127161826_online_attendance_camera_evidence.sql',
      import.meta.url,
    ), 'utf8'));
    await db.exec(readFileSync(new URL(
      '../../../../supabase/migrations/20261127162145_online_lesson_meeting_url.sql',
      import.meta.url,
    ), 'utf8'));
    await db.exec(readFileSync(new URL(
      '../../../../supabase/migrations/20261127164311_attendance_group_boundaries.sql',
      import.meta.url,
    ), 'utf8'));
    await db.exec(readFileSync(new URL(
      '../../../../supabase/migrations/20261128003215_prior_checkout_obligation.sql',
      import.meta.url,
    ), 'utf8'));
    await db.exec(readFileSync(new URL(
      '../../../../supabase/migrations/20261128103000_attendance_intent_group_revision.sql',
      import.meta.url,
    ), 'utf8'));
  });
  afterAll(async () => {
    await db.close();
  });
  beforeEach(async () => {
    await db.exec('BEGIN');
    await db.query(
      "INSERT INTO public.users(id,role) VALUES($1,'tutor'),($2,'learner'),($3,'tutor')",
      [ids.tutor, ids.learner, ids.other],
    );
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [
      ids.profile,
      ids.tutor,
    ]);
    await db.query(
      "INSERT INTO public.lessons(id,tutor_id,learner_id,starts_at,ends_at,latitude,longitude) VALUES($1,$2,$3,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '10 minutes',0,0)",
      [ids.lesson, ids.profile, ids.learner],
    );
    await db.exec('SET LOCAL ROLE tnm_backend');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [
      ids.tutor,
    ]);
  });
  afterEach(async () => {
    await db.exec('ROLLBACK');
  });
  const call = async (
    action: string,
    id: string | null = null,
    nonce: string | null = null,
    body: object = {},
    op = randomUUID(),
    lesson = ids.lesson,
  ) =>
    (
      await db.query<{ data: any }>(
        'SELECT tnm_private.attendance_capture_command($1,$2,$3,$4,$5,$6,$7) AS data',
        [ids.tutor, lesson, action, id, nonce, op, JSON.stringify(body)],
      )
    ).rows[0].data;
  const intent = (eventType = 'check_in') =>
    call('intent', null, null, { eventType });
  const gps = (
    c: any,
    body: object = {
      outcome: 'measured',
      latitude: 0,
      longitude: 0,
      accuracyM: 20,
    },
  ) => call('gps', c.captureId, c.captureNonce, body);
  const photo = async (c: any, character = 'a') => {
    await call('photo', c.captureId, c.captureNonce, {
      sha256: character.repeat(64),
      pixelSha256: character.repeat(64),
      size: 128,
    });
    return call('photo-stored', c.captureId, c.captureNonce, {
      etag: '"original-v1"',
    });
  };
  const finish = async (c: any, op = randomUUID()) => {
    const frozen = await call('prepare', c.captureId, c.captureNonce, {}, op);
    return call(
      'complete',
      c.captureId,
      c.captureNonce,
      {
        processingLease: frozen.processingLease,
        sha256: 'b'.repeat(64),
        size: 256,
        etag: '"wm-v1"',
      },
      op,
    );
  };
  for (const passingAttempt of [1, 2, 3])
    it(`automatically verifies GPS passing on attempt ${passingAttempt} with one event`, async () => {
      const c = await intent();
      await photo(c);
      for (let n = 1; n < passingAttempt; n++)
        await gps(c, {
          outcome: 'measured',
          latitude: 0.01,
          longitude: 0,
          accuracyM: 5,
        });
      const measured = await gps(c);
      expect(measured.attemptCount).toBe(passingAttempt);
      const done = await finish(c);
      expect(done.result.verificationResult).toBe('verified');
      await db.exec('RESET ROLE');
      expect(
        (
          await db.query<{ n: number }>(
            'SELECT count(*)::integer n FROM tnm_private.lesson_attendance_events',
          )
        ).rows[0].n,
      ).toBe(1);
    });
  it('blocks checkout before the database scheduled end even after early check-in', async () => {
    const c = await intent();
    await photo(c);
    await gps(c);
    await finish(c);
    await expect(intent('check_out')).rejects.toMatchObject({ code: 'AT011' });
  });
  it('records three failed GPS samples as a single review-required event', async () => {
    const c = await intent();
    await photo(c);
    for (let n = 0; n < 3; n++)
      await gps(c, {
        outcome: 'measured',
        latitude: 0.01,
        longitude: 0,
        accuracyM: 5,
      });
    const done = await finish(c);
    expect(done.result.verificationResult).toBe('review_required');
    expect(done.result.anomalyFlags).toContain('geofence_review_required');
  });
  it('permits timeout/unavailable review after three attempts but forbids permission denial', async () => {
    const c = await intent();
    await photo(c);
    await db.exec('SAVEPOINT denied');
    await expect(
      gps(c, { outcome: 'permission_denied' }),
    ).rejects.toMatchObject({ code: 'AT007' });
    await db.exec('ROLLBACK TO SAVEPOINT denied');
    expect(
      (await call('status', c.captureId, c.captureNonce)).attemptCount,
    ).toBe(0);
    for (let n = 0; n < 3; n++)
      await gps(c, { outcome: n === 0 ? 'timeout' : 'unavailable' });
    const done = await finish(c);
    expect(done.result.verificationResult).toBe('review_required');
    expect(done.result.anomalyFlags).toContain('gps_unavailable');
  });
  it('enforces boundary accuracy20 and distance plus accuracy50 using authoritative coordinates', async () => {
    await db.exec('RESET ROLE');
    const check = async (lat: number, accuracy: number) =>
      (
        await db.query<{ data: any }>(
          'SELECT tnm_private.attendance_geofence($1,0,$2,0,0) data',
          [lat, accuracy],
        )
      ).rows[0].data;
    expect((await check(0, 20)).passed).toBe(true);
    expect((await check(0, 20.0001)).passed).toBe(false);
    const latitude = (distance: number) =>
      ((distance / 6371000) * 180) / Math.PI;
    expect((await check(latitude(29.99), 20)).passed).toBe(true);
    expect((await check(latitude(30), 20)).passed).toBe(true);
    expect((await check(latitude(30.01), 20)).passed).toBe(false);
    expect((await check(latitude(50), 0.01)).passed).toBe(false);
  });
  it('rejects expired sessions without committing events', async () => {
    const c = await intent();
    await db.exec('RESET ROLE');
    await db.query(
      "UPDATE tnm_private.lesson_attendance_captures SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [c.captureId],
    );
    await db.exec('SET LOCAL ROLE tnm_backend');
    await expect(gps(c)).rejects.toMatchObject({ code: 'AT006' });
  });
  it('requires immutable original and GPS before preparing final submission', async () => {
    const c = await intent();
    await expect(
      call('prepare', c.captureId, c.captureNonce),
    ).rejects.toMatchObject({ code: 'AT009' });
  });
  it('blocks a raw legacy attendance call and direct table access', async () => {
    await db.exec('SAVEPOINT legacy');
    await expect(
      db.query("SELECT tnm_private.lesson_workflow($1,$2,'attendance','{}')", [
        ids.tutor,
        ids.lesson,
      ]),
    ).rejects.toMatchObject({ code: 'AT020' });
    await db.exec('ROLLBACK TO SAVEPOINT legacy');
    await expect(
      db.query('SELECT * FROM tnm_private.lesson_attendance_captures'),
    ).rejects.toMatchObject({ code: '42501' });
  });
  it('does not infer financial completion or release from a verified check-in', async () => {
    const c = await intent();
    await photo(c);
    await gps(c);
    await finish(c);
    await db.exec('RESET ROLE');
    expect(
      (
        await db.query<{ n: number }>(
          'SELECT count(*)::integer n FROM tnm_private.lesson_completions',
        )
      ).rows[0].n,
    ).toBe(0);
  });
  const denied = async (work: () => Promise<unknown>, code: string) => {
    await db.exec('SAVEPOINT expected_error');
    await expect(work()).rejects.toMatchObject({ code });
    await db.exec('ROLLBACK TO SAVEPOINT expected_error');
  };
  it('requires saved coordinates for in-person lessons at the database boundary', async () => {
    await db.exec('RESET ROLE');
    await denied(
      () =>
        db.query('UPDATE public.lessons SET latitude=NULL WHERE id=$1', [
          ids.lesson,
        ]),
      '23514',
    );
  });
  it('records online attendance from fresh photo evidence and rejects GPS', async () => {
    await db.exec('RESET ROLE');
    await db.query("UPDATE public.lessons SET format='online', latitude=NULL, longitude=NULL WHERE id=$1", [ids.lesson]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    const capture = await intent();
    expect(capture.gpsRequired).toBe(false);
    await denied(() => gps(capture), 'AT012');
    await denied(() => finish(capture), 'AT009');
    await photo(capture);
    const done = await finish(capture);
    expect(done).toMatchObject({
      state: 'completed', gpsAttempts: [], latitude: null, longitude: null,
      result: { evidenceStatus: 'ready', verificationResult: 'verified', anomalyFlags: [] },
    });
  });
  it('invalidates an open capture when the confirmed group splits and requires the current boundary', async () => {
    const following = randomUUID();
    await db.exec('RESET ROLE');
    await db.query(`INSERT INTO public.lessons(id,tutor_id,learner_id,format,starts_at,ends_at)
      SELECT $2,tutor_id,learner_id,'online',ends_at,ends_at+interval '1 hour' FROM public.lessons WHERE id=$1`,
      [ids.lesson, following]);
    await db.query(`INSERT INTO tnm_private.lesson_completion_windows VALUES
      ($1,ARRAY[$1,$2]::uuid[],1),($2,ARRAY[$1,$2]::uuid[],1)`, [ids.lesson, following]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    const capture = await intent();
    await denied(() => call('intent', null, null, { eventType: 'check_in' }, randomUUID(), following), 'AT013');
    await denied(() => intent('check_out'), 'AT013');
    await db.exec('RESET ROLE');
    await db.query(`UPDATE tnm_private.lesson_completion_windows SET group_lesson_ids=ARRAY[lesson_id], revision=2`);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => gps(capture), 'AT013');
    const replacement = await intent();
    expect(replacement.captureId).not.toBe(capture.captureId);
    await denied(() => call('intent', null, null, { eventType: 'check_in' }, randomUUID(), following), 'AT014');
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO tnm_private.lesson_teaching_outcomes(lesson_id) VALUES ($1)', [ids.lesson]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    const laterCapture = await call('intent', null, null, { eventType: 'check_in' }, randomUUID(), following);
    expect(laterCapture.lessonId).toBe(following);
  });
  it('checks the displayed revision and current boundary before allocating evidence', async () => {
    const following = randomUUID();
    await db.exec('RESET ROLE');
    await db.query(`INSERT INTO public.tutoring_requests
      SELECT request_id,'accepted' FROM public.lessons WHERE id=$1`, [ids.lesson]);
    await db.query(`INSERT INTO public.lessons(id,request_id,tutor_id,learner_id,starts_at,ends_at,latitude,longitude)
      SELECT $2,request_id,tutor_id,learner_id,ends_at,ends_at+interval '10 minutes',latitude,longitude
      FROM public.lessons WHERE id=$1`, [ids.lesson, following]);
    await db.query(`UPDATE public.lessons SET confirmed_schedule_slot_id=id WHERE id IN ($1,$2)`, [ids.lesson,following]);
    await db.query(`INSERT INTO public.confirmed_schedule_slots
      SELECT confirmed_schedule_slot_id,request_id,learner_id,tutor_id,starts_at,ends_at,'confirmed'
      FROM public.lessons WHERE id IN ($1,$2)`, [ids.lesson,following]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    const group = (actor: string, lesson: string) => db.query<{revision:string;lesson_ids:string[]}>(
      'SELECT lesson_ids,revision FROM tnm_private.lesson_attendance_group($1,$2)', [actor,lesson]);
    const [displayed] = (await group(ids.tutor,ids.lesson)).rows;
    expect(displayed.lesson_ids).toEqual([ids.lesson,following]);
    expect(displayed.revision).toMatch(/^[0-9a-f]{64}$/u);
    expect((await group(ids.tutor,following)).rows).toEqual([displayed]);
    expect((await group(ids.other,ids.lesson)).rows).toEqual([]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [ids.learner]);
    expect((await group(ids.learner,ids.lesson)).rows).toEqual([displayed]);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [ids.tutor]);

    const withRevision = (revision: unknown, lesson = ids.lesson, operation = randomUUID()) =>
      call('intent', null, null, {eventType:'check_in',groupRevision:revision}, operation, lesson);
    await denied(() => withRevision(null), 'AT001');
    await denied(() => withRevision('0'.repeat(64)), 'AT013');
    await denied(() => withRevision(displayed.revision,following), 'AT013');
    await db.exec('RESET ROLE');
    expect((await db.query('SELECT id FROM tnm_private.lesson_evidence')).rows).toEqual([]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    const operation = randomUUID();
    const capture = await withRevision(displayed.revision,ids.lesson,operation);
    expect(await withRevision(displayed.revision,ids.lesson,operation)).toMatchObject({captureId:capture.captureId});
    await denied(() => withRevision('0'.repeat(64),ids.lesson,operation), 'AT004');

    await db.exec('RESET ROLE');
    await db.query("UPDATE public.confirmed_schedule_slots SET status='cancelled' WHERE id=$1", [following]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    expect((await group(ids.tutor,ids.lesson)).rows).toEqual([]);
    await denied(() => withRevision(displayed.revision), 'AT013');
    await denied(() => gps(capture), 'AT013');
    await db.exec('RESET ROLE');
    expect((await db.query('SELECT id FROM tnm_private.lesson_evidence')).rows).toEqual([{id:capture.evidenceId}]);
  });
  it.each([
    { source: 'a Learner outcome', completion: `INSERT INTO tnm_private.lesson_teaching_outcomes(lesson_id,outcome) VALUES($1,'completed')` },
    { source: 'a legacy confirmation', completion: `INSERT INTO tnm_private.lesson_completions VALUES($1,'completion_confirmed')` },
  ])('checks a different class and waits for the whole earlier group closed by $source', async ({ completion }) => {
    const [first, second, earlierRequest, otherProfile, otherLesson] = Array.from({ length: 5 }, randomUUID);
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO public.tutor_profiles VALUES ($1,$2)', [otherProfile, ids.other]);
    await db.query(`INSERT INTO public.lessons(id,request_id,tutor_id,learner_id,format,starts_at,ends_at) VALUES
      ($1,$3,$4,$6,'online',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour'),
      ($2,$3,$4,$6,'online',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '2 minutes'),
      ($7,gen_random_uuid(),$5,$6,'online',clock_timestamp()-interval '4 hours',clock_timestamp()-interval '3 hours')`,
      [first, second, earlierRequest, ids.profile, otherProfile, ids.learner, otherLesson]);
    await db.query(`INSERT INTO tnm_private.lesson_completion_windows VALUES
      ($1,ARRAY[$1,$2]::uuid[],1),($2,ARRAY[$1,$2]::uuid[],1)`, [first, second]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => intent(), 'AT014');
    await db.exec('RESET ROLE');
    const rejected = await db.query('SELECT count(*)::int AS count FROM tnm_private.lesson_evidence');
    expect(rejected.rows).toEqual([{ count: 0 }]);
    await db.query(`INSERT INTO tnm_private.lesson_teaching_outcomes(lesson_id,outcome) VALUES($1,'not_completed')`, [first]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => intent(), 'AT014');
    await db.exec('RESET ROLE');
    await db.query(completion, [second]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    expect(await intent()).toMatchObject({ lessonId: ids.lesson });
  });

  it.each(['completed', 'not_completed', 'cancelled'])('stops an in-flight checkout when the lesson becomes %s and permits the next lesson', async (finalState) => {
    const next = randomUUID();
    await db.exec('RESET ROLE');
    await db.query(`UPDATE public.lessons SET format='online', starts_at=clock_timestamp()-interval '2 hours',
      ends_at=clock_timestamp()-interval '1 hour' WHERE id=$1`, [ids.lesson]);
    await db.query(`INSERT INTO public.lessons(id,tutor_id,learner_id,format,starts_at,ends_at) VALUES
      ($1,$2,$3,'online',clock_timestamp()-interval '1 minute',clock_timestamp()+interval '15 minutes')`, [next, ids.profile, ids.learner]);
    // The earlier check-in is historical fixture data, separate from the checkout being tested.
    await db.exec('ALTER TABLE tnm_private.lesson_attendance_events DISABLE TRIGGER validate_attendance');
    await db.query(`INSERT INTO tnm_private.lesson_attendance_events
      (lesson_id,tutor_user_id,event_type,evidence_id,recorded_at,verification_result)
      SELECT id,$2,'check_in',$3,starts_at,'verified' FROM public.lessons WHERE id=$1`, [ids.lesson, ids.tutor, randomUUID()]);
    await db.exec('ALTER TABLE tnm_private.lesson_attendance_events ENABLE TRIGGER validate_attendance');
    await db.exec('SET LOCAL ROLE tnm_backend');
    const capture = await intent('check_out');
    await photo(capture);
    const operation = randomUUID();
    const frozen = await call('prepare', capture.captureId, capture.captureNonce, {}, operation);

    await db.exec('RESET ROLE');
    if (finalState === 'cancelled') {
      await db.query(`UPDATE public.lessons SET status='cancelled' WHERE id=$1`, [ids.lesson]);
    } else {
      await db.query('INSERT INTO tnm_private.lesson_teaching_outcomes(lesson_id,outcome) VALUES($1,$2)', [ids.lesson, finalState]);
    }
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => call('complete', capture.captureId, capture.captureNonce, {
      processingLease: frozen.processingLease, sha256: 'b'.repeat(64), size: 256, etag: '"wm-v1"',
    }, operation), 'AT004');
    await denied(() => intent('check_out'), 'AT004');
    expect(await call('intent', null, null, { eventType: 'check_in' }, randomUUID(), next)).toMatchObject({ lessonId: next });
    await db.exec('RESET ROLE');
    expect((await db.query('SELECT event_type FROM tnm_private.lesson_attendance_events')).rows).toEqual([{ event_type: 'check_in' }]);
    expect((await db.query(`SELECT id FROM tnm_private.lesson_evidence WHERE status='ready'`)).rows).toEqual([]);
  });
  it('requires verified checkout or a valid no-class finding and honors a finalized absence reversal', async () => {
    const [previous, fakeEvidence] = Array.from({ length: 2 }, randomUUID);
    await db.exec('RESET ROLE');
    await db.query(`INSERT INTO public.lessons(id,tutor_id,learner_id,format,starts_at,ends_at) VALUES
      ($1,$2,$3,'online',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour')`,
      [previous, ids.profile, ids.learner]);
    await db.exec('ALTER TABLE tnm_private.lesson_attendance_events DISABLE TRIGGER validate_attendance');
    const event = await db.query<{ id: string }>(`INSERT INTO tnm_private.lesson_attendance_events
      (lesson_id,tutor_user_id,event_type,evidence_id,recorded_at,verification_result)
      VALUES ($1,$2,'check_out',$3,clock_timestamp()-interval '40 minutes','review_required') RETURNING id`,
      [previous, ids.tutor, fakeEvidence]);
    await db.exec('ALTER TABLE tnm_private.lesson_attendance_events ENABLE TRIGGER validate_attendance');
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => intent(), 'AT014');
    await db.exec('RESET ROLE');
    await db.query(`INSERT INTO tnm_private.lesson_absence_resolutions VALUES($1,'tutor',$2,1,'verified_absence')`,
      [previous, ids.tutor]);
    await db.query(`INSERT INTO tnm_private.test_absence_appeal_verdicts VALUES($1,'tutor',$2,'not_verified')`,
      [previous, ids.tutor]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => intent(), 'AT014');
    await db.exec('RESET ROLE');
    await db.query(`UPDATE tnm_private.lesson_attendance_events SET verification_result='verified' WHERE id=$1`, [event.rows[0].id]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    expect(await intent()).toMatchObject({ lessonId: ids.lesson });
  });
  it('rechecks the preceding schedule after capture and again after prepare', async () => {
    const previous = randomUUID();
    await db.exec('RESET ROLE');
    await db.query(`INSERT INTO public.lessons(id,tutor_id,learner_id,format,status,starts_at,ends_at) VALUES
      ($1,$2,$3,'online','cancelled',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour')`,
      [previous, ids.profile, ids.learner]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    const c = await intent();
    await gps(c);
    await photo(c);
    const setPriorStatus = async (status: string) => {
      await db.exec('RESET ROLE');
      await db.query('UPDATE public.lessons SET status=$2 WHERE id=$1', [previous, status]);
      await db.exec('SET LOCAL ROLE tnm_backend');
    };
    const op = randomUUID();
    const prepare = () => call('prepare', c.captureId, c.captureNonce, {}, op);
    await setPriorStatus('scheduled');
    await denied(prepare, 'AT014');
    await setPriorStatus('cancelled');
    const frozen = await prepare();
    await setPriorStatus('scheduled');
    await denied(() => call(
      'complete', c.captureId, c.captureNonce,
      { processingLease: frozen.processingLease, sha256: 'b'.repeat(64), size: 256, etag: '"wm-v1"' }, op,
    ), 'AT014');
    await db.exec('RESET ROLE');
    const events = await db.query('SELECT count(*)::int AS count FROM tnm_private.lesson_attendance_events');
    expect(events.rows).toEqual([{ count: 0 }]);
  });
  it('lets only the owner set a funded online meeting URL, without storing it in audit metadata', async () => {
    const url = 'https://room.example.org/live?key=private';
    const update = (actor: string, link = url) => db.query(
      'SELECT tnm_private.set_online_lesson_meeting_url($1,$2,$3)', [actor, ids.lesson, link],
    );
    await denied(() => update(ids.tutor), 'ML009');
    await db.exec('RESET ROLE');
    await db.query("UPDATE public.lessons SET format='online' WHERE id=$1", [ids.lesson]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => update(ids.tutor, 'https://user@room.example.org'), '22023');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [ids.other]);
    await denied(() => update(ids.other), 'ML004');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [ids.tutor]);
    await update(ids.tutor);
    await update(ids.tutor);
    await db.exec('RESET ROLE');
    expect((await db.query('SELECT meeting_url FROM public.lessons WHERE id=$1', [ids.lesson])).rows)
      .toEqual([{ meeting_url: url }]);
    expect((await db.query("SELECT metadata FROM public.audit_logs WHERE action='lesson.meeting_url.updated'")).rows)
      .toEqual([{ metadata: {} }]);
    await db.query("UPDATE public.lessons SET status='cancelled' WHERE id=$1", [ids.lesson]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(() => update(ids.tutor), 'ML009');
  });
  it('keeps late check-in and insufficient-duration check-out in Admin review',async()=>{
    await db.exec('RESET ROLE');
    await db.query("UPDATE public.lessons SET starts_at=clock_timestamp()-interval '30 minutes',ends_at=clock_timestamp()-interval '1 minute' WHERE id=$1",[ids.lesson]);
    await db.exec('SET LOCAL ROLE tnm_backend');
    await denied(()=>intent('check_out'),'TF015');
    const checkin=await intent();await photo(checkin);await gps(checkin);const arrival=await finish(checkin);
    expect(arrival.result.verificationResult).toBe('review_required');
    expect(arrival.result.anomalyFlags).toContain('check_in_after_scheduled_end');
    const checkout=await intent('check_out');await photo(checkout,'c');await gps(checkout);const departure=await finish(checkout);
    expect(departure.result.verificationResult).toBe('review_required');
    expect(departure.result.anomalyFlags).toContain('insufficient_recorded_duration');
    expect(departure.result.anomalyFlags).toContain('check_in_unverified');
  });
  it('binds the nonce, actor and lesson and revalidates held tuition', async () => {
    const c = await intent();
    await denied(() => call('status', c.captureId, randomUUID()), 'AT002');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [
      ids.other,
    ]);
    await denied(() => call('status', c.captureId, c.captureNonce), 'AT002');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [
      ids.tutor,
    ]);
    await db.exec("SET LOCAL attendance_test.funded='false'");
    await denied(() => gps(c), 'TF011');
  });
  it('replays GPS idempotently and rejects a changed payload or fourth measurement', async () => {
    const c = await intent(),
      op = randomUUID();
    const payload = {
      outcome: 'measured',
      latitude: 0.01,
      longitude: 0,
      accuracyM: 5,
    };
    await call('gps', c.captureId, c.captureNonce, payload, op);
    expect(
      (await call('gps', c.captureId, c.captureNonce, payload, op))
        .attemptCount,
    ).toBe(1);
    await denied(
      () =>
        call(
          'gps',
          c.captureId,
          c.captureNonce,
          { ...payload, accuracyM: 6 },
          op,
        ),
      'AT004',
    );
    await gps(c, payload);
    await gps(c, payload);
    await denied(() => gps(c, payload), 'AT004');
  });
  it('keeps a frozen server timestamp across processing failure and retry', async () => {
    const c = await intent(),
      op = randomUUID();
    await photo(c);
    await gps(c);
    const first = await call('prepare', c.captureId, c.captureNonce, {}, op);
    await denied(
      () => call('prepare', c.captureId, c.captureNonce, {}, op),
      'AT010',
    );
    await call(
      'failed',
      c.captureId,
      c.captureNonce,
      { processingLease: first.processingLease },
      op,
    );
    await denied(() => call('prepare', c.captureId, c.captureNonce), 'AT004');
    const retry = await call('prepare', c.captureId, c.captureNonce, {}, op);
    expect(retry.recordedAt).toBe(first.recordedAt);
    expect(retry.processingLease).not.toBe(first.processingLease);
  });
  it('rolls back invalid finalization without ready evidence or an attendance event', async () => {
    const c = await intent(),
      op = randomUUID();
    await photo(c);
    await gps(c);
    const prepared = await call('prepare', c.captureId, c.captureNonce, {}, op);
    await denied(
      () =>
        call(
          'complete',
          c.captureId,
          c.captureNonce,
          {
            processingLease: prepared.processingLease,
            sha256: 'invalid',
            size: 10,
            etag: '"v1"',
          },
          op,
        ),
      'AT001',
    );
    await db.exec('RESET ROLE');
    expect(
      (
        await db.query<{ status: string }>(
          'SELECT status FROM tnm_private.lesson_evidence WHERE id=$1',
          [c.evidenceId],
        )
      ).rows[0].status,
    ).toBe('pending');
    expect(
      (
        await db.query<{ n: number }>(
          'SELECT count(*)::int n FROM tnm_private.lesson_attendance_events',
        )
      ).rows[0].n,
    ).toBe(0);
  });
  it('returns committed result after TTL on the same operation, without duplicate events', async () => {
    const c = await intent(),
      op = randomUUID();
    await photo(c);
    await gps(c);
    const first = await finish(c, op);
    await db.exec('RESET ROLE');
    await db.query(
      "UPDATE tnm_private.lesson_attendance_captures SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [c.captureId],
    );
    await db.exec('SET LOCAL ROLE tnm_backend');
    expect(
      (await call('prepare', c.captureId, c.captureNonce, {}, op)).result,
    ).toEqual(first.result);
    await denied(() => call('prepare', c.captureId, c.captureNonce), 'AT004');
    await denied(() => intent(), 'AT004');
  });
  it('rejects reused decoded pixels for a replacement capture', async () => {
    const first = await intent();
    await photo(first);
    await db.exec('RESET ROLE');
    await db.query(
      "UPDATE tnm_private.lesson_attendance_captures SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [first.captureId],
    );
    await db.exec('SET LOCAL ROLE tnm_backend');
    const second = await intent();
    await denied(
      () =>
        call('photo', second.captureId, second.captureNonce, {
          sha256: 'c'.repeat(64),
          pixelSha256: 'a'.repeat(64),
          size: 129,
        }),
      'AT008',
    );
  });
  it('claims only expired uncommitted captures and retries cleanup with leases', async () => {
    const c = await intent();
    await photo(c);
    await db.exec('RESET ROLE');
    await db.query(
      "UPDATE tnm_private.lesson_attendance_captures SET expires_at=clock_timestamp()-interval '16 minutes' WHERE id=$1",
      [c.captureId],
    );
    await db.exec('SET LOCAL ROLE tnm_backend');
    const cleanup = async (
      action: string,
      id: string | null = null,
      lease: string | null = null,
    ) =>
      (
        await db.query<{ data: any }>(
          'SELECT tnm_private.attendance_capture_cleanup($1,$2,$3) data',
          [action, id, lease],
        )
      ).rows[0].data;
    const claimed = await cleanup('claim');
    expect(claimed).toHaveLength(1);
    expect(await cleanup('claim')).toEqual([]);
    await denied(() => cleanup('complete', c.captureId, randomUUID()), 'AT004');
    await cleanup('failed', c.captureId, claimed[0].lease);
    expect(await cleanup('claim')).toEqual([]);
    await db.exec('RESET ROLE');
    await db.query(
      "UPDATE tnm_private.lesson_attendance_captures SET cleanup_after=clock_timestamp()-interval '1 minute' WHERE id=$1",
      [c.captureId],
    );
    await db.exec('SET LOCAL ROLE tnm_backend');
    const retry = await cleanup('claim');
    await cleanup('complete', c.captureId, retry[0].lease);
    expect(await cleanup('claim')).toEqual([]);
  });
});
