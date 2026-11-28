CREATE TABLE tnm_private.class_settlement_worker_retries (
  request_id uuid PRIMARY KEY REFERENCES tnm_private.class_financial_closeouts(request_id) ON DELETE RESTRICT,
  failure_count integer NOT NULL CHECK (failure_count BETWEEN 1 AND 5),
  retry_at timestamptz,
  reconciliation_required boolean NOT NULL DEFAULT false,
  last_sqlstate text NOT NULL CHECK (last_sqlstate ~ '^[A-Z0-9]{5}$'),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((retry_at IS NULL)=reconciliation_required)
);
ALTER TABLE tnm_private.class_settlement_worker_retries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_settlement_worker_retries
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.try_settle_next_sandbox_class(p_after uuid)
RETURNS TABLE(request_id uuid, posted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  v_request uuid;
  v_posted boolean;
  v_failures integer;
  v_error text;
  v_observed timestamptz := clock_timestamp();
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT c.request_id INTO v_request FROM tnm_private.class_financial_closeouts c
  LEFT JOIN tnm_private.class_settlement_worker_retries retry ON retry.request_id=c.request_id
  WHERE (p_after IS NULL OR c.request_id>p_after) AND c.closed_at<v_observed-interval '24 hours'
    AND (retry.request_id IS NULL OR (NOT retry.reconciliation_required AND retry.retry_at<=v_observed))
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s WHERE s.request_id=c.request_id)
  ORDER BY c.request_id LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;

  -- Other runtime instances can advance their scan without consuming a second attempt.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('class_settlement_worker:'||v_request::text,0)) THEN
    RETURN QUERY SELECT v_request,false;
    RETURN;
  END IF;
  SELECT retry.failure_count INTO v_failures FROM tnm_private.class_settlement_worker_retries retry
  WHERE retry.request_id=v_request AND (retry.reconciliation_required OR retry.retry_at>clock_timestamp());
  IF FOUND THEN RETURN QUERY SELECT v_request,false; RETURN; END IF;

  BEGIN
    v_posted:=tnm_private.class_settlement_post_clean(v_request) IS NOT NULL;
    IF v_posted THEN
      DELETE FROM tnm_private.class_settlement_worker_retries retry WHERE retry.request_id=v_request;
    END IF;
  EXCEPTION WHEN SQLSTATE 'TF006' OR serialization_failure OR deadlock_detected OR lock_not_available THEN
    v_error:=SQLSTATE;
    v_posted:=false;
  END;
  IF v_error IS NOT NULL THEN
    SELECT coalesce((
      SELECT retry.failure_count FROM tnm_private.class_settlement_worker_retries retry
      WHERE retry.request_id=v_request
    ),0)+1 INTO v_failures;
    v_observed:=clock_timestamp();
    INSERT INTO tnm_private.class_settlement_worker_retries AS retry
      (request_id,failure_count,retry_at,reconciliation_required,last_sqlstate,updated_at)
    VALUES(v_request,v_failures,CASE WHEN v_error<>'TF006' AND v_failures<5 THEN
      v_observed+(ARRAY[interval '1 minute',interval '5 minutes',interval '15 minutes',interval '30 minutes'])[v_failures]
      END,v_error='TF006' OR v_failures=5,v_error,v_observed)
    ON CONFLICT ON CONSTRAINT class_settlement_worker_retries_pkey DO UPDATE SET
      failure_count=EXCLUDED.failure_count,retry_at=EXCLUDED.retry_at,
      reconciliation_required=EXCLUDED.reconciliation_required,last_sqlstate=EXCLUDED.last_sqlstate,updated_at=EXCLUDED.updated_at;
    IF v_error='TF006' OR v_failures=5 THEN
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(NULL,'class.settlement.reconciliation_required','tutoring_requests',v_request,
        jsonb_build_object('failureCount',v_failures,'databaseCode',v_error));
      INSERT INTO public.notifications(recipient_id,type,title,body)
      SELECT u.id,'class_settlement_reconciliation','Lớp học cần đối soát',
        'Một quyết toán lớp học đang chờ Admin đối soát. Xem danh sách trong mục tài chính.'
      FROM public.users u WHERE u.role='admin' AND u.status='active';
    END IF;
  END IF;
  RETURN QUERY SELECT v_request,v_posted;
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.try_settle_next_sandbox_class(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.try_settle_next_sandbox_class(uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.admin_class_settlement_reconciliation(
  p_actor uuid,p_session uuid,p_from timestamptz,p_to timestamptz,p_order text,p_limit integer,p_offset integer
) RETURNS TABLE(request_id uuid,failure_count integer,updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR NOT EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) a JOIN public.users u ON u.id=a.account_id
    WHERE a.account_id=p_actor AND u.role='admin' AND u.status='active'
      AND a.role='admin' AND a.expires_at>clock_timestamp()
  ) THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 499950
    OR p_order IS NULL OR p_order NOT IN ('asc','desc') THEN
    RAISE EXCEPTION 'Invalid reconciliation filters' USING ERRCODE='22023';
  END IF;
  RETURN QUERY SELECT r.request_id,r.failure_count,r.updated_at
  FROM tnm_private.class_settlement_worker_retries r
  WHERE r.reconciliation_required AND (p_from IS NULL OR r.updated_at>=p_from)
    AND (p_to IS NULL OR r.updated_at<=p_to)
  ORDER BY CASE WHEN p_order='asc' THEN r.updated_at END ASC,
    CASE WHEN p_order='desc' THEN r.updated_at END DESC,r.request_id
  LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.admin_class_settlement_reconciliation(uuid,uuid,timestamptz,timestamptz,text,integer,integer)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.admin_class_settlement_reconciliation(uuid,uuid,timestamptz,timestamptz,text,integer,integer) TO tnm_backend;
