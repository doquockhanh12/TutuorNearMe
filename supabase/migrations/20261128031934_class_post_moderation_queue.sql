BEGIN;

CREATE TABLE tnm_private.class_post_moderation_queue (
  class_post_id uuid PRIMARY KEY REFERENCES public.class_posts(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL
);
ALTER TABLE tnm_private.class_post_moderation_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_post_moderation_queue
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
CREATE INDEX class_post_moderation_queue_priority_idx
  ON tnm_private.class_post_moderation_queue(queued_at, class_post_id);

CREATE FUNCTION tnm_private.track_class_post_moderation_queue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.moderation_status = 'pending' THEN
    INSERT INTO tnm_private.class_post_moderation_queue(class_post_id, queued_at)
    VALUES (NEW.id, clock_timestamp()) ON CONFLICT (class_post_id) DO NOTHING;
  ELSE
    DELETE FROM tnm_private.class_post_moderation_queue q WHERE q.class_post_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.track_class_post_moderation_queue()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE TRIGGER class_post_moderation_queue_sync
AFTER INSERT OR UPDATE OF moderation_status ON public.class_posts
FOR EACH ROW EXECUTE FUNCTION tnm_private.track_class_post_moderation_queue();

INSERT INTO tnm_private.class_post_moderation_queue(class_post_id, queued_at)
SELECT id, COALESCE(moderated_at, created_at)
FROM public.class_posts WHERE moderation_status = 'pending'
ON CONFLICT (class_post_id) DO NOTHING;

CREATE FUNCTION tnm_private.admin_class_post_moderation(
  p_actor uuid, p_id uuid, p_limit integer, p_offset integer
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_limit IS NULL OR p_offset IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR p_offset NOT BETWEEN 0 AND 500000
    THEN RAISE EXCEPTION 'Invalid class post moderation query' USING ERRCODE='22023'; END IF;

  RETURN QUERY
  SELECT jsonb_build_object(
    'id', c.id, 'title', c.title, 'learning_goal', c.learning_goal, 'format', c.format,
    'discipline_id', c.discipline_id, 'status', c.status, 'moderation_status', c.moderation_status,
    'revision', ((extract(epoch FROM c.updated_at) * 1000000)::bigint)::text,
    'queued_at', q.queued_at, 'review_due_at', q.queued_at + interval '24 hours',
    'overdue', COALESCE(q.queued_at + interval '24 hours' <= v_now, false),
    'moderated_by', c.moderated_by, 'moderated_at', c.moderated_at, 'moderation_note', c.moderation_note
  )
  FROM public.class_posts c
  LEFT JOIN tnm_private.class_post_moderation_queue q ON q.class_post_id = c.id
  WHERE (p_id IS NOT NULL AND c.id = p_id) OR (
    p_id IS NULL AND q.queued_at IS NOT NULL AND c.moderation_status = 'pending' AND c.status = 'open'
    AND c.selected_application_id IS NULL AND (c.expires_at IS NULL OR c.expires_at > v_now)
  )
  ORDER BY COALESCE(q.queued_at + interval '24 hours' <= v_now, false) DESC, q.queued_at, c.id
  LIMIT p_limit OFFSET p_offset;
END $$;

CREATE FUNCTION tnm_private.admin_decide_class_post_moderation(
  p_actor uuid, p_id uuid, p_action text, p_revision text, p_reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  v_owner public.users%ROWTYPE;
  v_post public.class_posts%ROWTYPE;
  v_owner_id uuid;
  v_now timestamptz;
  v_status text;
  v_revision text;
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_id IS NULL OR p_action IS NULL OR p_action NOT IN ('approve','reject','flag')
    OR p_revision IS NULL OR p_revision !~ '^[0-9]{1,20}$'
    OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    THEN RAISE EXCEPTION 'Invalid class post moderation decision' USING ERRCODE='22023'; END IF;

  SELECT c.learner_id INTO v_owner_id FROM public.class_posts c WHERE c.id = p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  SELECT u.* INTO v_owner FROM public.users u WHERE u.id = v_owner_id FOR UPDATE;
  SELECT c.* INTO v_post FROM public.class_posts c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;

  v_now := clock_timestamp();
  v_revision := ((extract(epoch FROM v_post.updated_at) * 1000000)::bigint)::text;
  IF v_post.learner_id IS DISTINCT FROM v_owner_id OR v_revision <> p_revision OR v_post.status <> 'open'
    OR v_post.selected_application_id IS NOT NULL OR v_post.expires_at <= v_now
    OR v_post.moderation_status <> (CASE WHEN p_action = 'flag' THEN 'approved' ELSE 'pending' END)
    OR (p_action = 'approve' AND (v_owner.role IS DISTINCT FROM 'learner' OR v_owner.status IS DISTINCT FROM 'active'
      OR v_owner.identity_verification_status IS DISTINCT FROM 'verified'))
    THEN RETURN jsonb_build_object('error', 'conflict'); END IF;

  v_status := CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'pending' END;
  UPDATE public.class_posts SET moderation_status = v_status, moderated_by = p_actor,
    moderated_at = v_now, moderation_note = btrim(p_reason), updated_at = v_now
  WHERE id = p_id;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata, created_at)
  VALUES (p_actor, 'admin.class_post.moderation', 'class_posts', p_id,
    jsonb_build_object('moderation_status', v_post.moderation_status, 'revision', v_revision),
    jsonb_build_object('moderation_status', v_status),
    jsonb_build_object('action', p_action, 'reason', btrim(p_reason)), v_now);
  RETURN (SELECT result FROM tnm_private.admin_class_post_moderation(p_actor, p_id, 1, 0) AS review(result));
END $$;

REVOKE ALL ON FUNCTION tnm_private.admin_class_post_moderation(uuid,uuid,integer,integer),
  tnm_private.admin_decide_class_post_moderation(uuid,uuid,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.admin_class_post_moderation(uuid,uuid,integer,integer),
  tnm_private.admin_decide_class_post_moderation(uuid,uuid,text,text,text) TO tnm_backend;

DO $$
DECLARE v_predicate text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO STRICT v_predicate FROM pg_constraint
  WHERE conrelid = 'public.core_api_mutation_receipts'::regclass
    AND conname = 'core_api_mutation_receipts_operation_kind_check';
  ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
  EXECUTE format(
    'ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind = %L)',
    v_predicate, 'admin.class_post.moderation'
  );
END $$;

COMMIT;
