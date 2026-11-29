BEGIN;
SET LOCAL lock_timeout = '5s';

-- A migration operator may reconcile one old booking from its original bound
-- schedule. Outcome writes remain the responsibility of the normal workflow.
CREATE FUNCTION tnm_private.seed_legacy_class_completion_windows(p_request uuid)
RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  request public.tutoring_requests;
  funding tnm_private.request_tuition_reservations;
  prior_windows integer;
  inserted integer;
BEGIN
  request := tnm_private.request_tuition_lock(p_request, false);
  SELECT * INTO funding FROM tnm_private.request_tuition_reservations f
    WHERE f.request_id = p_request FOR UPDATE;
  IF NOT FOUND OR request.status IS DISTINCT FROM 'accepted' OR request.accepted_at IS NULL
    OR funding.status IS DISTINCT FROM 'bound' OR funding.bound_at IS NULL OR funding.session_count < 1
    OR funding.learner_id IS DISTINCT FROM request.learner_id
    OR NOT EXISTS (SELECT 1 FROM public.tutor_profiles t WHERE t.id = request.tutor_id AND t.user_id = funding.tutor_user_id)
    OR funding.slots_snapshot IS DISTINCT FROM tnm_private.request_tuition_slots(p_request)
    OR funding.session_count <> (SELECT count(*) FROM public.request_schedule_slots s WHERE s.request_id = p_request)
    OR funding.session_count <> (SELECT count(*) FROM public.confirmed_schedule_slots s WHERE s.request_id = p_request) THEN
    RAISE EXCEPTION 'Legacy completion schedule has no matching bound snapshot' USING ERRCODE = 'TF004';
  END IF;
  PERFORM 1 FROM public.lessons l WHERE l.request_id = p_request ORDER BY l.id FOR UPDATE;

  SELECT count(*) INTO prior_windows FROM tnm_private.lesson_completion_windows w
    WHERE w.request_id = p_request;
  IF prior_windows = funding.session_count THEN RETURN 0; END IF;
  IF prior_windows <> 0
    OR funding.session_count <> (SELECT count(*) FROM public.lessons l WHERE l.request_id = p_request)
    OR funding.session_count <> (SELECT count(DISTINCT l.request_schedule_slot_id) FROM public.lessons l WHERE l.request_id = p_request)
    OR funding.session_count <> (SELECT count(DISTINCT l.confirmed_schedule_slot_id) FROM public.lessons l WHERE l.request_id = p_request)
    OR EXISTS (
      SELECT 1 FROM public.lessons l
      LEFT JOIN public.request_schedule_slots s ON s.id = l.request_schedule_slot_id
      LEFT JOIN public.confirmed_schedule_slots c ON c.id = l.confirmed_schedule_slot_id
      WHERE l.request_id = p_request AND (
        l.status NOT IN ('scheduled', 'in_progress', 'completed') OR l.starts_at >= l.ends_at
        OR (l.learner_id, l.tutor_id) IS DISTINCT FROM (request.learner_id, request.tutor_id)
        OR s.status IS NULL OR s.status NOT IN ('proposed', 'confirmed')
        OR (s.request_id, s.starts_at, s.ends_at) IS DISTINCT FROM (p_request, l.starts_at, l.ends_at)
        OR (c.request_id, c.source_request_schedule_slot_id, c.source_type, c.learner_id, c.tutor_id,
            c.starts_at, c.ends_at, c.status) IS DISTINCT FROM
           (p_request, s.id, request.source_type, l.learner_id, l.tutor_id, l.starts_at, l.ends_at, 'confirmed')
        OR EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id = l.id)
      )
    ) OR EXISTS (
      SELECT 1 FROM (
        SELECT l.starts_at, lag(l.ends_at) OVER (ORDER BY l.starts_at, l.id) AS previous_end
        FROM public.lessons l WHERE l.request_id = p_request
      ) boundaries WHERE starts_at < previous_end
    ) THEN
    RAISE EXCEPTION 'Legacy completion schedule is incomplete or changed' USING ERRCODE = 'TF004';
  END IF;

  -- Same original contiguous groups and original successor deadline as BIND.
  WITH original AS (
    SELECT l.id, l.starts_at, l.ends_at, row_number() OVER ordered AS ordinal,
      lag(l.ends_at) OVER ordered AS previous_end,
      lead(l.id) OVER ordered AS next_id, lead(l.starts_at) OVER ordered AS next_start
    FROM public.lessons l WHERE l.request_id = p_request
    WINDOW ordered AS (ORDER BY l.starts_at, l.id)
  ), runs AS (
    SELECT *, sum(CASE WHEN starts_at = previous_end THEN 0 ELSE 1 END) OVER (ORDER BY ordinal) AS run
    FROM original
  ), boundaries AS (
    SELECT *, array_agg(id) OVER whole_run AS members,
      last_value(ends_at) OVER whole_run AS group_end,
      last_value(next_id) OVER whole_run AS next_group_id,
      last_value(next_start) OVER whole_run AS next_group_start
    FROM runs WINDOW whole_run AS (PARTITION BY run ORDER BY ordinal ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
  )
  INSERT INTO tnm_private.lesson_completion_windows
    (lesson_id, request_id, original_ordinal, group_lesson_ids, opens_at, deadline_at, next_lesson_id)
  SELECT id, p_request, ordinal::integer, members, group_end,
    coalesce(next_group_start, group_end + interval '12 hours'), next_group_id
  FROM boundaries;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted <> funding.session_count THEN
    RAISE EXCEPTION 'Legacy completion window count changed' USING ERRCODE = 'TF004';
  END IF;
  INSERT INTO public.audit_logs(action, entity_type, entity_id, metadata)
  VALUES ('class.teaching.legacy_windows_seeded', 'tutoring_requests', p_request,
    jsonb_build_object('windows', inserted, 'source', 'bound_confirmed_schedule'));
  RETURN inserted;
END $$;

REVOKE ALL ON FUNCTION tnm_private.seed_legacy_class_completion_windows(uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
