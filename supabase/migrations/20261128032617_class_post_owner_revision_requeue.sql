BEGIN;

CREATE FUNCTION tnm_private.edit_owned_class_post_text(
  p_actor uuid, p_id uuid, p_title text, p_learning_goal text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  v_before public.class_posts%ROWTYPE;
  v_after public.class_posts%ROWTYPE;
  v_title text;
  v_goal text;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Class post owner authorization required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.users u WHERE u.id = p_actor AND u.role = 'learner'
    AND u.status = 'active' AND u.identity_verification_status = 'verified' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Class post owner eligibility required' USING ERRCODE='42501'; END IF;
  IF p_id IS NULL OR (p_title IS NULL AND p_learning_goal IS NULL)
    OR char_length(btrim(p_title)) NOT BETWEEN 2 AND 180
    OR char_length(btrim(p_learning_goal)) NOT BETWEEN 2 AND 5000
    THEN RAISE EXCEPTION 'Invalid class post revision' USING ERRCODE='22023'; END IF;

  SELECT c.* INTO v_before FROM public.class_posts c WHERE c.id = p_id AND c.learner_id = p_actor FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF v_before.status <> 'open' OR v_before.moderation_status NOT IN ('pending','rejected')
    OR v_before.selected_application_id IS NOT NULL OR v_before.expires_at <= clock_timestamp()
    OR EXISTS (SELECT 1 FROM public.class_applications a WHERE a.class_post_id = p_id)
    OR EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.class_post_id = p_id)
    OR EXISTS (SELECT 1 FROM public.commercial_offers o WHERE o.class_post_id = p_id)
    OR EXISTS (SELECT 1 FROM public.escrows e WHERE e.class_post_id = p_id)
    THEN RETURN jsonb_build_object('error','conflict'); END IF;

  v_title := COALESCE(btrim(p_title), v_before.title);
  v_goal := COALESCE(btrim(p_learning_goal), v_before.learning_goal);
  IF v_title = v_before.title AND v_goal = v_before.learning_goal THEN
    IF v_before.moderation_status = 'rejected' THEN RETURN jsonb_build_object('error','conflict'); END IF;
    v_after := v_before;
  ELSE
    UPDATE public.class_posts SET title = v_title, learning_goal = v_goal, moderation_status = 'pending'
    WHERE id = p_id RETURNING * INTO v_after;
    INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
    VALUES (p_actor, 'class_post.owner_revision', 'class_posts', p_id,
      jsonb_build_object('title',v_before.title,'learning_goal',v_before.learning_goal,
        'moderation_status',v_before.moderation_status,'revision',((extract(epoch FROM v_before.updated_at)*1000000)::bigint)::text),
      jsonb_build_object('title',v_after.title,'learning_goal',v_after.learning_goal,
        'moderation_status',v_after.moderation_status,'revision',((extract(epoch FROM v_after.updated_at)*1000000)::bigint)::text),
      jsonb_build_object('requeued',v_before.moderation_status='rejected'));
  END IF;
  RETURN jsonb_build_object('id',v_after.id,'title',v_after.title,'learning_goal',v_after.learning_goal,
    'status',v_after.status,'moderation_status',v_after.moderation_status);
END $$;

REVOKE ALL ON FUNCTION tnm_private.edit_owned_class_post_text(uuid,uuid,text,text)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.edit_owned_class_post_text(uuid,uuid,text,text) TO tnm_backend;

COMMIT;
