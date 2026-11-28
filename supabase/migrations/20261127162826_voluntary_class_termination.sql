BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.class_terminations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  requested_role text NOT NULL CHECK (requested_role IN ('learner', 'tutor')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
  requested_at timestamptz NOT NULL,
  response_deadline timestamptz NOT NULL,
  voluntary_cutoff timestamptz NOT NULL,
  responded_at timestamptz,
  agreed boolean,
  effective_at timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision BETWEEN 1 AND 3),
  CHECK ((responded_at IS NULL) = (agreed IS NULL)),
  CHECK (response_deadline = least(requested_at + interval '24 hours', voluntary_cutoff)),
  CHECK (effective_at IS NULL OR effective_at < voluntary_cutoff)
);
ALTER TABLE tnm_private.class_terminations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_terminations FROM PUBLIC, anon, authenticated, tnm_backend;
ALTER TABLE public.lesson_cancellations ADD COLUMN class_termination_id uuid
  REFERENCES tnm_private.class_terminations(id) ON DELETE RESTRICT;
ALTER TABLE public.lesson_cancellations ADD CONSTRAINT lesson_cancellation_single_origin
  CHECK (num_nonnulls(absence_notice_id, class_termination_id) <= 1);

-- Reuse the confirmed-slot guard and require a precise cancellation origin when the request
-- remains accepted, preserving its funded history and stable lesson ordinals.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.guard_confirmed_schedule_mutation_v3()'::regprocedure);
  original constant text := $src$          and l.status = 'cancelled' and c.absence_notice_id is not null$src$;
BEGIN
  IF length(definition) - length(replace(definition, original, '')) <> length(original) THEN
    RAISE EXCEPTION 'Unexpected confirmed schedule cancellation guard definition';
  END IF;
  EXECUTE replace(definition, original, $src$          and l.status = 'cancelled' and (
            c.absence_notice_id is not null or exists (
              select 1 from tnm_private.class_terminations k where k.id = c.class_termination_id
                and k.request_id = new.request_id and k.effective_at = new.cancelled_at
            )
          )$src$);
END $migration$;

CREATE FUNCTION tnm_private.class_termination_command(
  p_actor uuid, p_request uuid, p_session uuid, p_action text, p_body jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  link record;
  session_role record;
  termination tnm_private.class_terminations;
  lesson record;
  server_now timestamptz;
  cutoff timestamptz;
  request_status text;
  activate boolean := false;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Class termination access denied' USING ERRCODE = 'CT002';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('read', 'request', 'respond', 'confirm')
    OR jsonb_typeof(p_body) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid class termination action' USING ERRCODE = 'CT001';
  END IF;
  SELECT r.learner_id, t.user_id AS tutor_account_id INTO link FROM public.tutoring_requests r
  JOIN public.tutor_profiles t ON t.id = r.tutor_id WHERE r.id = p_request AND p_actor IN (r.learner_id, t.user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Class not found' USING ERRCODE = 'CT004'; END IF;

  IF p_action <> 'read' THEN
    PERFORM 1 FROM public.users WHERE id IN (link.learner_id, link.tutor_account_id) ORDER BY id FOR UPDATE;
    SELECT r.status INTO request_status FROM public.tutoring_requests r WHERE r.id = p_request FOR UPDATE;
  ELSE
    SELECT r.status INTO request_status FROM public.tutoring_requests r WHERE r.id = p_request;
  END IF;
  server_now := clock_timestamp();
  SELECT s.role INTO session_role FROM tnm_private.auth_v5_session_lookup(p_session) s
  WHERE s.account_id = p_actor AND s.expires_at > server_now
    AND (s.role = 'learner' AND p_actor = link.learner_id OR s.role = 'tutor' AND p_actor = link.tutor_account_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Class termination access denied' USING ERRCODE = 'CT002'; END IF;
  IF request_status IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Class not found' USING ERRCODE = 'CT004'; END IF;
  SELECT l.starts_at INTO cutoff FROM public.lessons l WHERE l.request_id = p_request ORDER BY l.starts_at DESC, l.id LIMIT 1;
  SELECT k.* INTO termination FROM tnm_private.class_terminations k WHERE k.request_id = p_request;
  IF p_action <> 'read' THEN
    IF termination.effective_at IS NOT NULL OR cutoff IS NULL OR server_now >= cutoff
      OR NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id = p_request AND l.status IN ('scheduled','in_progress')
        AND l.starts_at > server_now) THEN
      RAISE EXCEPTION 'Class termination is closed' USING ERRCODE = 'CT006';
    END IF;

    IF p_action = 'request' THEN
      IF termination.id IS NOT NULL THEN RAISE EXCEPTION 'Termination already pending' USING ERRCODE = 'CT008'; END IF;
      IF (p_body - 'reason') <> '{}'::jsonb OR jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string'
        OR length(btrim(p_body->>'reason')) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'Invalid class termination request' USING ERRCODE = 'CT001';
      END IF;
      INSERT INTO tnm_private.class_terminations (
        request_id, requested_by, requested_role, reason, requested_at, response_deadline, voluntary_cutoff
      ) VALUES (p_request, p_actor, session_role.role, btrim(p_body->>'reason'), server_now,
        least(server_now + interval '24 hours', cutoff), cutoff)
      RETURNING * INTO termination;
    ELSE
      IF termination.id IS NULL THEN RAISE EXCEPTION 'Termination not found' USING ERRCODE = 'CT004'; END IF;
      IF jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
        OR p_body->>'expectedRevision' !~ '^[1-3]$' THEN
        RAISE EXCEPTION 'Invalid termination revision' USING ERRCODE = 'CT001';
      END IF;
      IF (p_body->>'expectedRevision')::integer <> termination.revision THEN
        RAISE EXCEPTION 'Termination changed' USING ERRCODE = 'CT008';
      END IF;
      IF p_action = 'respond' THEN
        IF (p_body - ARRAY['expectedRevision','agreed']) <> '{}'::jsonb
          OR jsonb_typeof(p_body->'agreed') IS DISTINCT FROM 'boolean' THEN
          RAISE EXCEPTION 'Invalid termination response' USING ERRCODE = 'CT001';
        END IF;
        IF p_actor = termination.requested_by THEN
          RAISE EXCEPTION 'Counterpart response required' USING ERRCODE = 'CT002';
        END IF;
        IF termination.responded_at IS NOT NULL OR server_now > termination.response_deadline THEN
          RAISE EXCEPTION 'Response window is closed' USING ERRCODE = 'CT006';
        END IF;
        activate := (p_body->>'agreed')::boolean;
        UPDATE tnm_private.class_terminations SET responded_at = server_now, agreed = activate, revision = revision + 1
        WHERE id = termination.id RETURNING * INTO termination;
      ELSE
        IF (p_body - 'expectedRevision') <> '{}'::jsonb THEN
          RAISE EXCEPTION 'Invalid termination confirmation' USING ERRCODE = 'CT001';
        END IF;
        IF p_actor <> termination.requested_by THEN
          RAISE EXCEPTION 'Requester confirmation required' USING ERRCODE = 'CT002';
        END IF;
        IF termination.agreed IS DISTINCT FROM false AND server_now <= termination.response_deadline THEN
          RAISE EXCEPTION 'Response window is still open' USING ERRCODE = 'CT008';
        END IF;
        activate := true;
      END IF;
    END IF;

    IF activate THEN
      -- Recheck the clock after entering the authorized transition.
      server_now := clock_timestamp();
      IF server_now >= cutoff THEN RAISE EXCEPTION 'Class termination is closed' USING ERRCODE = 'CT006'; END IF;
      UPDATE tnm_private.class_terminations SET effective_at = server_now,
        revision = revision + CASE WHEN p_action = 'confirm' THEN 1 ELSE 0 END
      WHERE id = termination.id RETURNING * INTO termination;

      FOR lesson IN SELECT l.id, l.confirmed_schedule_slot_id FROM public.lessons l
        WHERE l.request_id = p_request AND l.starts_at > server_now AND l.status = 'scheduled'
        ORDER BY l.starts_at, l.id FOR UPDATE OF l
      LOOP
        UPDATE public.lessons SET status = 'cancelled' WHERE id = lesson.id;
        INSERT INTO public.lesson_cancellations (
          lesson_id, cancelled_by_role, cancellation_code, cancelled_at, reason, class_termination_id
        ) VALUES (lesson.id, 'system', 'system_cancelled', server_now, 'class_terminated', termination.id);
        UPDATE public.confirmed_schedule_slots SET status = 'cancelled', cancelled_at = server_now, cancellation_reason = 'class_terminated'
        WHERE id = lesson.confirmed_schedule_slot_id AND status = 'confirmed';
        IF NOT FOUND THEN RAISE EXCEPTION 'Confirmed lesson schedule changed' USING ERRCODE = 'CT008'; END IF;
      END LOOP;
    END IF;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (p_actor, 'class.termination.' || p_action, 'tutoring_requests', p_request,
      jsonb_build_object('terminationId', termination.id, 'effectiveAt', termination.effective_at));
    INSERT INTO public.notifications(recipient_id,type,title,body)
    VALUES (CASE WHEN p_actor=link.learner_id THEN link.tutor_account_id ELSE link.learner_id END,
      'class_termination_updated', 'Thông báo về việc chấm dứt lớp', 'Mở lớp để xem trạng thái yêu cầu chấm dứt.');
  END IF;

  IF termination.id IS NULL THEN RETURN jsonb_build_object('requestId', p_request, 'termination', NULL); END IF;
  RETURN jsonb_build_object('requestId', p_request, 'termination', jsonb_build_object(
    'id', termination.id, 'requestedRole', termination.requested_role, 'reason', termination.reason,
    'requestedAt', termination.requested_at, 'responseDeadlineAt', termination.response_deadline,
    'voluntaryCutoffAt', termination.voluntary_cutoff, 'respondedAt', termination.responded_at,
    'agreed', termination.agreed, 'terminationEffectiveAt', termination.effective_at, 'revision', termination.revision,
    'status', CASE WHEN termination.effective_at IS NOT NULL THEN 'effective'
      WHEN server_now >= termination.voluntary_cutoff THEN 'expired'
      WHEN termination.agreed IS FALSE OR server_now > termination.response_deadline THEN 'awaiting_confirmation'
      ELSE 'awaiting_response' END
  ));
END $$;
REVOKE ALL ON FUNCTION tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb) TO tnm_backend;

COMMIT;
