BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.set_online_lesson_meeting_url(p_actor uuid, p_lesson uuid, p_url text)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  lesson public.lessons;
  changed_at timestamptz;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_actor AND role = 'tutor'
      AND status = 'active' AND identity_verification_status = 'verified') THEN
    RAISE EXCEPTION 'Tutor required' USING ERRCODE = '42501';
  END IF;
  IF p_url IS NULL OR length(p_url) > 2048 OR p_url !~ '^https?://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$' THEN
    RAISE EXCEPTION 'Invalid external meeting URL' USING ERRCODE = '22023';
  END IF;

  SELECT l.* INTO lesson FROM public.lessons l JOIN public.tutor_profiles t ON t.id = l.tutor_id
  WHERE l.id = p_lesson AND t.user_id = p_actor FOR UPDATE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE = 'ML004'; END IF;
  IF lesson.format <> 'online' OR lesson.status NOT IN ('scheduled', 'in_progress')
    OR clock_timestamp() > lesson.ends_at
    OR NOT tnm_private.lesson_workflow_funded(p_actor, p_lesson) THEN
    RAISE EXCEPTION 'Lesson does not accept a meeting link' USING ERRCODE = 'ML009';
  END IF;
  IF lesson.meeting_url IS NOT DISTINCT FROM p_url THEN RETURN lesson.updated_at; END IF;

  UPDATE public.lessons SET meeting_url = p_url, updated_at = clock_timestamp() WHERE id = p_lesson
  RETURNING updated_at INTO STRICT changed_at;
  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor, 'lesson.meeting_url.updated', 'lessons', p_lesson, '{}'::jsonb);
  RETURN changed_at;
END $$;

REVOKE ALL ON FUNCTION tnm_private.set_online_lesson_meeting_url(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.set_online_lesson_meeting_url(uuid, uuid, text) TO tnm_backend;

COMMIT;
