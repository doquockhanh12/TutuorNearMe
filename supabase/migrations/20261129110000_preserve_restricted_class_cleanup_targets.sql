BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.restricted_class_cleanup_targets (
  kind integer NOT NULL CHECK (kind IN (0, 1)),
  relationship_id uuid NOT NULL,
  restriction_id uuid NOT NULL REFERENCES public.account_restrictions(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (kind, relationship_id)
);
ALTER TABLE tnm_private.restricted_class_cleanup_targets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.restricted_class_cleanup_targets
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

-- The account restriction writer already locks this same user. Admission locks
-- the participants too, so the snapshot cannot straddle a valid BIND.
CREATE FUNCTION tnm_private.record_restricted_class_cleanup_targets(p_restriction uuid, p_account uuid)
RETURNS void LANGUAGE sql SET search_path = pg_catalog AS $$
  INSERT INTO tnm_private.restricted_class_cleanup_targets(kind, relationship_id, restriction_id, account_id)
  SELECT 0, r.id, p_restriction, p_account
  FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id = r.tutor_id
  WHERE r.status = 'pending' AND p_account IN (r.learner_id, t.user_id)
  UNION ALL
  SELECT 1, a.id, p_restriction, p_account
  FROM public.class_applications a
  JOIN public.class_posts p ON p.id = a.class_post_id
  JOIN public.tutor_profiles t ON t.id = a.tutor_id
  WHERE a.status IN ('submitted','selected') AND (a.status <> 'selected' OR p.status <> 'matched')
    AND p_account IN (p.learner_id, t.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.class_application_id = a.id)
  ORDER BY 1, 2
  ON CONFLICT (kind, relationship_id) DO NOTHING
$$;

CREATE FUNCTION tnm_private.record_cleanup_on_class_restriction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE stamp timestamptz := clock_timestamp();
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.restriction_type IN ('cannot_accept_classes','full_suspension','appeal_only')
    AND OLD.lifted_at IS NULL AND OLD.starts_at <= stamp AND (OLD.ends_at IS NULL OR OLD.ends_at > stamp) THEN
    PERFORM tnm_private.record_restricted_class_cleanup_targets(OLD.id, OLD.user_id);
  END IF;
  IF NEW.restriction_type IN ('cannot_accept_classes','full_suspension','appeal_only')
    AND NEW.lifted_at IS NULL AND NEW.starts_at <= stamp AND (NEW.ends_at IS NULL OR NEW.ends_at > stamp) THEN
    PERFORM tnm_private.record_restricted_class_cleanup_targets(NEW.id, NEW.user_id);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER record_class_restriction_cleanup
AFTER INSERT OR UPDATE OF user_id, restriction_type, starts_at, ends_at, lifted_at
ON public.account_restrictions FOR EACH ROW
EXECUTE FUNCTION tnm_private.record_cleanup_on_class_restriction();

CREATE FUNCTION tnm_private.restricted_class_target_pending(p_kind integer, p_relationship uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM tnm_private.restricted_class_cleanup_targets
    WHERE kind = p_kind AND relationship_id = p_relationship)
$$;

-- A restored account can open a new relationship. These gates bind the
-- pre-existing cancellation decision to the exact pending relationship only.
CREATE FUNCTION tnm_private.guard_restricted_class_cleanup_target() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME IN ('direct_request_consents','request_tuition_reservations','confirmed_schedule_slots') THEN
    IF tnm_private.restricted_class_target_pending(0, NEW.request_id) THEN
      RAISE EXCEPTION 'The pending class relationship is being cancelled' USING ERRCODE = 'TF004';
    END IF;
  ELSIF TG_TABLE_NAME = 'tutoring_requests' THEN
    IF tnm_private.restricted_class_target_pending(0, NEW.id) THEN
      RAISE EXCEPTION 'The pending class relationship is being cancelled' USING ERRCODE = 'TF004';
    END IF;
  ELSIF tnm_private.restricted_class_target_pending(1, NEW.id) THEN
    RAISE EXCEPTION 'The pending class application is being cancelled' USING ERRCODE = 'TF004';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER guard_cleanup_linked_selection BEFORE UPDATE OF status ON public.class_applications
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'selected')
  EXECUTE FUNCTION tnm_private.guard_restricted_class_cleanup_target();
CREATE TRIGGER guard_cleanup_direct_consent BEFORE INSERT ON tnm_private.direct_request_consents
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_restricted_class_cleanup_target();
CREATE TRIGGER guard_cleanup_new_funding BEFORE INSERT ON tnm_private.request_tuition_reservations
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_restricted_class_cleanup_target();
CREATE TRIGGER guard_cleanup_new_booking BEFORE INSERT ON public.confirmed_schedule_slots
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_restricted_class_cleanup_target();
CREATE TRIGGER guard_cleanup_class_acceptance BEFORE UPDATE OF status ON public.tutoring_requests
  FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status = 'accepted')
  EXECUTE FUNCTION tnm_private.guard_restricted_class_cleanup_target();

DO $migration$
DECLARE
  definition text;
  marker text;
BEGIN
  definition := replace(pg_get_functiondef(
    'tnm_private.close_next_restricted_class_relationship(integer,uuid)'::regprocedure), E'\r\n', E'\n');
  marker := 'AND EXISTS (SELECT 1 FROM restricted ar WHERE ar.user_id IN (r.learner_id,t.user_id))';
  IF length(definition)-length(replace(definition,marker,'')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected pending request cleanup selection'; END IF;
  definition := replace(definition, marker, $src$AND (
        tnm_private.restricted_class_target_pending(0, r.id)
        OR EXISTS (SELECT 1 FROM restricted ar WHERE ar.user_id IN (r.learner_id,t.user_id)))$src$);

  marker := 'AND EXISTS (SELECT 1 FROM restricted ar WHERE ar.user_id IN (c.learner_id,t.user_id))';
  IF length(definition)-length(replace(definition,marker,'')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected pending application cleanup selection'; END IF;
  definition := replace(definition, marker, $src$AND (
        tnm_private.restricted_class_target_pending(1, a.id)
        OR EXISTS (SELECT 1 FROM restricted ar WHERE ar.user_id IN (c.learner_id,t.user_id)))$src$);

  marker := 'IF NOT (tnm_private.class_restriction_active(target.learner_id,false)';
  IF length(definition)-length(replace(definition,marker,'')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected cleanup authorization recheck'; END IF;
  definition := replace(definition, marker, $src$IF NOT (
         tnm_private.restricted_class_target_pending(target.work_kind, target.id)
      OR tnm_private.class_restriction_active(target.learner_id,false)$src$);
  EXECUTE definition;

  definition := replace(pg_get_functiondef(
    'tnm_private.scheduling_batch_snapshot_v4(uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  definition := replace(definition,
    'tnm_private.class_restriction_active((r.data->>''learner_id'')::uuid, false)',
    'tnm_private.class_restriction_active((r.data->>''learner_id'')::uuid,false)');
  marker := 'AND NOT tnm_private.class_restriction_active((r.data->>''learner_id'')::uuid,false)';
  IF length(definition)-length(replace(definition,marker,'')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected scheduling admission snapshot'; END IF;
  definition := replace(definition, marker, marker || $src$
        AND NOT tnm_private.restricted_class_target_pending(0, (r.data->>'id')::uuid)$src$);
  EXECUTE definition;
END $migration$;

REVOKE ALL ON FUNCTION tnm_private.record_restricted_class_cleanup_targets(uuid,uuid),
  tnm_private.record_cleanup_on_class_restriction(), tnm_private.restricted_class_target_pending(integer,uuid),
  tnm_private.guard_restricted_class_cleanup_target()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

-- Preserve work that was already required for currently effective decisions at
-- cutover, without replaying expired decisions against today's pending rows.
DO $backfill$
DECLARE decision record;
BEGIN
  FOR decision IN
    SELECT id, user_id FROM public.account_restrictions
    WHERE restriction_type IN ('cannot_accept_classes','full_suspension','appeal_only')
      AND lifted_at IS NULL AND starts_at <= statement_timestamp()
      AND (ends_at IS NULL OR ends_at > statement_timestamp())
    ORDER BY user_id,id
  LOOP
    PERFORM 1 FROM public.users WHERE id = decision.user_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.account_restrictions a WHERE a.id = decision.id AND a.user_id = decision.user_id
      AND a.restriction_type IN ('cannot_accept_classes','full_suspension','appeal_only') AND a.lifted_at IS NULL
      AND a.starts_at <= clock_timestamp() AND (a.ends_at IS NULL OR a.ends_at > clock_timestamp())) THEN
      PERFORM tnm_private.record_restricted_class_cleanup_targets(decision.id, decision.user_id);
    END IF;
  END LOOP;
END $backfill$;

COMMIT;
