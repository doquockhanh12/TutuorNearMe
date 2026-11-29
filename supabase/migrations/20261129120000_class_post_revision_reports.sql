BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.class_posts ADD COLUMN public_content_revision bigint NOT NULL DEFAULT 1;
ALTER TABLE tnm_private.class_post_moderation_queue ADD COLUMN reported_revision bigint;

CREATE FUNCTION tnm_private.track_class_post_public_content_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.public_content_revision:=1;
  ELSIF (NEW.title,NEW.learning_goal) IS DISTINCT FROM (OLD.title,OLD.learning_goal) THEN
    NEW.public_content_revision:=OLD.public_content_revision+1;
  ELSE
    NEW.public_content_revision:=OLD.public_content_revision;
  END IF;
  -- The generic timestamp trigger uses transaction time. A waiter must still advance the Admin review revision.
  IF TG_OP='UPDATE' THEN
    NEW.updated_at:=greatest(NEW.updated_at,OLD.updated_at+interval '1 microsecond');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.track_class_post_public_content_revision()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE TRIGGER zz_class_post_public_content_revision
  BEFORE INSERT OR UPDATE ON public.class_posts
  FOR EACH ROW EXECUTE FUNCTION tnm_private.track_class_post_public_content_revision();
GRANT SELECT (public_content_revision) ON public.class_posts TO tnm_backend;

CREATE TABLE tnm_private.class_post_revision_reports (
  class_post_id uuid NOT NULL REFERENCES public.class_posts(id),
  public_revision bigint NOT NULL,
  actor_id uuid NOT NULL,
  reported_at timestamptz NOT NULL,
  reported_title text NOT NULL,
  reported_learning_goal text,
  result_state text NOT NULL CHECK (result_state IN ('queued','hidden')),
  PRIMARY KEY (class_post_id,public_revision,actor_id)
);
CREATE TABLE tnm_private.class_post_report_operations (
  actor_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  class_post_id uuid NOT NULL,
  public_revision bigint NOT NULL,
  PRIMARY KEY (actor_id,operation_id),
  FOREIGN KEY (class_post_id,public_revision,actor_id)
    REFERENCES tnm_private.class_post_revision_reports(class_post_id,public_revision,actor_id)
);
ALTER TABLE tnm_private.class_post_revision_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.class_post_report_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_post_revision_reports,tnm_private.class_post_report_operations
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.report_class_post_revision(
  p_actor uuid,p_session uuid,p_post uuid,p_revision text,p_operation uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  owner_id uuid;
  post public.class_posts%ROWTYPE;
  prior tnm_private.class_post_report_operations%ROWTYPE;
  result_state text;
  stamp timestamptz;
BEGIN
  IF p_post IS NULL OR p_revision IS NULL OR p_revision !~ '^[1-9][0-9]{0,19}$' OR
    p_operation IS NULL OR p_operation::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    THEN RAISE EXCEPTION 'Invalid report input' USING ERRCODE='RP001'; END IF;
  IF p_actor IS NULL OR p_session IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Report actor scope required' USING ERRCODE='RP002'; END IF;

  SELECT c.learner_id INTO owner_id FROM public.class_posts c WHERE c.id=p_post;
  PERFORM 1 FROM public.users u WHERE u.id IN (p_actor,owner_id) ORDER BY u.id FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.users u JOIN tnm_private.auth_v5_session_lookup(p_session) s
      ON s.account_id=u.id AND s.role=u.role
    WHERE u.id=p_actor AND u.role IN ('learner','tutor') AND u.status='active'
      AND u.identity_verification_status='verified'
      AND tnm_private.auth_v5_session_access_scope(p_session)='business'
  ) OR p_actor=owner_id THEN
    RAISE EXCEPTION 'Verified non-owner report actor required' USING ERRCODE='RP002';
  END IF;

  SELECT * INTO prior FROM tnm_private.class_post_report_operations
    WHERE actor_id=p_actor AND operation_id=p_operation;
  IF FOUND THEN
    IF prior.class_post_id<>p_post OR prior.public_revision::text<>p_revision
      THEN RAISE EXCEPTION 'Report operation already used' USING ERRCODE='RP009'; END IF;
    SELECT r.result_state INTO STRICT result_state FROM tnm_private.class_post_revision_reports r
      WHERE r.class_post_id=prior.class_post_id AND r.public_revision=prior.public_revision AND r.actor_id=p_actor;
    RETURN jsonb_build_object('classId',p_post,'revision',p_revision,'state',result_state);
  END IF;

  SELECT c.* INTO post FROM public.class_posts c WHERE c.id=p_post FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Class Post not found' USING ERRCODE='RP004'; END IF;
  IF post.learner_id IS DISTINCT FROM owner_id OR post.public_content_revision::text<>p_revision
    THEN RAISE EXCEPTION 'Class Post revision changed' USING ERRCODE='RP009'; END IF;
  SELECT r.result_state INTO result_state FROM tnm_private.class_post_revision_reports r
    WHERE r.class_post_id=p_post AND r.public_revision=post.public_content_revision AND r.actor_id=p_actor;
  IF NOT FOUND THEN
    stamp:=clock_timestamp();
    IF post.status<>'open' OR post.moderation_status<>'approved' OR post.expires_at<=stamp
      OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=owner_id AND u.role='learner' AND u.status='active')
      OR NOT EXISTS (SELECT 1 FROM public.class_listing_prices price WHERE price.class_post_id=p_post
        AND price.currency='VND' AND price.fee_per_session_minor>0)
      THEN RAISE EXCEPTION 'Class Post is not public' USING ERRCODE='RP009'; END IF;

    result_state:=CASE WHEN EXISTS (
      SELECT 1 FROM tnm_private.class_post_moderation_queue q
      WHERE q.class_post_id=p_post AND q.reported_revision=post.public_content_revision
    ) THEN 'hidden' ELSE 'queued' END;
    INSERT INTO tnm_private.class_post_revision_reports(
      class_post_id,public_revision,actor_id,reported_at,reported_title,reported_learning_goal,result_state
    ) VALUES(p_post,post.public_content_revision,p_actor,stamp,post.title,post.learning_goal,result_state);
    INSERT INTO tnm_private.class_post_moderation_queue(class_post_id,queued_at,reported_revision)
      VALUES(p_post,stamp,post.public_content_revision)
      ON CONFLICT (class_post_id) DO UPDATE SET reported_revision=EXCLUDED.reported_revision;

    IF result_state='hidden' THEN
      UPDATE public.class_posts SET moderation_status='pending',moderated_by=NULL,moderated_at=stamp,
        moderation_note=NULL,updated_at=stamp WHERE id=p_post;
      INSERT INTO public.notifications(recipient_id,type,title,body)
        VALUES(owner_id,'class_post_report_review','Bài đăng tạm ẩn để rà soát',
          'Bài đăng đã nhận đủ báo cáo độc lập và đang chờ kiểm duyệt.');
    ELSE
      UPDATE public.class_posts SET updated_at=stamp WHERE id=p_post;
    END IF;
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,after_data,metadata,created_at)
      VALUES(p_actor,'class_post.revision_reported','class_posts',p_post,
        jsonb_build_object('state',result_state),
        jsonb_build_object('publicRevision',p_revision,'riskCode','REPORTED_REVISION'),stamp);
  END IF;

  INSERT INTO tnm_private.class_post_report_operations(actor_id,operation_id,class_post_id,public_revision)
    VALUES(p_actor,p_operation,p_post,post.public_content_revision);
  RETURN jsonb_build_object('classId',p_post,'revision',p_revision,'state',result_state);
END $$;
REVOKE ALL ON FUNCTION tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid) TO tnm_backend;

DO $migration$
DECLARE definition text; marker text;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.screen_class_post_publication(uuid,uuid,boolean)'::regprocedure),chr(13),'');
  marker:='IF cardinality(flags)=0 THEN';
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected screening guard'; END IF;
  EXECUTE replace(definition,marker,$new$IF cardinality(flags)=0 AND NOT EXISTS (
    SELECT 1 FROM tnm_private.class_post_moderation_queue q
    WHERE q.class_post_id=p_id AND q.reported_revision IS NOT NULL
  ) THEN$new$);

  definition:=replace(pg_get_functiondef('tnm_private.admin_class_post_moderation(uuid,uuid,integer,integer)'::regprocedure),chr(13),'');
  marker:=$old$p_id IS NULL AND q.queued_at IS NOT NULL AND c.moderation_status = 'pending' AND c.status = 'open'
    AND c.selected_application_id IS NULL AND (c.expires_at IS NULL OR c.expires_at > v_now)$old$;
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected Admin report queue'; END IF;
  definition:=replace(definition,marker,$new$p_id IS NULL AND q.queued_at IS NOT NULL AND (
    q.reported_revision IS NOT NULL OR (
      c.moderation_status='pending' AND c.status='open' AND c.selected_application_id IS NULL
      AND (c.expires_at IS NULL OR c.expires_at>v_now)
    )
  )$new$);
  marker:=$old$ORDER BY s.checked_at DESC LIMIT 1),'{}'::text[]),$old$;
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected Admin report risks'; END IF;
  EXECUTE replace(definition,marker,$new$ORDER BY s.checked_at DESC LIMIT 1),'{}'::text[])
      || CASE WHEN q.reported_revision IS NOT NULL THEN ARRAY['REPORTED_REVISION'] ELSE '{}'::text[] END,
    'public_revision',c.public_content_revision::text,
    'reported_revision',q.reported_revision::text,
    'reported_content',(SELECT jsonb_build_object('title',r.reported_title,'learning_goal',r.reported_learning_goal)
      FROM tnm_private.class_post_revision_reports r
      WHERE r.class_post_id=c.id AND r.public_revision=q.reported_revision ORDER BY r.reported_at LIMIT 1),$new$);

  definition:=replace(pg_get_functiondef('tnm_private.admin_decide_class_post_moderation(uuid,uuid,text,text,text)'::regprocedure),chr(13),'');
  marker:='  v_status text;';
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected Admin report variables'; END IF;
  definition:=replace(definition,marker,marker||chr(10)||'  v_report_open boolean;');
  marker:=$old$  IF v_post.learner_id IS DISTINCT FROM v_owner_id OR v_revision <> p_revision OR v_post.status <> 'open'
    OR v_post.selected_application_id IS NOT NULL OR v_post.expires_at <= v_now
    OR v_post.moderation_status <> (CASE WHEN p_action = 'flag' THEN 'approved' ELSE 'pending' END)$old$;
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected Admin report decision'; END IF;
  definition:=replace(definition,marker,$new$  SELECT EXISTS (
    SELECT 1 FROM tnm_private.class_post_moderation_queue q WHERE q.class_post_id=p_id AND q.reported_revision IS NOT NULL
  ) INTO v_report_open;
  IF v_post.learner_id IS DISTINCT FROM v_owner_id OR v_revision <> p_revision
    OR (NOT v_report_open AND (v_post.status <> 'open' OR v_post.selected_application_id IS NOT NULL OR v_post.expires_at <= v_now))
    OR (v_post.moderation_status <> (CASE WHEN p_action = 'flag' THEN 'approved' ELSE 'pending' END)
      AND NOT (v_report_open AND p_action='approve' AND v_post.moderation_status='approved'))$new$);
  marker:='  RETURN (SELECT result FROM tnm_private.admin_class_post_moderation(p_actor, p_id, 1, 0) AS review(result));';
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected Admin report result'; END IF;
  EXECUTE replace(definition,marker,$new$  IF v_report_open THEN
    INSERT INTO public.notifications(recipient_id,type,title,body)
      VALUES(v_owner_id,'class_post_report_review','Cập nhật kiểm duyệt bài đăng',
        CASE p_action WHEN 'approve' THEN 'Admin đã hoàn tất rà soát và chấp thuận bài đăng.'
          WHEN 'reject' THEN 'Admin đã hoàn tất rà soát và từ chối bài đăng.'
          ELSE 'Bài đăng đang tạm ẩn để Admin tiếp tục rà soát.' END);
  END IF;
$new$||marker);
END $migration$;

COMMIT;
