BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.lesson_absence_notices
  ADD COLUMN cancellation_requested boolean NOT NULL DEFAULT false;

CREATE INDEX lesson_absence_cancel_pending ON tnm_private.lesson_absence_notices (lesson_id)
  WHERE cancellation_requested AND withdrawn_at IS NULL;

ALTER TABLE public.lesson_cancellations
  ADD COLUMN absence_notice_id uuid REFERENCES tnm_private.lesson_absence_notices(id) ON DELETE RESTRICT;

CREATE TABLE tnm_private.timetable_versions (
  account_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  revision bigint NOT NULL CHECK (revision > 0)
);
ALTER TABLE tnm_private.timetable_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.timetable_versions FROM PUBLIC, anon, authenticated, tnm_backend;

CREATE FUNCTION tnm_private.advance_timetable_versions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.status = 'confirmed')
    OR (TG_OP = 'UPDATE' AND OLD.status = 'confirmed' AND NEW.status = 'cancelled') THEN
    INSERT INTO tnm_private.timetable_versions AS version(account_id, revision)
    SELECT account_id, 1 FROM (
      SELECT NEW.learner_id AS account_id
      UNION
      SELECT user_id FROM public.tutor_profiles WHERE id = NEW.tutor_id
    ) AS participants ORDER BY account_id
    ON CONFLICT (account_id) DO UPDATE SET revision = version.revision + 1;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.advance_timetable_versions() FROM PUBLIC, anon, authenticated, tnm_backend;
CREATE TRIGGER advance_confirmed_timetable_versions AFTER INSERT OR UPDATE OF status
  ON public.confirmed_schedule_slots FOR EACH ROW EXECUTE FUNCTION tnm_private.advance_timetable_versions();

create or replace function public.guard_confirmed_schedule_mutation_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Confirmed schedule rows are historical records and cannot be deleted';
  end if;

  if old.status = 'confirmed' then
    if new.request_id is distinct from old.request_id
       or new.tutor_id is distinct from old.tutor_id
       or new.learner_id is distinct from old.learner_id
       or new.source_type is distinct from old.source_type
       or new.source_tutor_availability_slot_id is distinct from old.source_tutor_availability_slot_id
       or new.source_class_post_schedule_slot_id is distinct from old.source_class_post_schedule_slot_id
       or new.source_request_schedule_slot_id is distinct from old.source_request_schedule_slot_id
       or new.starts_at is distinct from old.starts_at
       or new.ends_at is distinct from old.ends_at
       or new.session_minutes_snapshot is distinct from old.session_minutes_snapshot then
      raise exception 'Confirmed schedule identity/time is immutable; cancel and create a new schedule row for rescheduling';
    end if;

    if new.status not in ('confirmed', 'cancelled') then
      raise exception 'Invalid confirmed schedule status transition';
    end if;
    if new.status = 'cancelled' and old.status <> 'cancelled' then
      if nullif(btrim(new.cancellation_reason), '') is null or new.cancelled_at is null then
        raise exception 'Cancelling a confirmed schedule requires timestamp and reason';
      end if;
      if exists (
        select 1 from public.tutoring_requests tr
        where tr.id = new.request_id and tr.status = 'accepted'
      ) and not exists (
        select 1
        from public.lessons l
        join public.lesson_cancellations c on c.lesson_id = l.id
        where l.confirmed_schedule_slot_id = new.id
          and l.status = 'cancelled' and c.absence_notice_id is not null
      ) then
        raise exception 'An accepted request requires an authorized lesson cancellation';
      end if;
      if exists (
        select 1 from public.lessons l
        where l.confirmed_schedule_slot_id = new.id
          and l.status in ('scheduled','in_progress')
      ) then
        raise exception 'Active lesson must be cancelled/rescheduled before booking slot can be cancelled';
      end if;
    end if;
  elsif old.status = 'cancelled' and new is distinct from old then
    raise exception 'Cancelled confirmed schedule row is immutable';
  end if;

  return new;
end;
$$;

-- Called only after locking both participants, the request and the lesson in that order.
-- The cancellation records schedule state, not an adjudicated outcome or a Ledger posting.
CREATE FUNCTION tnm_private.cancel_lesson_from_absence(p_lesson uuid, p_now timestamptz)
RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  lesson public.lessons;
  origin tnm_private.lesson_absence_notices;
  cause text;
BEGIN
  SELECT * INTO lesson FROM public.lessons WHERE id = p_lesson;
  IF NOT FOUND OR lesson.status NOT IN ('scheduled','in_progress') THEN
    RETURN false;
  END IF;

  SELECT * INTO origin
  FROM tnm_private.lesson_absence_notices
  WHERE lesson_id = p_lesson AND cancellation_requested AND withdrawn_at IS NULL
    AND (NOT is_timely OR agreed IS TRUE OR p_now > lesson.starts_at - interval '24 hours')
  ORDER BY CASE WHEN NOT is_timely THEN 0 WHEN agreed IS TRUE THEN 1 ELSE 2 END, reported_at, id
  LIMIT 1;
  IF NOT FOUND THEN RETURN false; END IF;
  cause := CASE WHEN NOT origin.is_timely THEN 'absence_reported_late'
    WHEN origin.agreed IS TRUE AND origin.responded_at <= lesson.starts_at - interval '24 hours'
      THEN 'absence_agreed'
    ELSE 'absence_withdrawal_deadline' END;

  UPDATE public.lessons SET status = 'cancelled' WHERE id = p_lesson;
  INSERT INTO public.lesson_cancellations (
    lesson_id, cancelled_by_role, cancellation_code, cancelled_at, reason, absence_notice_id
  ) VALUES (p_lesson, 'system', 'system_cancelled', p_now, cause, origin.id);

  IF p_now < lesson.starts_at THEN
    UPDATE public.confirmed_schedule_slots SET status = 'cancelled', cancelled_at = p_now, cancellation_reason = cause
    WHERE id = lesson.confirmed_schedule_slot_id AND status = 'confirmed';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Confirmed lesson schedule changed' USING ERRCODE = 'DA008';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (NULL, 'lesson.absence_cancelled', 'lessons', p_lesson,
    jsonb_build_object('noticeId', origin.id, 'requestedByAccountId', origin.actor_account_id,
      'requestedByRole', origin.actor_role, 'reason', cause));
  RETURN true;
END $$;

CREATE FUNCTION tnm_private.expire_next_lesson_absence()
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  candidate record;
  request_status text;
  event_time timestamptz;
BEGIN
  -- Acquire the worker lock before selecting a lesson to serialize competing pollers.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('tnm.expire_next_lesson_absence', 0)) THEN RETURN false; END IF;
  event_time := clock_timestamp();
  SELECT l.id, l.request_id, l.learner_id, t.user_id AS tutor_user_id INTO candidate
  FROM public.lessons l JOIN public.tutor_profiles t ON t.id = l.tutor_id
  JOIN public.tutoring_requests r ON r.id = l.request_id
  WHERE l.status IN ('scheduled','in_progress') AND r.status = 'accepted'
    AND l.starts_at - interval '24 hours' < event_time
    AND EXISTS (SELECT 1 FROM tnm_private.lesson_absence_notices n
      WHERE n.lesson_id = l.id AND n.cancellation_requested AND n.withdrawn_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_no_show_decisions d WHERE d.lesson_id = l.id)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = l.id
      AND c.status IN ('completion_confirmed','resolved_release','resolved_refund'))
  ORDER BY l.starts_at, l.id
  LIMIT 1;
  IF NOT FOUND THEN RETURN false; END IF;

  PERFORM 1 FROM public.users WHERE id IN (candidate.learner_id, candidate.tutor_user_id) ORDER BY id FOR UPDATE;
  SELECT status INTO request_status FROM public.tutoring_requests WHERE id = candidate.request_id FOR UPDATE;
  IF request_status IS DISTINCT FROM 'accepted' THEN RETURN false; END IF;
  PERFORM 1 FROM public.lessons WHERE id = candidate.id AND request_id = candidate.request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.lesson_no_show_decisions d WHERE d.lesson_id = candidate.id)
    OR EXISTS (SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = candidate.id
      AND c.status IN ('completion_confirmed','resolved_release','resolved_refund'))
    THEN RETURN false;
  END IF;

  RETURN tnm_private.cancel_lesson_from_absence(candidate.id, clock_timestamp());
END $$;

REVOKE ALL ON FUNCTION tnm_private.cancel_lesson_from_absence(uuid, timestamptz) FROM PUBLIC, anon, authenticated, tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.expire_next_lesson_absence() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.expire_next_lesson_absence() TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.lesson_absence_notice_command(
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
  local_start timestamp;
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

    IF lesson.status = 'cancelled' AND (
      p_action <> 'respond' OR NOT EXISTS (
        SELECT 1 FROM public.lesson_cancellations c
        WHERE c.lesson_id = p_lesson AND c.absence_notice_id IS NOT NULL
      )
    ) THEN
      RAISE EXCEPTION 'Cancelled lesson does not accept this operation' USING ERRCODE = 'DA009';
    END IF;
    IF p_action = 'withdraw' AND NOT EXISTS (
      SELECT 1 FROM tnm_private.lesson_absence_notices n
      WHERE n.lesson_id = p_lesson AND n.cancellation_requested AND n.withdrawn_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Lesson is not pending cancellation' USING ERRCODE = 'DA010';
    END IF;
    IF p_action = 'report' AND event_time > lesson.ends_at THEN
      RAISE EXCEPTION 'Absence reporting ended; existing eligible appeal may receive evidence' USING ERRCODE = 'DA005';
    ELSIF p_action = 'respond' AND event_time > lesson.starts_at THEN
      RAISE EXCEPTION 'Absence response window ended' USING ERRCODE = 'DA006';
    ELSIF p_action = 'withdraw' AND event_time > lesson.starts_at - interval '24 hours' THEN
      RAISE EXCEPTION 'Absence withdrawal window ended' USING ERRCODE = 'DA007';
    END IF;
    IF (request.status <> 'accepted' AND request.accepted_at IS NULL)
      OR (p_action <> 'respond' AND request.status <> 'accepted')
      OR lesson.status NOT IN ('scheduled', 'in_progress', 'cancelled')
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
          is_timely, reason_code, note, evidence_refs, operation_id, cancellation_requested)
        VALUES (p_lesson, p_actor, actor_session.role, event_time, event_time <= lesson.starts_at - interval '24 hours',
          p_body->>'reasonCode', p_body->>'note', evidence_refs, operation_id, true)
        RETURNING * INTO notice;
      EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Absence notice already exists' USING ERRCODE = 'DA008'; END;
      counterpart := CASE WHEN actor_session.role = 'learner' THEN related.tutor_account_id ELSE related.learner_id END;
      local_start := lesson.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh';
      INSERT INTO public.notifications (recipient_id, type, title, body)
      VALUES (
        counterpart, 'lesson_absence_notice_reported',
        concat(CASE WHEN actor_session.role = 'tutor' THEN 'Gia sư' ELSE 'Người học' END,
          ' xin vắng buổi ',
          (ARRAY['Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy','Chủ Nhật'])[extract(isodow FROM local_start)::integer],
          ' ', to_char(local_start, 'DD/MM/YYYY')),
        'Mở thông báo báo vắng của buổi học để xem chi tiết và phản hồi.'
      );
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
      IF p_action = 'withdraw' AND NOT notice.cancellation_requested THEN
        RAISE EXCEPTION 'Absence notice did not place the lesson in pending cancellation' USING ERRCODE = 'DA010';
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
          'Bên còn lại đã thu hồi thông báo vắng mặt của một buổi học.');
      END IF;
    END IF;

    IF tnm_private.cancel_lesson_from_absence(p_lesson, event_time) THEN
      SELECT * INTO STRICT lesson FROM public.lessons WHERE id = p_lesson;
    END IF;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (p_actor, 'lesson.absence_notice.' || p_action, 'lesson_absence_notice', notice.id,
      jsonb_build_object('lessonId', p_lesson, 'actorRole', actor_session.role, 'operationId', operation_id, 'revision', notice.revision));
  END IF;

  SELECT jsonb_build_object(
    'lessonId', p_lesson, 'lessonStatus', lesson.status,
    'cancellationStatus', CASE
      WHEN lesson.status = 'cancelled' THEN 'cancelled'
      WHEN lesson.status IN ('scheduled', 'in_progress')
        AND coalesce(bool_or(n.cancellation_requested AND n.withdrawn_at IS NULL), false) THEN 'pending'
      ELSE 'none' END,
    'notices',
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


COMMIT;
