BEGIN;
SET LOCAL lock_timeout = '5s';

-- This marker records the first eligible closeout time; it never posts funds.
-- Historical requests are not backfilled or assumed to have complete evidence.
CREATE TABLE tnm_private.class_financial_closeouts (
  request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  closed_at timestamptz NOT NULL
);
ALTER TABLE tnm_private.class_financial_closeouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_financial_closeouts
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.guard_class_financial_closeout_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Class closeout markers are immutable' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER class_financial_closeout_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.class_financial_closeouts FOR EACH ROW
  EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

-- Private callback for a future reviewed worker. Use the same serialization as
-- appeal intake and funding. A false return means evidence is not yet complete;
-- a true return includes an already recorded immutable marker.
CREATE FUNCTION tnm_private.class_financial_closeout_try(p_request uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  r public.tutoring_requests;
  f tnm_private.request_tuition_reservations;
  observed_at timestamptz;
BEGIN
  IF p_request IS NULL THEN RETURN false; END IF;
  r := tnm_private.request_tuition_lock(p_request, false);
  IF EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts WHERE request_id = p_request) THEN
    RETURN true;
  END IF;
  SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id = p_request FOR UPDATE;
  IF NOT FOUND OR f.status <> 'bound' OR r.status <> 'accepted' OR f.session_count <= 0
    OR NOT coalesce(tnm_private.canonical_bound_funding_valid(p_request), false) THEN
    RETURN false;
  END IF;
  observed_at := clock_timestamp();
  IF NOT coalesce(tnm_private.class_material_obligations_ready(p_request, observed_at), false)
    OR (SELECT count(*) FROM public.lessons WHERE request_id = p_request) <> f.session_count
    OR (SELECT count(*) FROM tnm_private.request_tuition_allocations WHERE request_id = p_request) <> f.session_count
    -- The initial fact must exist before the appeal clock starts. Final appeal
    -- resolution is deliberately separate and must still gate posting.
    OR (SELECT count(*) FROM tnm_private.class_absence_liability_rows(p_request)) <> 2 * f.session_count
    OR EXISTS (
      SELECT 1 FROM public.lessons l
      WHERE l.request_id = p_request AND EXISTS (
        SELECT 1 FROM (VALUES ('learner'), ('tutor')) p(actor_role)
        WHERE (SELECT count(*) FROM tnm_private.class_absence_liability_rows(p_request) a
          WHERE a.lesson_id = l.id AND a.actor_role = p.actor_role
            AND ((a.state = 'clear' AND a.weight_half_units = 0)
              OR (a.state = 'verified' AND a.weight_half_units IN (1, 2)))) <> 1
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.lessons l
      LEFT JOIN tnm_private.request_tuition_allocations a ON a.lesson_id = l.id AND a.request_id = p_request
      WHERE l.request_id = p_request AND (
        a.lesson_id IS NULL OR a.amount_minor <> f.fee_per_session_minor
        OR (coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id), '') NOT IN ('completed', 'not_completed')
          AND NOT tnm_private.class_absence_cancelled_lesson(l.id)
          AND NOT tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id))
      )
    ) THEN
    RETURN false;
  END IF;
  INSERT INTO tnm_private.class_financial_closeouts(request_id, closed_at)
  VALUES (p_request, observed_at);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION tnm_private.guard_class_financial_closeout_immutable(),
  tnm_private.class_financial_closeout_try(uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
COMMIT;
