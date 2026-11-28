CREATE OR REPLACE FUNCTION tnm_private.lock_review_lesson(p_lesson_id uuid)
RETURNS TABLE(id uuid,status varchar,tutor_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT l.id, CASE WHEN l.status = 'cancelled' THEN l.status
    ELSE coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id)::varchar, l.status) END, l.tutor_id
  FROM public.lessons l
  WHERE l.id = p_lesson_id AND l.learner_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=l.learner_id AND u.role='learner'
      AND u.status='active' AND u.identity_verification_status='verified')
  FOR SHARE OF l;
$$;

CREATE FUNCTION tnm_private.lock_lesson_rating_request(p_lesson_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_request_id uuid;
BEGIN
  SELECT request_id INTO v_request_id FROM public.lessons WHERE id = p_lesson_id;
  IF v_request_id IS NULL THEN RETURN true; END IF;

  -- The class settlement writer takes this same request row lock before posting.
  PERFORM 1 FROM public.tutoring_requests WHERE id = v_request_id FOR UPDATE;
  RETURN NOT EXISTS (
    SELECT 1 FROM tnm_private.class_financial_settlements WHERE request_id = v_request_id
  );
END;
$$;

CREATE FUNCTION tnm_private.guard_settled_lesson_rating()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT tnm_private.lock_lesson_rating_request(NEW.lesson_id) THEN
    RAISE EXCEPTION 'Class rating is closed' USING ERRCODE = 'TR001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER lesson_review_class_settlement_guard
  BEFORE INSERT OR UPDATE OF rating, comment ON public.lesson_reviews
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_settled_lesson_rating();

CREATE FUNCTION tnm_private.write_learner_lesson_rating(p_lesson_id uuid, p_rating smallint, p_comment text)
RETURNS TABLE(id uuid, lesson_id uuid, rating smallint, comment text, created_at timestamptz, moderation_status varchar)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor uuid := nullif(current_setting('tnm.actor_user_id', true), '')::uuid;
  v_tutor_user uuid;
BEGIN
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 10
    OR (p_comment IS NOT NULL AND (char_length(p_comment) NOT BETWEEN 1 AND 2000 OR p_comment !~ '[^[:space:]]')) THEN
    RETURN;
  END IF;

  PERFORM 1 FROM public.users u WHERE u.id = v_actor AND u.role = 'learner'
    AND u.status = 'active' AND u.identity_verification_status = 'verified' FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT t.user_id INTO v_tutor_user FROM public.lessons l
    JOIN public.tutor_profiles t ON t.id = l.tutor_id
    WHERE l.id = p_lesson_id AND l.learner_id = v_actor;
  IF NOT FOUND OR NOT tnm_private.lock_lesson_rating_request(p_lesson_id) THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.lock_review_lesson(p_lesson_id) l WHERE l.status = 'completed') THEN RETURN; END IF;

  RETURN QUERY
  INSERT INTO public.lesson_reviews AS rev
    (lesson_id, reviewer_id, reviewee_id, direction, rating, comment, moderation_status)
  VALUES (p_lesson_id, v_actor, v_tutor_user, 'learner_to_tutor', p_rating, p_comment, 'pending')
  ON CONFLICT ON CONSTRAINT lesson_reviews_lesson_id_reviewer_id_key DO UPDATE SET
    rating = EXCLUDED.rating, comment = EXCLUDED.comment, moderation_status = 'pending',
    moderated_by = NULL, moderated_at = NULL, moderation_reason = NULL
    WHERE rev.reviewee_id = v_tutor_user AND rev.direction = 'learner_to_tutor'
  RETURNING rev.id, rev.lesson_id, rev.rating, rev.comment, rev.created_at, rev.moderation_status;
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.lock_lesson_rating_request(uuid), tnm_private.guard_settled_lesson_rating(),
  tnm_private.write_learner_lesson_rating(uuid, smallint, text)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.write_learner_lesson_rating(uuid, smallint, text) TO tnm_backend;
