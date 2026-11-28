BEGIN;
SET LOCAL lock_timeout = '5s';

-- One request per transaction. The candidate filter avoids repeatedly selecting
-- unresolved classes ahead of ready classes; the callback rechecks every fact
-- after taking the same participant/request lock as appeal and financial writes.
-- The backend can run only this bounded producer; it cannot invoke the writer.
CREATE FUNCTION tnm_private.finalize_due_class_closeout_marker()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE candidate uuid; observed_at timestamptz := clock_timestamp();
BEGIN
  SELECT r.id INTO candidate
  FROM public.tutoring_requests r
  JOIN tnm_private.request_tuition_reservations f ON f.request_id = r.id
  WHERE r.status = 'accepted' AND f.status = 'bound' AND f.session_count > 0
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c WHERE c.request_id = r.id)
    AND coalesce(tnm_private.canonical_bound_funding_valid(r.id), false)
    AND coalesce(tnm_private.class_material_obligations_ready(r.id, observed_at), false)
    AND (SELECT count(*) FROM public.lessons l WHERE l.request_id = r.id) = f.session_count
    AND (SELECT count(*) FROM tnm_private.request_tuition_allocations a WHERE a.request_id = r.id) = f.session_count
    AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(r.id)) = 2 * f.session_count
    AND NOT EXISTS (
      SELECT 1 FROM public.lessons l CROSS JOIN (VALUES ('learner'), ('tutor')) p(actor_role)
      WHERE l.request_id = r.id AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(r.id) a
        WHERE a.lesson_id = l.id AND a.actor_role = p.actor_role
          AND ((a.state = 'clear' AND a.weight_half_units = 0)
            OR (a.state = 'verified' AND a.weight_half_units IN (1, 2)))) <> 1
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.lessons l
      LEFT JOIN tnm_private.request_tuition_allocations a ON a.lesson_id = l.id AND a.request_id = r.id
      WHERE l.request_id = r.id AND (a.lesson_id IS NULL OR a.amount_minor <> f.fee_per_session_minor
        OR (coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id), '') NOT IN ('completed', 'not_completed')
          AND NOT tnm_private.class_absence_cancelled_lesson(l.id)
          AND NOT tnm_private.class_agreed_termination_cancelled_lesson(r.id,l.id)))
    )
  ORDER BY r.id LIMIT 1;
  IF candidate IS NULL THEN RETURN 0; END IF;
  IF tnm_private.class_financial_closeout_try(candidate) THEN RETURN 1; END IF;
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION tnm_private.finalize_due_class_closeout_marker()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.finalize_due_class_closeout_marker() TO tnm_backend;
COMMIT;
