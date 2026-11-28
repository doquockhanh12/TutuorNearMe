BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the source application immutable while permitting a losing scheduling
-- member to record the terminal outcome already written to its own request.
CREATE OR REPLACE FUNCTION public.guard_selected_application_source()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  referenced boolean;
  all_conflicted boolean;
BEGIN
  SELECT count(*) > 0, bool_and(r.status = 'schedule_conflict')
    INTO referenced, all_conflicted
    FROM public.tutoring_requests r WHERE r.class_application_id = OLD.id;
  IF TG_OP = 'DELETE' THEN
    IF referenced THEN
      RAISE EXCEPTION 'Referenced class application cannot be deleted' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF NOT referenced THEN RETURN NEW; END IF;

  IF (NEW.class_post_id, NEW.tutor_id, NEW.proposed_fee_minor, NEW.currency)
      IS DISTINCT FROM (OLD.class_post_id, OLD.tutor_id, OLD.proposed_fee_minor, OLD.currency) THEN
    RAISE EXCEPTION 'Referenced application terms are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'selected' AND NEW.status = 'schedule_conflict' AND all_conflicted
      AND (to_jsonb(NEW) - 'status' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Application transition conflicts with the linked request' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_selected_application_source() FROM PUBLIC, anon, authenticated, tnm_backend;
COMMIT;
