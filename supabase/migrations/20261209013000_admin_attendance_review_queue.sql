BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX lesson_attendance_pending_review_idx
  ON tnm_private.lesson_attendance_events (recorded_at DESC, id DESC)
  WHERE verification_result = 'review_required';

CREATE FUNCTION tnm_private.admin_attendance_review_queue(
  p_actor uuid, p_from timestamptz, p_to timestamptz, p_ascending boolean, p_limit integer, p_offset integer
) RETURNS TABLE (lesson_id uuid, event_id uuid, event_type text, recorded_at timestamptz, title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id', true), '')::uuid
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor AND u.role = 'admin' AND u.status = 'active') THEN
    RAISE EXCEPTION 'Active administrator required' USING ERRCODE = 'TF002';
  END IF;

  RETURN QUERY
  SELECT l.id, a.id, a.event_type, a.recorded_at,
    coalesce(nullif(l.learning_title_snapshot, ''), d.name, 'Buổi học')::text
  FROM tnm_private.lesson_attendance_events a
  JOIN public.lessons l ON l.id = a.lesson_id
  JOIN public.tutor_profiles t ON t.id = l.tutor_id
  LEFT JOIN public.disciplines d ON d.id = l.discipline_id
  WHERE a.verification_result = 'review_required'
    AND l.learner_id <> p_actor AND t.user_id <> p_actor
    AND (p_from IS NULL OR a.recorded_at >= p_from)
    AND (p_to IS NULL OR a.recorded_at <= p_to)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_attendance_decisions decision WHERE decision.event_id = a.id)
  ORDER BY CASE WHEN p_ascending THEN a.recorded_at END ASC,
    CASE WHEN p_ascending THEN a.id END ASC,
    CASE WHEN NOT p_ascending THEN a.recorded_at END DESC,
    CASE WHEN NOT p_ascending THEN a.id END DESC
  LIMIT least(greatest(p_limit, 1), 51) OFFSET least(greatest(p_offset, 0), 499950);
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.admin_attendance_review_queue(uuid,timestamptz,timestamptz,boolean,integer,integer)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.admin_attendance_review_queue(uuid,timestamptz,timestamptz,boolean,integer,integer)
  TO tnm_backend;

COMMIT;
