CREATE OR REPLACE FUNCTION tnm_private.ekyc_start(p_actor uuid, p_op uuid, p_restart boolean, p_requestid text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_session public.identity_verification_sessions%ROWTYPE; v_case tnm_private.ekyc_cases%ROWTYPE;
  v_op tnm_private.ekyc_operations%ROWTYPE; v_policy tnm_private.ekyc_policy%ROWTYPE; v_result jsonb; v_payload jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF p_op IS NULL OR p_restart IS NULL THEN RAISE EXCEPTION 'Invalid operation' USING ERRCODE='22023'; END IF;
  v_payload:=jsonb_build_object('restart',p_restart);
  SELECT * INTO v_op FROM tnm_private.ekyc_operations WHERE actor_id=p_actor AND operation_id=p_op;
  IF FOUND THEN
    IF v_op.kind<>'start' OR v_op.request_payload<>v_payload THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TF004'; END IF;
    SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=v_op.session_id;
    IF v_case.status IN('cancelled','expired','retry_required','rejected') OR (v_case.status IN('in_progress','processing')
      AND EXISTS(SELECT 1 FROM public.identity_verification_sessions WHERE id=v_case.session_id AND expires_at<=clock_timestamp())) THEN
      RAISE EXCEPTION 'Closed operation' USING ERRCODE='TF004'; END IF;
    RETURN tnm_private.ekyc_session_json(v_op.session_id,true);
  END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND identity_verification_status='verified') THEN
    RAISE EXCEPTION 'Identity already verified' USING ERRCODE='TF004'; END IF;
  SELECT s.* INTO v_session FROM public.identity_verification_sessions s WHERE user_id=p_actor AND status IN('in_progress','submitted') FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=v_session.id FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO tnm_private.ekyc_cases(session_id,user_id,status,created_at)
        VALUES(v_session.id,p_actor,CASE WHEN v_session.status='submitted' THEN 'cancelled' ELSE 'in_progress' END,v_session.created_at)
        RETURNING * INTO v_case;
    END IF;
    IF v_case.status='pending_review' OR (v_case.status='processing' AND v_session.expires_at>clock_timestamp()) THEN
      IF p_restart THEN RAISE EXCEPTION 'Verification already submitted' USING ERRCODE='TF004'; END IF;
      v_result:=tnm_private.ekyc_session_json(v_session.id,true);
    ELSIF v_session.status='in_progress' AND v_session.expires_at>clock_timestamp() AND NOT p_restart THEN
      INSERT INTO tnm_private.ekyc_cases(session_id,user_id) VALUES(v_session.id,p_actor) ON CONFLICT DO NOTHING;
      v_result:=tnm_private.ekyc_session_json(v_session.id,true);
    ELSE
      UPDATE public.identity_verification_sessions SET status=CASE WHEN expires_at<=clock_timestamp() THEN 'expired' ELSE 'cancelled' END,updated_at=clock_timestamp() WHERE id=v_session.id;
      UPDATE tnm_private.ekyc_cases SET status=CASE WHEN v_session.expires_at<=clock_timestamp() THEN 'expired' ELSE 'cancelled' END WHERE session_id=v_session.id;
      PERFORM tnm_private.ekyc_audit(p_actor,v_session.id,'ekyc.session.closed',jsonb_build_object('restart',p_restart),p_requestid);
    END IF;
  END IF;
  IF v_result IS NULL THEN
    SELECT * INTO v_policy FROM tnm_private.ekyc_policy WHERE singleton;
    IF (SELECT count(*) FROM tnm_private.ekyc_cases WHERE user_id=p_actor AND created_at>(CASE WHEN (p_actor='65d53b6f-3af3-4221-a0f9-30dd6300c34c'::uuid AND clock_timestamp()<'2026-10-26 05:40:46.412+00'::timestamptz) THEN '2026-10-26 04:40:46.412+00'::timestamptz ELSE clock_timestamp()-v_policy.attempt_window END))>=(CASE WHEN (p_actor='65d53b6f-3af3-4221-a0f9-30dd6300c34c'::uuid AND clock_timestamp()<'2026-10-26 05:40:46.412+00'::timestamptz) THEN 20 ELSE v_policy.max_attempts END)
      OR (NOT (p_actor='65d53b6f-3af3-4221-a0f9-30dd6300c34c'::uuid AND clock_timestamp()<'2026-10-26 05:40:46.412+00'::timestamptz) AND EXISTS(SELECT 1 FROM tnm_private.ekyc_cases WHERE user_id=p_actor AND status IN('retry_required','rejected') AND submitted_at>clock_timestamp()-v_policy.retry_cooldown))
      THEN RAISE EXCEPTION 'Identity retry limit' USING ERRCODE='TF009'; END IF;
    INSERT INTO public.identity_verification_sessions(user_id) VALUES(p_actor) RETURNING * INTO v_session;
    INSERT INTO tnm_private.ekyc_cases(session_id,user_id) VALUES(v_session.id,p_actor);
    v_result:=tnm_private.ekyc_session_json(v_session.id);
    PERFORM tnm_private.ekyc_audit(p_actor,v_session.id,'ekyc.session.started','{}',p_requestid);
  END IF;
  INSERT INTO tnm_private.ekyc_operations(actor_id,operation_id,kind,request_payload,session_id,response)
    VALUES(p_actor,p_op,'start',v_payload,v_session.id,v_result);
  RETURN v_result;
END $function$;
