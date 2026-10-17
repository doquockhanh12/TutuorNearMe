-- REVIEW ONLY: not applied automatically. No balance, Auth role, provider or KYC approval writes.
BEGIN;

CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM public.users
    WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND role='admin' AND status='active')
$$;
REVOKE ALL ON FUNCTION tnm_private.admin_actor_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.admin_actor_ready() TO tnm_backend;

-- The backend's existing KYC SELECT policy is USING (true). Adding another
-- permissive Admin policy would OR with it and widen column access for every
-- tnm_backend request. Return only reviewed metadata from an actor-checked
-- private function instead; never grant these extra columns directly.
CREATE FUNCTION tnm_private.admin_identity_metadata(
  p_actor uuid, p_id uuid, p_status text, p_from timestamptz, p_to timestamptz,
  p_order text, p_limit integer, p_offset integer
)
RETURNS TABLE(
  id uuid, user_id uuid, document_type varchar, verification_status varchar,
  verification_method varchar, uploaded_at timestamptz, verified_at timestamptz,
  rejection_reason text, created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT tnm_private.admin_actor_ready()
    OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501';
  END IF;
  IF p_order IS NULL OR p_order NOT IN ('asc','desc')
    OR p_status IS NOT NULL AND p_status NOT IN ('pending','verified','rejected','superseded')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 500000
    OR (p_from IS NOT NULL AND p_to IS NOT NULL
      AND (p_from>p_to OR p_to-p_from>interval '366 days'))
    THEN RAISE EXCEPTION 'Invalid identity metadata query' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
    SELECT d.id,d.user_id,d.document_type,d.verification_status,d.verification_method,
      d.uploaded_at,d.verified_at,d.rejection_reason,d.created_at
    FROM public.user_identity_documents d
    JOIN public.users u ON u.id=d.user_id
    WHERE u.role IN ('learner','tutor')
      AND (p_id IS NULL OR d.id=p_id)
      AND (p_status IS NULL OR d.verification_status=p_status)
      AND (p_from IS NULL OR d.created_at>=p_from)
      AND (p_to IS NULL OR d.created_at<=p_to)
    ORDER BY
      CASE WHEN p_order='asc' THEN d.created_at END ASC,
      CASE WHEN p_order='asc' THEN d.id END ASC,
      CASE WHEN p_order='desc' THEN d.created_at END DESC,
      CASE WHEN p_order='desc' THEN d.id END DESC
    LIMIT p_limit OFFSET p_offset;
END $$;
REVOKE ALL ON FUNCTION tnm_private.admin_identity_metadata(
  uuid,uuid,text,timestamptz,timestamptz,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.admin_identity_metadata(
  uuid,uuid,text,timestamptz,timestamptz,text,integer,integer) TO tnm_backend;

-- Grant only the non-KYC operational columns needed by Admin; no private document/storage/bank data.
GRANT SELECT(id,code,reporter_id,target_user_id,category,priority,status,assigned_admin_id,created_at,updated_at,
  resolved_at,description,resolution_action,resolution_note,request_id,lesson_id,review_id) ON public.issues TO tnm_backend;
GRANT SELECT(id,tutor_id,amount_minor,currency,status,requested_at,reviewed_at,processed_at) ON public.payout_requests TO tnm_backend;
GRANT SELECT(id,issue_id,appellant_id,reason,status,reviewed_at,created_at) ON public.appeals TO tnm_backend;
CREATE POLICY tnm_admin_reports_read ON public.issues FOR SELECT TO tnm_backend USING(tnm_private.admin_actor_ready());
CREATE POLICY tnm_admin_payouts_read ON public.payout_requests FOR SELECT TO tnm_backend USING(tnm_private.admin_actor_ready());
CREATE POLICY tnm_admin_appeals_read ON public.appeals FOR SELECT TO tnm_backend USING(tnm_private.admin_actor_ready());

CREATE FUNCTION tnm_private.admin_audit_history(p_actor uuid,p_entity text,p_id uuid,p_limit integer,p_offset integer)
RETURNS TABLE(id uuid,action varchar,created_at timestamptz,actor_user_id uuid,reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_entity IS NULL OR p_entity NOT IN ('all','users','tutor_profiles','user_identity_documents','issues')
    OR (p_entity<>'all' AND p_id IS NULL) OR p_limit IS NULL OR p_offset IS NULL OR p_limit NOT BETWEEN 1 AND 51
    OR p_offset NOT BETWEEN 0 AND 500000 THEN RAISE EXCEPTION 'Invalid history query' USING ERRCODE='22023'; END IF;
  IF p_entity='users' AND NOT EXISTS(SELECT 1 FROM public.users WHERE public.users.id=p_id AND role IN ('learner','tutor'))
    THEN RETURN; END IF;
  RETURN QUERY SELECT a.id,a.action,a.created_at,a.actor_user_id,a.metadata->>'reason'
    FROM public.audit_logs a WHERE ((a.entity_type=p_entity AND a.entity_id=p_id)
      OR (p_entity='all' AND a.entity_type IN ('users','tutor_profiles','user_identity_documents','issues')))
      AND (a.entity_type<>'users' OR EXISTS(SELECT 1 FROM public.users u WHERE u.id=a.entity_id AND u.role IN ('learner','tutor')))
      AND (a.entity_type<>'user_identity_documents' OR EXISTS(SELECT 1 FROM public.user_identity_documents d
        JOIN public.users u ON u.id=d.user_id WHERE d.id=a.entity_id AND u.role IN ('learner','tutor')))
    ORDER BY a.created_at DESC,a.id DESC LIMIT p_limit OFFSET p_offset;
END $$;

CREATE FUNCTION tnm_private.admin_review_tutor(p_actor uuid,p_id uuid,p_status text,p_reason text)
RETURNS TABLE(id uuid,moderation_status varchar)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_user uuid; v_identity text; v_state text;
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('approved','rejected') OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    THEN RAISE EXCEPTION 'Invalid review' USING ERRCODE='22023'; END IF;
  SELECT t.user_id INTO v_user FROM public.tutor_profiles t WHERE t.id=p_id;
  SELECT u.identity_verification_status INTO v_identity FROM public.users u WHERE u.id=v_user AND u.role='tutor' AND u.status='active' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT t.moderation_status INTO v_state FROM public.tutor_profiles t WHERE t.id=p_id AND t.user_id=v_user FOR UPDATE;
  IF v_state IS DISTINCT FROM 'pending' OR (p_status='approved' AND v_identity IS DISTINCT FROM 'verified') THEN RETURN; END IF;
  UPDATE public.tutor_profiles t SET moderation_status=p_status,
    approved_at=CASE WHEN p_status='approved' THEN clock_timestamp() ELSE NULL END,
    approved_by=CASE WHEN p_status='approved' THEN p_actor ELSE NULL END,
    rejected_at=CASE WHEN p_status='rejected' THEN clock_timestamp() ELSE NULL END,
    rejected_by=CASE WHEN p_status='rejected' THEN p_actor ELSE NULL END,
    rejection_reason=CASE WHEN p_status='rejected' THEN btrim(p_reason) ELSE NULL END,updated_at=clock_timestamp() WHERE t.id=p_id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data,metadata)
    VALUES(p_actor,'admin.tutor.review','tutor_profiles',p_id,jsonb_build_object('moderation_status',v_state),
      jsonb_build_object('moderation_status',p_status),jsonb_build_object('reason',btrim(p_reason)));
  RETURN QUERY SELECT t.id,t.moderation_status FROM public.tutor_profiles t WHERE t.id=p_id;
END $$;

CREATE FUNCTION tnm_private.admin_reject_identity(p_actor uuid,p_id uuid,p_reason text)
RETURNS TABLE(id uuid,verification_status varchar)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_user uuid; v_identity text; v_doc text;
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    THEN RAISE EXCEPTION 'Invalid review' USING ERRCODE='22023'; END IF;
  SELECT d.user_id INTO v_user FROM public.user_identity_documents d WHERE d.id=p_id;
  SELECT u.identity_verification_status INTO v_identity FROM public.users u
    WHERE u.id=v_user AND u.role IN ('learner','tutor') FOR UPDATE;
  IF v_identity IS DISTINCT FROM 'pending' THEN RETURN; END IF;
  SELECT d.verification_status INTO v_doc FROM public.user_identity_documents d WHERE d.id=p_id AND d.user_id=v_user FOR UPDATE;
  IF v_doc IS DISTINCT FROM 'pending' THEN RETURN; END IF;
  UPDATE public.user_identity_documents d SET verification_status='rejected',rejection_reason=btrim(p_reason),updated_at=clock_timestamp() WHERE d.id=p_id;
  UPDATE public.users SET identity_verification_status='rejected',updated_at=clock_timestamp() WHERE public.users.id=v_user;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data,metadata)
    VALUES(p_actor,'admin.identity.reject','user_identity_documents',p_id,jsonb_build_object('verification_status','pending'),
      jsonb_build_object('verification_status','rejected'),jsonb_build_object('reason',btrim(p_reason)));
  RETURN QUERY SELECT d.id,d.verification_status FROM public.user_identity_documents d WHERE d.id=p_id;
END $$;

CREATE FUNCTION tnm_private.admin_update_report(p_actor uuid,p_id uuid,p_expected text,p_status text,p_reason text,p_assignee uuid)
RETURNS TABLE(id uuid,status varchar)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_state text;
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_expected IS NULL OR p_expected NOT IN ('new','in_progress') OR p_status IS NULL OR p_status NOT IN ('in_progress','resolved','dismissed')
    OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    THEN RAISE EXCEPTION 'Invalid report transition' USING ERRCODE='22023'; END IF;
  IF p_assignee IS NOT NULL THEN
    PERFORM 1 FROM public.users WHERE public.users.id=p_assignee AND role='admin' AND public.users.status='active' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Assignee must be active Admin' USING ERRCODE='22023'; END IF;
  END IF;
  SELECT i.status INTO v_state FROM public.issues i WHERE i.id=p_id FOR UPDATE;
  IF v_state IS DISTINCT FROM p_expected THEN RETURN; END IF;
  UPDATE public.issues i SET status=p_status,assigned_admin_id=COALESCE(p_assignee,p_actor),
    resolution_note=CASE WHEN p_status IN ('resolved','dismissed') THEN btrim(p_reason) ELSE NULL END,
    resolved_at=CASE WHEN p_status IN ('resolved','dismissed') THEN clock_timestamp() ELSE NULL END,
    resolved_by=CASE WHEN p_status IN ('resolved','dismissed') THEN p_actor ELSE NULL END,updated_at=clock_timestamp() WHERE i.id=p_id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data,metadata)
    VALUES(p_actor,'admin.report.status','issues',p_id,jsonb_build_object('status',v_state),jsonb_build_object('status',p_status),
      jsonb_build_object('reason',btrim(p_reason),'assigned_admin_id',COALESCE(p_assignee,p_actor)));
  RETURN QUERY SELECT i.id,i.status FROM public.issues i WHERE i.id=p_id;
END $$;

REVOKE ALL ON FUNCTION tnm_private.admin_audit_history(uuid,text,uuid,integer,integer),
  tnm_private.admin_review_tutor(uuid,uuid,text,text),tnm_private.admin_reject_identity(uuid,uuid,text),
  tnm_private.admin_update_report(uuid,uuid,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.admin_audit_history(uuid,text,uuid,integer,integer),
  tnm_private.admin_review_tutor(uuid,uuid,text,text),tnm_private.admin_reject_identity(uuid,uuid,text),
  tnm_private.admin_update_report(uuid,uuid,text,text,text,uuid) TO tnm_backend;
COMMIT;