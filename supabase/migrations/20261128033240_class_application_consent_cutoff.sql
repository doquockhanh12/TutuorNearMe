BEGIN;
SET LOCAL lock_timeout='5s';

-- Resolve the first offered occurrence against the version and business date
-- in effect when the Tutor applied. Selecting later must not roll that
-- application onto the following week.
CREATE FUNCTION tnm_private.class_application_consent_cutoff(
  p_class uuid, p_submitted_at timestamptz, p_post_expires_at timestamptz
) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT least(p_submitted_at + interval '24 hours', p_post_expires_at, COALESCE((
    SELECT min(CASE WHEN (slot.local_start AT TIME ZONE s.timezone) > p_submitted_at
      THEN slot.local_start AT TIME ZONE s.timezone
      ELSE (slot.local_start + interval '7 days') AT TIME ZONE s.timezone END)
    FROM tnm_private.class_post_schedule_proposals s
    CROSS JOIN LATERAL (SELECT (p_submitted_at AT TIME ZONE s.timezone)::date AS local_date) submitted
    CROSS JOIN LATERAL (SELECT submitted.local_date
      + ((s.weekday - extract(isodow FROM submitted.local_date)::integer + 7) % 7)
      + s.starts_local AS local_start) slot
    WHERE s.class_post_id = p_class AND s.created_at <= p_submitted_at
      AND (s.retired_at IS NULL OR s.retired_at > p_submitted_at)
  ), (
    SELECT min(s.starts_at) FROM public.class_post_schedule_slots s
    WHERE s.class_post_id = p_class AND s.starts_at > p_submitted_at
  )))
$$;

CREATE OR REPLACE FUNCTION tnm_private.assert_class_application_consent_open(p_class uuid,p_application uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cutoff timestamptz;
BEGIN
  SELECT tnm_private.class_application_consent_cutoff(c.id,a.created_at,c.expires_at) INTO cutoff
  FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
  WHERE a.id=p_application AND c.id=p_class AND c.learner_id::text=current_setting('tnm.actor_user_id',true)
    AND a.status='submitted' AND c.status='open' AND c.selected_application_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not selectable' USING ERRCODE='TF003'; END IF;
  IF cutoff<=clock_timestamp() THEN RAISE EXCEPTION 'Application consent window closed' USING ERRCODE='TS006'; END IF;
END $$;

-- The selection assertion precedes request materialization. Recheck here to
-- catch the clock crossing the cutoff during that same transaction.
CREATE FUNCTION tnm_private.guard_class_application_consent_cutoff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cutoff timestamptz;
BEGIN
  IF NEW.source_type <> 'class_application' THEN RETURN NEW; END IF;
  SELECT tnm_private.class_application_consent_cutoff(c.id,a.created_at,c.expires_at) INTO cutoff
  FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
  WHERE a.id=NEW.class_application_id AND c.id=NEW.class_post_id;
  IF cutoff<=clock_timestamp() THEN RAISE EXCEPTION 'Application consent window closed' USING ERRCODE='TS006'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_application_consent_cutoff_trg
BEFORE INSERT ON public.tutoring_requests
FOR EACH ROW WHEN (NEW.source_type = 'class_application')
EXECUTE FUNCTION tnm_private.guard_class_application_consent_cutoff();

DO $$
DECLARE
  v_old text := 'least(a.created_at+interval ''24 hours'',c.expires_at)';
  v_new text := 'tnm_private.class_application_consent_cutoff(c.id,a.created_at,c.expires_at)';
  v_definition text := pg_get_functiondef('tnm_private.expire_request_tuitions(integer)'::regprocedure);
BEGIN
  IF length(v_definition)-length(replace(v_definition,v_old,'')) <> 2*length(v_old)
    THEN RAISE EXCEPTION 'Unexpected application predicates in funding expiry worker'; END IF;
  EXECUTE replace(v_definition,v_old,v_new);
END $$;

REVOKE ALL ON FUNCTION tnm_private.class_application_consent_cutoff(uuid,timestamptz,timestamptz),
  tnm_private.guard_class_application_consent_cutoff()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
