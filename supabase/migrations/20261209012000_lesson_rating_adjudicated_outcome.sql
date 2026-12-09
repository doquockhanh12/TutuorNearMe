BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.validate_lesson_review_participants()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_learner uuid;
  v_tutor_user uuid;
  v_status varchar(20);
BEGIN
  SELECT l.learner_id, t.user_id, l.status INTO v_learner, v_tutor_user, v_status
  FROM public.lessons l JOIN public.tutor_profiles t ON t.id = l.tutor_id
  WHERE l.id = NEW.lesson_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lesson % does not exist', NEW.lesson_id;
  END IF;

  IF NEW.direction = 'learner_to_tutor' THEN
    IF NEW.reviewer_id <> v_learner OR NEW.reviewee_id <> v_tutor_user THEN
      RAISE EXCEPTION 'learner_to_tutor review participants do not match lesson participants';
    END IF;
    IF current_setting('tnm.actor_user_id', true) = NEW.reviewer_id::text THEN
      -- Reuse the same participant-scoped outcome and lock as the rating writer.
      SELECT l.status INTO v_status FROM tnm_private.lock_review_lesson(NEW.lesson_id) l;
    END IF;
  ELSIF NEW.direction = 'tutor_to_learner' THEN
    IF NEW.reviewer_id <> v_tutor_user OR NEW.reviewee_id <> v_learner THEN
      RAISE EXCEPTION 'tutor_to_learner review participants do not match lesson participants';
    END IF;
  END IF;

  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'Only completed lessons may be reviewed';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
