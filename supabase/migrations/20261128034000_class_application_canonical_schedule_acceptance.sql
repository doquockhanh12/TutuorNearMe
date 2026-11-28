BEGIN;

-- The deferred request schedule constraint validates each canonical recurrence.
-- Acceptance must enforce the same exact confirmed set for both source versions.
CREATE OR REPLACE FUNCTION public.require_schedule_before_request_accept_v3()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status <> 'accepted' OR OLD.status IS NOT DISTINCT FROM 'accepted' THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.request_schedule_slots s WHERE s.request_id = NEW.id)
    OR EXISTS (
      SELECT 1 FROM public.request_schedule_slots s WHERE s.request_id = NEW.id
        AND (s.status NOT IN ('proposed', 'confirmed') OR NOT EXISTS (
          SELECT 1 FROM public.confirmed_schedule_slots c
          WHERE c.request_id = NEW.id AND c.source_request_schedule_slot_id = s.id AND c.status = 'confirmed'))
    )
    OR EXISTS (
      SELECT 1 FROM public.confirmed_schedule_slots c WHERE c.request_id = NEW.id AND c.status = 'confirmed'
        AND NOT EXISTS (
          SELECT 1 FROM public.request_schedule_slots s
          WHERE s.id = c.source_request_schedule_slot_id AND s.request_id = NEW.id
            AND s.status IN ('proposed', 'confirmed'))
    ) THEN
    RAISE EXCEPTION 'Accept requires exactly one confirmed slot for EVERY active request schedule slot';
  END IF;

  IF NEW.source_type = 'class_application'
    AND (NOT EXISTS (
      SELECT 1 FROM tnm_private.class_post_schedule_proposals p
      WHERE p.class_post_id = NEW.class_post_id AND p.created_at <= NEW.created_at
        AND (p.retired_at IS NULL OR p.retired_at > NEW.created_at)
    ) OR EXISTS (
      SELECT 1 FROM public.request_schedule_slots s
      WHERE s.request_id = NEW.id AND s.source_class_post_schedule_slot_id IS NOT NULL
    ))
    AND EXISTS (
      SELECT 1 FROM public.class_post_schedule_slots s WHERE s.class_post_id = NEW.class_post_id
        AND NOT EXISTS (
          SELECT 1 FROM public.confirmed_schedule_slots c
          WHERE c.request_id = NEW.id AND c.status = 'confirmed' AND c.source_class_post_schedule_slot_id = s.id)
    ) THEN
    RAISE EXCEPTION 'All class schedule slots must be confirmed before acceptance';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.require_schedule_before_request_accept_v3()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
