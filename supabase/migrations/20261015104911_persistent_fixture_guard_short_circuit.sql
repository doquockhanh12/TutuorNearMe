BEGIN;

-- Do not plan the legacy guardian query when the supported flow has no dependent.
CREATE OR REPLACE FUNCTION public.validate_class_post_dependent_owner_v3()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.dependent_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.guardian_relationships gr
      WHERE gr.guardian_user_id = NEW.learner_id
        AND gr.dependent_id = NEW.dependent_id AND gr.status = 'active'
    ) THEN
      RAISE EXCEPTION 'class_posts.dependent_id must belong to an active dependent of learner_id';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
