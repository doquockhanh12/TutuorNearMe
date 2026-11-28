BEGIN;
SET LOCAL lock_timeout = '5s';

-- Eligibility only. A legacy file row carries neither verified readiness nor a
-- FilePolicy check and must not be treated as ready solely because it has a key.
CREATE FUNCTION tnm_private.class_material_obligation_state(p_request uuid, p_as_of timestamptz)
RETURNS TABLE (lesson_id uuid, original_ordinal integer, main_deadline_at timestamptz,
  supplements_deadline_at timestamptz, obligation_state text)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH original_schedule AS (
    SELECT l.id, w.original_ordinal, l.starts_at, l.ends_at, l.status, l.tutor_id,
      lead(l.starts_at) OVER (ORDER BY w.original_ordinal) AS next_original_start
    FROM tnm_private.lesson_completion_windows w
    JOIN public.lessons l ON l.id = w.lesson_id AND l.request_id = w.request_id
    WHERE w.request_id = p_request
  )
  SELECT s.id, s.original_ordinal, s.starts_at, coalesce(s.next_original_start, s.ends_at + interval '24 hours'),
    CASE
      WHEN s.status = 'cancelled' AND EXISTS (
        SELECT 1 FROM public.lesson_cancellations c WHERE c.lesson_id = s.id
          AND c.absence_notice_id IS NOT NULL AND c.cancelled_at < s.starts_at
      ) THEN 'cancelled_before_teaching'
      WHEN p_as_of IS NULL OR p_as_of < coalesce(s.next_original_start, s.ends_at + interval '24 hours') THEN 'window_open'
      WHEN EXISTS (
        SELECT 1 FROM public.lesson_materials m
        JOIN public.tutor_profiles t ON t.id = s.tutor_id AND t.user_id = m.uploaded_by
        WHERE m.lesson_id = s.id
      ) THEN 'unverified_file_readiness'
      ELSE 'deadline_elapsed_without_record'
    END
  FROM original_schedule s
  ORDER BY s.original_ordinal;
$$;

-- All callers hold the existing request lock. A terminated contract needs the
-- contractual termination audit instead of the material deadlines below.
CREATE FUNCTION tnm_private.class_material_obligations_ready(p_request uuid, p_as_of timestamptz)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce((
    SELECT p_as_of IS NOT NULL AND reservation.session_count > 0
      AND count(o.lesson_id) = reservation.session_count
      AND min(o.original_ordinal) = 1 AND max(o.original_ordinal) = reservation.session_count
      AND bool_and(o.obligation_state IN ('cancelled_before_teaching', 'deadline_elapsed_without_record'))
    FROM tnm_private.request_tuition_reservations reservation
    CROSS JOIN LATERAL tnm_private.class_material_obligation_state(p_request, p_as_of) o
    WHERE reservation.request_id = p_request AND reservation.status = 'bound'
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_terminations k WHERE k.request_id = p_request AND k.effective_at IS NOT NULL)
    GROUP BY reservation.session_count
  ), false);
$$;

REVOKE ALL ON FUNCTION tnm_private.class_material_obligation_state(uuid,timestamptz),
  tnm_private.class_material_obligations_ready(uuid,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
