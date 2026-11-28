BEGIN;
SET LOCAL lock_timeout = '5s';

-- Prospective only: no accepted or pending historical request is backfilled from
-- today's configuration. Missing snapshots remain unavailable for settlement.
CREATE TABLE tnm_private.class_fee_snapshots (
  request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  platform_fee_bps integer NOT NULL CHECK (platform_fee_bps BETWEEN 0 AND 10000),
  source text NOT NULL CHECK (source IN ('direct_consent', 'class_application', 'chat_offer_acceptance')),
  source_id uuid NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.class_fee_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_fee_snapshots FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.current_platform_fee_bps_locked()
RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  setting jsonb;
  fee numeric;
BEGIN
  SELECT value INTO setting FROM public.platform_settings WHERE key='platform_fee_bps' FOR SHARE;
  IF NOT FOUND OR jsonb_typeof(setting) IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Platform fee configuration unavailable' USING ERRCODE='TF006';
  END IF;
  fee := (setting #>> '{}')::numeric;
  IF fee <> trunc(fee) OR fee < 0 OR fee > 10000 THEN
    RAISE EXCEPTION 'Platform fee configuration unavailable' USING ERRCODE='TF006';
  END IF;
  RETURN fee::integer;
END $$;

-- Direct consent is the first point when both sides have accepted the terms.
CREATE FUNCTION tnm_private.capture_direct_class_fee_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
    WHERE r.id=NEW.request_id AND r.source_type='direct' AND r.status='pending' AND t.user_id=NEW.tutor_user_id
  ) THEN RAISE EXCEPTION 'Direct consent request is unavailable' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.class_fee_snapshots(request_id,platform_fee_bps,source,source_id)
  VALUES(NEW.request_id,tnm_private.current_platform_fee_bps_locked(),'direct_consent',NEW.request_id);
  RETURN NEW;
END $$;
CREATE TRIGGER direct_consent_fee_snapshot AFTER INSERT ON tnm_private.direct_request_consents
FOR EACH ROW EXECUTE FUNCTION tnm_private.capture_direct_class_fee_snapshot();

-- Request creation and funding are one transaction for the two accepted offer
-- paths. Applications already carry the Tutor-accepted immutable fee snapshot.
CREATE FUNCTION tnm_private.capture_selected_class_fee_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE fee integer;
BEGIN
  IF NEW.source_type='direct' THEN RETURN NEW; END IF;
  IF NEW.status<>'pending' THEN RAISE EXCEPTION 'New commercial request must be pending' USING ERRCODE='TF004'; END IF;
  IF NEW.source_type='class_application' THEN
    SELECT a.platform_fee_bps_snapshot INTO fee FROM public.class_applications a
    WHERE a.id=NEW.class_application_id AND a.tutor_id=NEW.tutor_id AND a.class_post_id=NEW.class_post_id
      AND a.status='selected';
    IF NOT FOUND OR fee IS NULL OR fee NOT BETWEEN 0 AND 10000 THEN
      RAISE EXCEPTION 'Application fee snapshot unavailable' USING ERRCODE='TF006';
    END IF;
    INSERT INTO tnm_private.class_fee_snapshots(request_id,platform_fee_bps,source,source_id)
    VALUES(NEW.id,fee,'class_application',NEW.class_application_id);
  ELSIF NEW.source_type='chat_offer' THEN
    IF NOT EXISTS (SELECT 1 FROM public.commercial_offers o JOIN public.tutor_profiles t ON t.id=NEW.tutor_id
      WHERE o.id=NEW.commercial_offer_id AND o.status='accepted' AND o.learner_user_id=NEW.learner_id AND o.tutor_user_id=t.user_id) THEN
      RAISE EXCEPTION 'Accepted commercial offer unavailable' USING ERRCODE='TF004';
    END IF;
    INSERT INTO tnm_private.class_fee_snapshots(request_id,platform_fee_bps,source,source_id)
    VALUES(NEW.id,tnm_private.current_platform_fee_bps_locked(),'chat_offer_acceptance',NEW.commercial_offer_id);
  ELSE
    RAISE EXCEPTION 'Unknown commercial request source' USING ERRCODE='TF004';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER selected_class_fee_snapshot AFTER INSERT ON public.tutoring_requests
FOR EACH ROW EXECUTE FUNCTION tnm_private.capture_selected_class_fee_snapshot();

CREATE FUNCTION tnm_private.guard_class_fee_snapshot_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Class fee snapshots are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER class_fee_snapshot_immutable BEFORE UPDATE OR DELETE ON tnm_private.class_fee_snapshots
FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_fee_snapshot_immutable();

REVOKE ALL ON FUNCTION tnm_private.current_platform_fee_bps_locked(),
  tnm_private.capture_direct_class_fee_snapshot(), tnm_private.capture_selected_class_fee_snapshot(),
  tnm_private.guard_class_fee_snapshot_immutable()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
