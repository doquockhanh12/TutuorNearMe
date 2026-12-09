BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.learner_lesson_rating_state(p_actor uuid, p_lesson uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'canWrite', u.status = 'active' AND coalesce(u.identity_verification_status = 'verified', false)
      AND l.status <> 'cancelled'
      AND coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id), l.status::text) = 'completed'
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s WHERE s.request_id = l.request_id),
    'review', CASE WHEN r.id IS NOT NULL THEN jsonb_build_object(
      'id', r.id, 'rating', r.rating, 'comment', r.comment, 'moderationStatus', r.moderation_status
    ) END
  )
  FROM public.lessons l
  JOIN public.users u ON u.id = l.learner_id AND u.role = 'learner'
  JOIN public.tutor_profiles t ON t.id = l.tutor_id
  LEFT JOIN public.lesson_reviews r ON r.lesson_id = l.id AND r.reviewer_id = u.id
    AND r.reviewee_id = t.user_id AND r.direction = 'learner_to_tutor'
  WHERE l.id = p_lesson AND l.learner_id = p_actor
    AND current_setting('tnm.actor_user_id', true) = p_actor::text;
$$;

REVOKE ALL ON FUNCTION tnm_private.learner_lesson_rating_state(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION tnm_private.learner_lesson_rating_state(uuid,uuid) TO tnm_backend;

COMMIT;
