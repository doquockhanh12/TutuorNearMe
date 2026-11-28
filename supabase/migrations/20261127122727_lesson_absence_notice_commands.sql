BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.lesson_absence_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
  actor_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('learner', 'tutor')),
  reported_at timestamptz NOT NULL,
  is_timely boolean NOT NULL,
  reason_code text NOT NULL CHECK (reason_code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  note varchar(2000),
  evidence_refs uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(evidence_refs) <= 10 AND array_position(evidence_refs, NULL) IS NULL),
  operation_id uuid NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision BETWEEN 1 AND 3),
  responded_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  responded_at timestamptz,
  agreed boolean,
  withdrawn_at timestamptz,
  CHECK ((responded_by IS NULL) = (responded_at IS NULL) AND (responded_at IS NULL) = (agreed IS NULL)),
  CHECK (responded_by IS NULL OR (responded_by <> actor_account_id AND responded_at >= reported_at)),
  CHECK (withdrawn_at IS NULL OR withdrawn_at >= coalesce(responded_at, reported_at)),
  UNIQUE (actor_account_id, operation_id)
);
CREATE UNIQUE INDEX lesson_absence_one_active_per_role ON tnm_private.lesson_absence_notices (lesson_id, actor_role)
  WHERE withdrawn_at IS NULL;
CREATE INDEX lesson_absence_history ON tnm_private.lesson_absence_notices (lesson_id, reported_at, id);
ALTER TABLE tnm_private.lesson_absence_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.lesson_absence_notices FROM PUBLIC, anon, authenticated, tnm_backend;

CREATE FUNCTION tnm_private.lesson_absence_notice_command(
  p_actor uuid, p_lesson uuid, p_action text, p_session uuid, p_body jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  related record;
  actor_session record;
  lesson public.lessons;
  request public.tutoring_requests;
  notice tnm_private.lesson_absence_notices;
  quota tnm_private.absence_withdrawal_windows;
  notice_id uuid;
  operation_id uuid;
  expected_revision numeric;
  evidence_refs uuid[];
  event_time timestamptz;
  counterpart uuid;
  result jsonb;
BEGIN
  IF p_actor IS NULL OR p_session IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Absence notice access denied' USING ERRCODE = 'DA002';
  END IF;
  IF p_lesson IS NULL OR p_action IS NULL OR p_action NOT IN ('read', 'report', 'respond', 'withdraw')
    OR jsonb_typeof(p_body) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid absence notice input' USING ERRCODE = 'DA001';
  END IF;

  SELECT l.request_id, l.learner_id, l.tutor_id, t.user_id AS tutor_account_id INTO related
  FROM public.lessons l JOIN public.tutor_profiles t ON t.id = l.tutor_id WHERE l.id = p_lesson
    AND p_actor IN (l.learner_id, t.user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson or absence notice not found' USING ERRCODE = 'DA004'; END IF;

  IF p_action <> 'read' THEN
    PERFORM 1 FROM public.users WHERE id IN (related.learner_id, related.tutor_account_id) ORDER BY id FOR UPDATE;
  END IF;
  SELECT s.role, s.expires_at INTO actor_session FROM tnm_private.auth_v5_session_lookup(p_session) s
  WHERE s.account_id = p_actor AND ((s.role = 'learner' AND p_actor = related.learner_id)
    OR (s.role = 'tutor' AND p_actor = related.tutor_account_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Absence notice access denied' USING ERRCODE = 'DA002'; END IF;

  IF p_action = 'read' THEN
    IF p_body <> '{}'::jsonb THEN RAISE EXCEPTION 'Invalid absence notice input' USING ERRCODE = 'DA001'; END IF;
    SELECT * INTO STRICT lesson FROM public.lessons WHERE id = p_lesson;
  ELSE
    IF jsonb_typeof(p_body->'operationId') IS DISTINCT FROM 'string'
      OR p_body->>'operationId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN
      RAISE EXCEPTION 'Invalid absence notice operation' USING ERRCODE = 'DA001';
    END IF;
    operation_id := (p_body->>'operationId')::uuid;
    SELECT * INTO STRICT request FROM public.tutoring_requests WHERE id = related.request_id FOR UPDATE;
    SELECT * INTO STRICT lesson FROM public.lessons WHERE id = p_lesson FOR UPDATE;
    IF (lesson.request_id, lesson.learner_id, lesson.tutor_id) IS DISTINCT FROM
      (related.request_id, related.learner_id, related.tutor_id) THEN
      RAISE EXCEPTION 'Lesson or absence notice not found' USING ERRCODE = 'DA004';
    END IF;
    event_time := clock_timestamp();
    IF event_time >= actor_session.expires_at THEN
      RAISE EXCEPTION 'Absence notice access denied' USING ERRCODE = 'DA002';
    END IF;

    IF p_action = 'report' AND event_time > lesson.ends_at THEN
      RAISE EXCEPTION 'Absence reporting ended; existing eligible appeal may receive evidence' USING ERRCODE = 'DA005';
    ELSIF p_action = 'respond' AND event_time > lesson.starts_at THEN
      RAISE EXCEPTION 'Absence response window ended' USING ERRCODE = 'DA006';
    ELSIF p_action = 'withdraw' AND event_time > lesson.starts_at - interval '24 hours' THEN
      RAISE EXCEPTION 'Absence withdrawal window ended' USING ERRCODE = 'DA007';
    END IF;
    IF (request.status <> 'accepted' AND request.accepted_at IS NULL) OR lesson.status = 'completed'
      OR EXISTS (SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = p_lesson
        AND c.status IN ('completion_confirmed', 'resolved_release', 'resolved_refund'))
      OR EXISTS (SELECT 1 FROM tnm_private.lesson_no_show_decisions d WHERE d.lesson_id = p_lesson) THEN
      RAISE EXCEPTION 'Absence notice state changed' USING ERRCODE = 'DA008';
    END IF;

    IF p_action = 'report' THEN
      IF (p_body - ARRAY['operationId', 'reasonCode', 'note', 'evidenceRefs']) <> '{}'::jsonb
        OR jsonb_typeof(p_body->'reasonCode') IS DISTINCT FROM 'string' OR p_body->>'reasonCode' !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'
        OR (p_body ? 'note' AND (jsonb_typeof(p_body->'note') <> 'string' OR length(p_body->>'note') > 2000))
        OR (p_body ? 'evidenceRefs' AND jsonb_typeof(p_body->'evidenceRefs') <> 'array') THEN
        RAISE EXCEPTION 'Invalid absence report' USING ERRCODE = 'DA001';
      END IF;
      IF jsonb_array_length(coalesce(p_body->'evidenceRefs', '[]'::jsonb)) > 10 OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceRefs') AS item(value) WHERE value IS NULL
          OR value !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      ) THEN RAISE EXCEPTION 'Invalid absence evidence references' USING ERRCODE = 'DA001'; END IF;
      evidence_refs := ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceRefs') AS item(value));
      IF cardinality(evidence_refs) <> (SELECT count(DISTINCT item.id) FROM unnest(evidence_refs) AS item(id))
        OR cardinality(evidence_refs) <> (SELECT count(*) FROM tnm_private.lesson_evidence e
          WHERE e.id = ANY(evidence_refs) AND e.lesson_id = p_lesson AND e.owner_user_id = p_actor AND e.status = 'ready') THEN
        RAISE EXCEPTION 'Invalid absence evidence references' USING ERRCODE = 'DA001';
      END IF;

      BEGIN
        INSERT INTO tnm_private.lesson_absence_notices (lesson_id, actor_account_id, actor_role, reported_at,
          is_timely, reason_code, note, evidence_refs, operation_id)
        VALUES (p_lesson, p_actor, actor_session.role, event_time, event_time <= lesson.starts_at - interval '24 hours',
          p_body->>'reasonCode', p_body->>'note', evidence_refs, operation_id)
        RETURNING * INTO notice;
      EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Absence notice already exists' USING ERRCODE = 'DA008'; END;
    ELSE
      IF (p_body - CASE WHEN p_action = 'respond' THEN ARRAY['operationId','noticeId','expectedRevision','agreed']
        ELSE ARRAY['operationId','noticeId','expectedRevision'] END) <> '{}'::jsonb
        OR jsonb_typeof(p_body->'noticeId') IS DISTINCT FROM 'string'
        OR p_body->>'noticeId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
        OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
        OR p_body->>'expectedRevision' !~ '^[0-9]+$'
        OR (p_action = 'respond' AND jsonb_typeof(p_body->'agreed') IS DISTINCT FROM 'boolean') THEN
        RAISE EXCEPTION 'Invalid absence notice update' USING ERRCODE = 'DA001';
      END IF;
      notice_id := (p_body->>'noticeId')::uuid;
      expected_revision := (p_body->>'expectedRevision')::numeric;
      IF expected_revision < 1 THEN RAISE EXCEPTION 'Invalid absence notice revision' USING ERRCODE = 'DA001'; END IF;
      SELECT * INTO notice FROM tnm_private.lesson_absence_notices
      WHERE id = notice_id AND lesson_id = p_lesson FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Lesson or absence notice not found' USING ERRCODE = 'DA004'; END IF;
      IF (p_action = 'respond' AND notice.actor_account_id = p_actor)
        OR (p_action = 'withdraw' AND (notice.actor_account_id <> p_actor OR notice.actor_role <> actor_session.role)) THEN
        RAISE EXCEPTION 'Absence notice access denied' USING ERRCODE = 'DA002';
      END IF;
      IF notice.withdrawn_at IS NOT NULL OR notice.revision <> expected_revision
        OR (p_action = 'respond' AND notice.responded_at IS NOT NULL) THEN
        RAISE EXCEPTION 'Absence notice state changed' USING ERRCODE = 'DA008';
      END IF;

      IF p_action = 'respond' THEN
        UPDATE tnm_private.lesson_absence_notices SET responded_by = p_actor, responded_at = event_time,
          agreed = (p_body->>'agreed')::boolean, revision = revision + 1
        WHERE id = notice_id RETURNING * INTO notice;
      ELSE
        quota := tnm_private.count_absence_withdrawal(p_actor, actor_session.role, event_time);
        UPDATE tnm_private.lesson_absence_notices SET withdrawn_at = event_time, revision = revision + 1
        WHERE id = notice_id RETURNING * INTO notice;
        counterpart := CASE WHEN actor_session.role = 'learner' THEN related.tutor_account_id ELSE related.learner_id END;
        INSERT INTO public.notifications (recipient_id, type, title, body)
        VALUES (counterpart, 'lesson_absence_notice_withdrawn', 'Thông báo thu hồi báo vắng',
          'Bên còn lại đã thu hồi thông báo vắng mặt của một buổi học. Trạng thái lịch buổi học chưa thay đổi.');
      END IF;
    END IF;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (p_actor, 'lesson.absence_notice.' || p_action, 'lesson_absence_notice', notice.id,
      jsonb_build_object('lessonId', p_lesson, 'actorRole', actor_session.role, 'operationId', operation_id, 'revision', notice.revision));
  END IF;

  SELECT jsonb_build_object('lessonId', p_lesson, 'lessonStatus', lesson.status, 'notices',
    coalesce(jsonb_agg(jsonb_build_object(
      'noticeId', n.id, 'actorRole', n.actor_role, 'serverReportedAt', n.reported_at, 'isTimely', n.is_timely,
      'reasonCode', n.reason_code, 'note', n.note, 'evidenceRefs', n.evidence_refs, 'revision', n.revision,
      'status', CASE WHEN n.withdrawn_at IS NULL THEN 'reported' ELSE 'withdrawn' END,
      'response', CASE WHEN n.responded_at IS NOT NULL THEN jsonb_build_object('agreed', n.agreed, 'respondedAt', n.responded_at) END,
      'withdrawnAt', n.withdrawn_at
    ) ORDER BY n.reported_at, n.id), '[]'::jsonb)) INTO result
  FROM tnm_private.lesson_absence_notices n WHERE n.lesson_id = p_lesson;

  IF p_action = 'withdraw' THEN
    result := result || jsonb_build_object('withdrawal', jsonb_build_object('noticeId', notice.id,
      'restorationStatus', CASE WHEN lesson.status = 'cancelled' THEN 'not_restored' ELSE 'not_required' END,
      'scheduleRestored', false, 'quota', jsonb_build_object('windowOpenedAt', quota.opened_at, 'windowEndsAt', quota.ends_at,
        'timezone', quota.timezone, 'withdrawals', quota.withdrawals)));
  END IF;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION tnm_private.lesson_absence_notice_command(uuid, uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_absence_notice_command(uuid, uuid, text, uuid, jsonb) TO tnm_backend;

COMMIT;
