-- Prepared source migration; no provider calls or production writes occur here.
BEGIN;
CREATE TABLE tnm_private.ekyc_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  auto_threshold numeric NOT NULL DEFAULT 90,
  manual_threshold numeric NOT NULL DEFAULT 75,
  max_attempts integer NOT NULL DEFAULT 3 CHECK(max_attempts>0),
  attempt_window interval NOT NULL DEFAULT interval '24 hours' CHECK(attempt_window>interval '0'),
  retry_cooldown interval NOT NULL DEFAULT interval '1 hour' CHECK(retry_cooldown>interval '0'),
  review_lease interval NOT NULL DEFAULT interval '15 minutes' CHECK(review_lease>interval '0'),
  processing_lease interval NOT NULL DEFAULT interval '5 minutes' CHECK(processing_lease>interval '0'),
  evidence_retention interval NOT NULL DEFAULT interval '30 days' CHECK(evidence_retention>interval '0'),
  CHECK(0<=manual_threshold AND manual_threshold<auto_threshold AND auto_threshold<=100)
);
INSERT INTO tnm_private.ekyc_policy(singleton) VALUES(true);
CREATE TABLE tnm_private.ekyc_cases (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK(status IN('in_progress','processing','pending_review','verified','retry_required','rejected','cancelled','expired')),
  document_intent_at timestamptz,
  face_intent_at timestamptz,
  document_completed boolean NOT NULL DEFAULT false,
  face_completed boolean NOT NULL DEFAULT false,
  processing_token uuid,
  processing_until timestamptz,
  document_id uuid UNIQUE REFERENCES public.user_identity_documents(id) ON DELETE RESTRICT,
  similarity numeric CHECK(similarity BETWEEN 0 AND 100),
  checks jsonb,
  evidence_digest text UNIQUE CHECK(evidence_digest ~ '^[a-f0-9]{64}$'),
  policy_version integer,
  auto_threshold numeric,
  manual_threshold numeric,
  submitted_at timestamptz,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(session_id,user_id) REFERENCES public.identity_verification_sessions(id,user_id) ON DELETE RESTRICT,
  CHECK((processing_token IS NULL)=(processing_until IS NULL)),
  CHECK(status NOT IN('pending_review','verified','retry_required','rejected') OR
    (document_completed AND face_completed AND document_id IS NOT NULL AND similarity IS NOT NULL
      AND checks IS NOT NULL AND evidence_digest IS NOT NULL AND policy_version IS NOT NULL
      AND auto_threshold IS NOT NULL AND manual_threshold IS NOT NULL AND submitted_at IS NOT NULL AND result IS NOT NULL))
);
CREATE INDEX ekyc_pending_queue ON tnm_private.ekyc_cases(submitted_at,session_id) WHERE status='pending_review';
CREATE INDEX ekyc_case_attempts ON tnm_private.ekyc_cases(user_id,created_at DESC);
CREATE TABLE tnm_private.identity_regula_transactions (
  transaction_id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES tnm_private.ekyc_cases(session_id) ON DELETE RESTRICT,
  phase text NOT NULL CHECK(phase IN('document','face')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(session_id,phase)
);
CREATE TABLE tnm_private.ekyc_review_evidence (
  session_id uuid NOT NULL REFERENCES tnm_private.ekyc_cases(session_id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK(kind IN('document_front','nfc_portrait','liveness_selfie')),
  storage_key text NOT NULL UNIQUE CHECK(length(storage_key) BETWEEN 1 AND 512 AND storage_key !~ '(^/|\.\.|://|[[:space:]])'),
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text NOT NULL CHECK(mime_type IN('image/jpeg','image/png')),
  size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 8388608),
  key_version integer NOT NULL CHECK(key_version>0),
  retention_until timestamptz NOT NULL,
  purged_at timestamptz CHECK(purged_at IS NULL OR purged_at>=retention_until),
  PRIMARY KEY(session_id,kind),
  CHECK(storage_key=session_id::text||'/'||kind||'-'||sha256||'.bin')
);
CREATE INDEX ekyc_evidence_retention_due ON tnm_private.ekyc_review_evidence(retention_until,session_id,kind) WHERE purged_at IS NULL;
CREATE TABLE tnm_private.ekyc_review_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES tnm_private.ekyc_cases(session_id) ON DELETE RESTRICT,
  admin_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  closed_at timestamptz,
  close_reason text CHECK(close_reason IN('expired','approved','rejected')),
  CHECK(expires_at>assigned_at),CHECK((closed_at IS NULL)=(close_reason IS NULL))
);
CREATE UNIQUE INDEX ekyc_one_active_assignment_case ON tnm_private.ekyc_review_assignments(session_id) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX ekyc_one_active_assignment_admin ON tnm_private.ekyc_review_assignments(admin_id) WHERE closed_at IS NULL;
CREATE TABLE tnm_private.ekyc_evidence_seen (
  assignment_id uuid NOT NULL REFERENCES tnm_private.ekyc_review_assignments(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK(kind IN('document_front','nfc_portrait','liveness_selfie')),
  seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(assignment_id,kind)
);
CREATE TABLE tnm_private.ekyc_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES tnm_private.ekyc_cases(session_id) ON DELETE RESTRICT,
  assignment_id uuid UNIQUE REFERENCES tnm_private.ekyc_review_assignments(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK(decision IN('AUTO_APPROVED','MANUAL_REVIEW_REQUIRED','RETRY_REQUIRED','MANUAL_APPROVED','MANUAL_REJECTED')),
  reason text,similarity numeric NOT NULL CHECK(similarity BETWEEN 0 AND 100),
  evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(assignment_id IS NULL OR length(btrim(reason))>=10)
);
CREATE UNIQUE INDEX ekyc_one_provider_decision ON tnm_private.ekyc_decisions(session_id) WHERE assignment_id IS NULL;
CREATE TABLE tnm_private.ekyc_operations (
  actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('start','claim','decide')),
  request_payload jsonb NOT NULL,
  session_id uuid REFERENCES tnm_private.ekyc_cases(session_id) ON DELETE RESTRICT,
  assignment_id uuid REFERENCES tnm_private.ekyc_review_assignments(id) ON DELETE RESTRICT,
  response jsonb,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,operation_id)
);
CREATE FUNCTION tnm_private.ekyc_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  -- Retention may mark a deleted object once; its original proof metadata never changes.
  IF TG_OP='UPDATE' AND TG_TABLE_SCHEMA='tnm_private' AND TG_TABLE_NAME='ekyc_review_evidence' THEN
    IF OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL AND OLD.retention_until<=clock_timestamp()
      AND (to_jsonb(NEW)-'purged_at')=(to_jsonb(OLD)-'purged_at') THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Immutable eKYC record' USING ERRCODE='TF004';
END $$;
CREATE TRIGGER ekyc_decisions_immutable BEFORE UPDATE OR DELETE ON tnm_private.ekyc_decisions FOR EACH ROW EXECUTE FUNCTION tnm_private.ekyc_immutable();
CREATE TRIGGER ekyc_evidence_immutable BEFORE UPDATE OR DELETE ON tnm_private.ekyc_review_evidence FOR EACH ROW EXECUTE FUNCTION tnm_private.ekyc_immutable();
CREATE TRIGGER ekyc_bindings_immutable BEFORE UPDATE OR DELETE ON tnm_private.identity_regula_transactions FOR EACH ROW EXECUTE FUNCTION tnm_private.ekyc_immutable();
CREATE TRIGGER ekyc_seen_immutable BEFORE UPDATE OR DELETE ON tnm_private.ekyc_evidence_seen FOR EACH ROW EXECUTE FUNCTION tnm_private.ekyc_immutable();
CREATE TRIGGER ekyc_operations_immutable BEFORE UPDATE OR DELETE ON tnm_private.ekyc_operations FOR EACH ROW EXECUTE FUNCTION tnm_private.ekyc_immutable();

-- The API authenticates the JWT and sets actor context transaction-locally.
CREATE FUNCTION tnm_private.ekyc_actor(p_actor uuid,p_admin boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Identity actor mismatch' USING ERRCODE='TF002'; END IF;
  PERFORM 1 FROM public.users WHERE id=p_actor AND status='active'
    AND ((p_admin AND role='admin') OR (NOT p_admin AND role IN('learner','tutor'))) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Identity role forbidden' USING ERRCODE='TF002'; END IF;
END $$;
CREATE FUNCTION tnm_private.ekyc_audit(p_actor uuid,p_session uuid,p_action text,p_data jsonb,p_request text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    SELECT p_actor,p_action,'identity_verification_sessions',p_session,
      jsonb_build_object('actor_role',CASE WHEN p_actor IS NULL THEN 'system' ELSE (SELECT role FROM public.users WHERE id=p_actor) END,
        'target_user_id',c.user_id,'verification_id',p_session,'request_id',left(p_request,200))||coalesce(p_data,'{}'::jsonb)
    FROM tnm_private.ekyc_cases c WHERE c.session_id=p_session;
END $$;
CREATE FUNCTION tnm_private.ekyc_session_json(p_session uuid,p_resumed boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('verificationId',s.id,'provider',s.provider,'status',CASE WHEN c.status IN('in_progress','processing') AND s.expires_at<=clock_timestamp() THEN 'expired' ELSE c.status END,
    'currentStep',s.current_step,'expiresAt',s.expires_at,'resumed',p_resumed,
    'documentCompleted',c.document_completed,'faceCompleted',c.face_completed,
    'docTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase='document'),
    'faceTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase='face'))
  FROM public.identity_verification_sessions s JOIN tnm_private.ekyc_cases c ON c.session_id=s.id WHERE s.id=p_session
$$;
CREATE FUNCTION tnm_private.ekyc_start(p_actor uuid,p_op uuid,p_restart boolean,p_requestid text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
    IF (SELECT count(*) FROM tnm_private.ekyc_cases WHERE user_id=p_actor AND created_at>clock_timestamp()-v_policy.attempt_window)>=v_policy.max_attempts
      OR EXISTS(SELECT 1 FROM tnm_private.ekyc_cases WHERE user_id=p_actor AND status IN('retry_required','rejected') AND submitted_at>clock_timestamp()-v_policy.retry_cooldown)
      THEN RAISE EXCEPTION 'Identity retry limit' USING ERRCODE='TF009'; END IF;
    INSERT INTO public.identity_verification_sessions(user_id) VALUES(p_actor) RETURNING * INTO v_session;
    INSERT INTO tnm_private.ekyc_cases(session_id,user_id) VALUES(v_session.id,p_actor);
    v_result:=tnm_private.ekyc_session_json(v_session.id);
    PERFORM tnm_private.ekyc_audit(p_actor,v_session.id,'ekyc.session.started','{}',p_requestid);
  END IF;
  INSERT INTO tnm_private.ekyc_operations(actor_id,operation_id,kind,request_payload,session_id,response)
    VALUES(p_actor,p_op,'start',v_payload,v_session.id,v_result);
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_status(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_session uuid; v_result jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  SELECT id INTO v_session FROM public.identity_verification_sessions WHERE user_id=p_actor ORDER BY created_at DESC,id DESC LIMIT 1;
  SELECT jsonb_build_object('status',identity_verification_status,'verifiedAt',identity_verified_at,
    'verificationStatus',coalesce((SELECT CASE WHEN c.status IN('in_progress','processing') AND s.expires_at<=clock_timestamp() THEN 'expired' ELSE c.status END
      FROM tnm_private.ekyc_cases c JOIN public.identity_verification_sessions s ON s.id=c.session_id WHERE c.session_id=v_session),'not_started'),
    'session',tnm_private.ekyc_session_json(v_session,true)) INTO v_result FROM public.users WHERE id=p_actor;
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_challenge(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  SELECT jsonb_build_object('verificationId',s.id,'challengeNonce',s.challenge_nonce,'expiresAt',s.expires_at) INTO v_result
    FROM public.identity_verification_sessions s JOIN tnm_private.ekyc_cases c ON c.session_id=s.id
    WHERE s.user_id=p_actor AND c.status='in_progress' AND s.expires_at>clock_timestamp();
  IF v_result IS NULL THEN RAISE EXCEPTION 'No active capture' USING ERRCODE='TF004'; END IF;
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_capture_start(p_actor uuid,p_session uuid,p_phase text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_case tnm_private.ekyc_cases%ROWTYPE;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF p_phase IS NULL OR p_phase NOT IN('document','face') THEN RAISE EXCEPTION 'Invalid capture phase' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  IF v_case.status<>'in_progress' OR NOT EXISTS(SELECT 1 FROM public.identity_verification_sessions WHERE id=p_session AND expires_at>clock_timestamp()) THEN
    RAISE EXCEPTION 'Capture not active' USING ERRCODE='TF004'; END IF;
  IF p_phase='face' AND NOT v_case.document_completed THEN RAISE EXCEPTION 'Document completion required' USING ERRCODE='TF004'; END IF;
  UPDATE tnm_private.ekyc_cases SET document_intent_at=CASE WHEN p_phase='document' THEN coalesce(document_intent_at,clock_timestamp()) ELSE document_intent_at END,
    face_intent_at=CASE WHEN p_phase='face' THEN coalesce(face_intent_at,clock_timestamp()) ELSE face_intent_at END WHERE session_id=p_session;
  RETURN tnm_private.ekyc_challenge(p_actor);
END $$;
CREATE FUNCTION tnm_private.ekyc_bind_transaction(p_actor uuid,p_session uuid,p_phase text,p_transaction uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_case tnm_private.ekyc_cases%ROWTYPE; v_existing uuid;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF p_transaction IS NULL OR p_phase IS NULL OR p_phase NOT IN('document','face') THEN RAISE EXCEPTION 'Invalid transaction' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  IF v_case.status<>'in_progress' OR NOT EXISTS(SELECT 1 FROM public.identity_verification_sessions WHERE id=p_session AND expires_at>clock_timestamp())
    OR (p_phase='document' AND v_case.document_intent_at IS NULL) OR (p_phase='face' AND v_case.face_intent_at IS NULL) THEN
    RAISE EXCEPTION 'Capture intent required' USING ERRCODE='TF004'; END IF;
  SELECT transaction_id INTO v_existing FROM tnm_private.identity_regula_transactions WHERE session_id=p_session AND phase=p_phase;
  IF FOUND AND v_existing<>p_transaction THEN RAISE EXCEPTION 'Transaction replacement forbidden' USING ERRCODE='TF004'; END IF;
  BEGIN
    INSERT INTO tnm_private.identity_regula_transactions(transaction_id,session_id,phase) VALUES(p_transaction,p_session,p_phase) ON CONFLICT(session_id,phase) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Transaction replay' USING ERRCODE='TF004'; END;
  RETURN tnm_private.ekyc_challenge(p_actor);
END $$;
CREATE FUNCTION tnm_private.ekyc_capture_read(p_actor uuid,p_session uuid,p_phase text,p_transaction uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF p_phase IS NULL OR p_phase NOT IN('document','face') OR p_transaction IS NULL THEN RAISE EXCEPTION 'Invalid capture' USING ERRCODE='22023'; END IF;
  SELECT jsonb_build_object('challengeNonce',s.challenge_nonce,'expiresAt',s.expires_at,
    'docTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase='document'),
    'faceTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase='face')) INTO v_result
    FROM public.identity_verification_sessions s JOIN tnm_private.ekyc_cases c ON c.session_id=s.id
    WHERE s.id=p_session AND s.user_id=p_actor AND c.status='in_progress' AND s.expires_at>clock_timestamp()
      AND CASE p_phase WHEN 'document' THEN c.document_intent_at IS NOT NULL ELSE c.face_intent_at IS NOT NULL AND c.document_completed END
      AND NOT EXISTS(SELECT 1 FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase=p_phase AND transaction_id<>p_transaction)
      AND NOT EXISTS(SELECT 1 FROM tnm_private.identity_regula_transactions WHERE transaction_id=p_transaction AND (session_id<>s.id OR phase<>p_phase)) FOR SHARE OF c;
  IF v_result IS NULL THEN RAISE EXCEPTION 'Bound capture unavailable' USING ERRCODE='TF004'; END IF;
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_capture_complete(p_actor uuid,p_session uuid,p_phase text,p_transaction uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  PERFORM 1 FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  PERFORM tnm_private.ekyc_capture_read(p_actor,p_session,p_phase,p_transaction);
  IF NOT EXISTS(SELECT 1 FROM tnm_private.identity_regula_transactions WHERE session_id=p_session AND phase=p_phase AND transaction_id=p_transaction) THEN
    RAISE EXCEPTION 'Capture binding required' USING ERRCODE='TF004'; END IF;
  UPDATE tnm_private.ekyc_cases SET document_completed=document_completed OR p_phase='document',face_completed=face_completed OR p_phase='face' WHERE session_id=p_session;
  UPDATE public.identity_verification_sessions SET current_step=CASE WHEN p_phase='document' THEN 'face' ELSE 'finish' END,updated_at=clock_timestamp() WHERE id=p_session;
  RETURN tnm_private.ekyc_session_json(p_session,true);
END $$;
CREATE FUNCTION tnm_private.ekyc_submission_begin(p_actor uuid,p_session uuid,p_document uuid,p_face uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_case tnm_private.ekyc_cases%ROWTYPE; v_session public.identity_verification_sessions%ROWTYPE; v_policy tnm_private.ekyc_policy%ROWTYPE; v_token uuid;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.identity_regula_transactions WHERE session_id=p_session AND phase='document' AND transaction_id=p_document)
    OR NOT EXISTS(SELECT 1 FROM tnm_private.identity_regula_transactions WHERE session_id=p_session AND phase='face' AND transaction_id=p_face) THEN
    RAISE EXCEPTION 'Provider transaction binding mismatch' USING ERRCODE='TF004'; END IF;
  IF v_case.result IS NOT NULL THEN RETURN jsonb_build_object('result',v_case.result); END IF;
  SELECT * INTO v_session FROM public.identity_verification_sessions WHERE id=p_session FOR UPDATE;
  IF v_session.expires_at<=clock_timestamp() OR NOT v_case.document_completed OR NOT v_case.face_completed OR v_case.status NOT IN('in_progress','processing')
    OR (v_case.status='processing' AND v_case.processing_until>clock_timestamp()) THEN RAISE EXCEPTION 'Verification unavailable' USING ERRCODE='TF004'; END IF;
  SELECT * INTO v_policy FROM tnm_private.ekyc_policy WHERE singleton;
  v_token:=gen_random_uuid();
  UPDATE tnm_private.ekyc_cases SET status='processing',processing_token=v_token,processing_until=clock_timestamp()+v_policy.processing_lease WHERE session_id=p_session;
  RETURN jsonb_build_object('verificationId',p_session,'userId',p_actor,'challengeNonce',v_session.challenge_nonce,'expiresAt',v_session.expires_at,
    'leaseToken',v_token,'policy',jsonb_build_object('autoApproveThreshold',v_policy.auto_threshold,'manualReviewThreshold',v_policy.manual_threshold,'version',v_policy.version));
END $$;
CREATE FUNCTION tnm_private.ekyc_submission_release(p_actor uuid,p_session uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  UPDATE tnm_private.ekyc_cases SET status='in_progress',processing_token=NULL,processing_until=NULL
    WHERE session_id=p_session AND user_id=p_actor AND status='processing' AND processing_token=p_lease;
END $$;
CREATE FUNCTION tnm_private.ekyc_finalize(p_actor uuid,p_session uuid,p_lease uuid,p_payload jsonb,p_requestid text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_case tnm_private.ekyc_cases%ROWTYPE; v_policy tnm_private.ekyc_policy%ROWTYPE; v_score numeric; v_decision text;
  v_status text; v_doc jsonb; v_evidence jsonb; v_document uuid; v_result jsonb; v_retention timestamptz;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  IF v_case.result IS NOT NULL THEN RETURN v_case.result; END IF;
  IF v_case.status<>'processing' OR v_case.processing_token IS DISTINCT FROM p_lease OR v_case.processing_until<=clock_timestamp()
    OR NOT EXISTS(SELECT 1 FROM public.identity_verification_sessions WHERE id=p_session AND expires_at>clock_timestamp()) THEN
    RAISE EXCEPTION 'Finalization lease invalid' USING ERRCODE='TF004'; END IF;
  SELECT * INTO v_policy FROM tnm_private.ekyc_policy WHERE singleton FOR SHARE;
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'similarityPercent') IS DISTINCT FROM 'number'
    OR (p_payload->>'policyVersion')::integer IS DISTINCT FROM v_policy.version
    OR p_payload->'checks' IS DISTINCT FROM '{"documentAuthenticity":true,"nfc":true,"documentDataConsistency":true,"liveness":true,"binding":true,"ownership":true,"noReplay":true}'::jsonb
    OR coalesce(p_payload->>'evidenceDigest','') !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Untrusted verification evidence' USING ERRCODE='22023'; END IF;
  v_score:=(p_payload->>'similarityPercent')::numeric;
  IF v_score NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'Invalid similarity' USING ERRCODE='22023'; END IF;
  v_decision:=CASE WHEN v_score>=v_policy.auto_threshold THEN 'AUTO_APPROVED' WHEN v_score>=v_policy.manual_threshold THEN 'MANUAL_REVIEW_REQUIRED' ELSE 'RETRY_REQUIRED' END;
  IF p_payload->>'decision' IS DISTINCT FROM v_decision THEN RAISE EXCEPTION 'Decision policy mismatch' USING ERRCODE='TF004'; END IF;
  IF NOT v_case.document_completed OR NOT v_case.face_completed OR (SELECT count(*) FROM tnm_private.identity_regula_transactions WHERE session_id=p_session)<>2 THEN
    RAISE EXCEPTION 'Incomplete transaction binding' USING ERRCODE='TF004'; END IF;
  v_doc:=p_payload->'document';
  IF jsonb_typeof(v_doc) IS DISTINCT FROM 'object' OR coalesce(v_doc->>'numberCiphertextHex','') !~ '^[a-f0-9]{58,}$'
    OR length(v_doc->>'numberCiphertextHex')%2<>0 OR coalesce(v_doc->>'numberHashHex','') !~ '^[a-f0-9]{64}$'
    OR coalesce(v_doc->>'numberLast4','') !~ '^[0-9]{4}$' OR coalesce((v_doc->>'keyVersion')::integer,0)<1
    OR length(btrim(coalesce(v_doc->>'legalName',''))) NOT BETWEEN 1 AND 180
    OR (v_doc->>'dateOfBirth')::date IS NULL OR (v_doc->>'dateOfBirth')::date>=current_date
    OR jsonb_typeof(p_payload->'evidence') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'evidence')<>3 THEN
    RAISE EXCEPTION 'Encrypted document provisioning required' USING ERRCODE='22023'; END IF;
  FOR v_evidence IN SELECT value FROM jsonb_array_elements(p_payload->'evidence') LOOP
    v_retention:=(v_evidence->>'retentionUntil')::timestamptz;
    IF v_retention IS NULL OR v_retention<=clock_timestamp() OR v_retention>clock_timestamp()+v_policy.evidence_retention THEN
      RAISE EXCEPTION 'Evidence retention invalid' USING ERRCODE='22023'; END IF;
    INSERT INTO tnm_private.ekyc_review_evidence(session_id,kind,storage_key,sha256,mime_type,size_bytes,key_version,retention_until)
      VALUES(p_session,v_evidence->>'kind',v_evidence->>'storageKey',v_evidence->>'sha256',v_evidence->>'mimeType',
        (v_evidence->>'sizeBytes')::bigint,(v_evidence->>'keyVersion')::integer,v_retention);
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.ekyc_review_evidence WHERE session_id=p_session AND kind='document_front'
    AND storage_key=v_doc->>'storageKey' AND sha256=v_doc->>'sha256' AND mime_type=v_doc->>'mimeType'
    AND size_bytes=(v_doc->>'sizeBytes')::bigint AND key_version=(v_doc->>'keyVersion')::integer) THEN RAISE EXCEPTION 'Document evidence mismatch' USING ERRCODE='22023'; END IF;
  -- Existing fingerprint ownership, encrypted-document and verified-user triggers stay intact.
  UPDATE public.user_identity_documents SET verification_status='superseded',updated_at=clock_timestamp() WHERE user_id=p_actor AND verification_status='pending';
  INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,document_number_last4,
    encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
    VALUES(p_actor,'identity_card',v_doc->>'storageKey',decode(v_doc->>'numberCiphertextHex','hex'),decode(v_doc->>'numberHashHex','hex'),v_doc->>'numberLast4',
      (v_doc->>'keyVersion')::integer,btrim(v_doc->>'legalName'),(v_doc->>'dateOfBirth')::date,v_doc->>'mimeType',(v_doc->>'sizeBytes')::bigint,v_doc->>'sha256',
      CASE WHEN v_decision='AUTO_APPROVED' THEN 'verified' WHEN v_decision='MANUAL_REVIEW_REQUIRED' THEN 'pending' ELSE 'rejected' END,
      'regula',CASE WHEN v_decision='AUTO_APPROVED' THEN clock_timestamp() END) RETURNING id INTO v_document;
  v_status:=CASE v_decision WHEN 'AUTO_APPROVED' THEN 'verified' WHEN 'MANUAL_REVIEW_REQUIRED' THEN 'pending_review' ELSE 'retry_required' END;
  v_result:=jsonb_build_object('success',true,'status',v_status,'decision',v_decision,'verificationId',p_session);
  UPDATE tnm_private.ekyc_cases SET status=v_status,processing_token=NULL,processing_until=NULL,document_id=v_document,similarity=v_score,
    checks=p_payload->'checks',evidence_digest=p_payload->>'evidenceDigest',policy_version=v_policy.version,auto_threshold=v_policy.auto_threshold,
    manual_threshold=v_policy.manual_threshold,submitted_at=clock_timestamp(),result=v_result WHERE session_id=p_session;
  UPDATE public.identity_verification_sessions SET status=CASE WHEN v_status='retry_required' THEN 'cancelled' ELSE 'submitted' END,current_step='finish',updated_at=clock_timestamp() WHERE id=p_session;
  IF v_status='retry_required' THEN UPDATE public.users SET identity_verification_status='rejected',identity_verified_at=NULL,updated_at=clock_timestamp() WHERE id=p_actor; END IF;
  INSERT INTO tnm_private.ekyc_decisions(session_id,decision,similarity,evidence_digest) VALUES(p_session,v_decision,v_score,p_payload->>'evidenceDigest');
  PERFORM tnm_private.ekyc_audit(NULL,p_session,'ekyc.provider.decision',jsonb_build_object('decision',v_decision,'similarity_score',v_score,
    'evidence_digest',p_payload->>'evidenceDigest','policy_version',v_policy.version),p_requestid);
  RETURN v_result;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Identity evidence replay' USING ERRCODE='TF004';
END $$;
CREATE FUNCTION tnm_private.ekyc_expire_assignments() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_assignment tnm_private.ekyc_review_assignments%ROWTYPE;
BEGIN
  FOR v_assignment IN SELECT * FROM tnm_private.ekyc_review_assignments WHERE closed_at IS NULL AND expires_at<=clock_timestamp() FOR UPDATE SKIP LOCKED LOOP
    UPDATE tnm_private.ekyc_review_assignments SET closed_at=clock_timestamp(),close_reason='expired' WHERE id=v_assignment.id;
    PERFORM tnm_private.ekyc_audit(NULL,v_assignment.session_id,'ekyc.review.lease_expired',jsonb_build_object('admin_assignment_id',v_assignment.id,'assigned_admin_id',v_assignment.admin_id));
  END LOOP;
END $$;
CREATE FUNCTION tnm_private.ekyc_assignment_json(p_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('assignmentId',a.id,'verificationId',a.session_id,'expiresAt',a.expires_at,'similarityPercent',c.similarity,
    'checks',c.checks,'evidenceKinds',(SELECT jsonb_agg(e.kind ORDER BY e.kind) FROM tnm_private.ekyc_review_evidence e WHERE e.session_id=a.session_id))
  FROM tnm_private.ekyc_review_assignments a JOIN tnm_private.ekyc_cases c ON c.session_id=a.session_id WHERE a.id=p_id
$$;
CREATE FUNCTION tnm_private.ekyc_review_current(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor,true);
  PERFORM tnm_private.ekyc_expire_assignments();
  SELECT a.id INTO v_id FROM tnm_private.ekyc_review_assignments a JOIN tnm_private.ekyc_cases c ON c.session_id=a.session_id
    WHERE a.admin_id=p_actor AND a.closed_at IS NULL AND a.expires_at>clock_timestamp() AND c.status='pending_review';
  RETURN tnm_private.ekyc_assignment_json(v_id);
END $$;
CREATE FUNCTION tnm_private.ekyc_review_claim(p_actor uuid,p_op uuid,p_requestid text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_op tnm_private.ekyc_operations%ROWTYPE; v_session uuid; v_id uuid; v_result jsonb; v_lease interval;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor,true);
  IF p_op IS NULL THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='22023'; END IF;
  PERFORM tnm_private.ekyc_expire_assignments();
  SELECT * INTO v_op FROM tnm_private.ekyc_operations WHERE actor_id=p_actor AND operation_id=p_op;
  IF FOUND THEN
    IF v_op.kind<>'claim' THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TF004'; END IF;
    IF v_op.assignment_id IS NULL THEN RETURN NULL; END IF;
    IF NOT EXISTS(SELECT 1 FROM tnm_private.ekyc_review_assignments WHERE id=v_op.assignment_id AND closed_at IS NULL AND expires_at>clock_timestamp()) THEN
      RAISE EXCEPTION 'Claim operation closed' USING ERRCODE='TF004'; END IF;
    RETURN tnm_private.ekyc_assignment_json(v_op.assignment_id);
  END IF;
  SELECT id,session_id INTO v_id,v_session FROM tnm_private.ekyc_review_assignments WHERE admin_id=p_actor AND closed_at IS NULL;
  IF v_id IS NULL THEN
    SELECT c.session_id INTO v_session FROM tnm_private.ekyc_cases c WHERE c.status='pending_review'
      AND NOT EXISTS(SELECT 1 FROM tnm_private.ekyc_review_assignments a WHERE a.session_id=c.session_id AND a.closed_at IS NULL)
      AND (SELECT count(*) FROM tnm_private.ekyc_review_evidence e WHERE e.session_id=c.session_id AND e.retention_until>clock_timestamp())=3
      ORDER BY c.submitted_at,c.session_id LIMIT 1 FOR UPDATE OF c SKIP LOCKED;
    IF v_session IS NOT NULL THEN
      SELECT review_lease INTO v_lease FROM tnm_private.ekyc_policy WHERE singleton;
      INSERT INTO tnm_private.ekyc_review_assignments(session_id,admin_id,expires_at) VALUES(v_session,p_actor,clock_timestamp()+v_lease) RETURNING id INTO v_id;
      PERFORM tnm_private.ekyc_audit(p_actor,v_session,'ekyc.review.claimed',jsonb_build_object('admin_assignment_id',v_id,
        'reassignment',EXISTS(SELECT 1 FROM tnm_private.ekyc_review_assignments WHERE session_id=v_session AND id<>v_id)),p_requestid);
    END IF;
  END IF;
  v_result:=tnm_private.ekyc_assignment_json(v_id);
  INSERT INTO tnm_private.ekyc_operations(actor_id,operation_id,kind,request_payload,session_id,assignment_id,response)
    VALUES(p_actor,p_op,'claim','{}',v_session,v_id,v_result);
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_review_evidence(p_actor uuid,p_kind text,p_expected uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor,true);
  IF p_kind IS NULL OR p_kind NOT IN('document_front','nfc_portrait','liveness_selfie') OR p_expected IS NULL THEN RAISE EXCEPTION 'Invalid evidence request' USING ERRCODE='22023'; END IF;
  SELECT jsonb_build_object('ownerId',c.user_id,'verificationId',c.session_id,'kind',e.kind,'storageKey',e.storage_key,
    'sha256',e.sha256,'mimeType',e.mime_type,'sizeBytes',e.size_bytes,'keyVersion',e.key_version) INTO v_result
    FROM tnm_private.ekyc_review_assignments a JOIN tnm_private.ekyc_cases c ON c.session_id=a.session_id
    JOIN tnm_private.ekyc_review_evidence e ON e.session_id=c.session_id AND e.kind=p_kind
    WHERE a.id=p_expected AND a.admin_id=p_actor AND a.closed_at IS NULL AND a.expires_at>clock_timestamp()
      AND c.status='pending_review' AND e.retention_until>clock_timestamp() FOR SHARE OF a,c;
  IF v_result IS NULL THEN RAISE EXCEPTION 'Assigned evidence unavailable' USING ERRCODE='TF003'; END IF;
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_review_seen(p_actor uuid,p_kind text,p_expected uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.ekyc_review_evidence(p_actor,p_kind,p_expected);
  INSERT INTO tnm_private.ekyc_evidence_seen(assignment_id,kind) VALUES(p_expected,p_kind) ON CONFLICT DO NOTHING;
END $$;
-- Server worker only: return a small batch without holding locks during Storage DELETE.
CREATE FUNCTION tnm_private.ekyc_retention_due(p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid retention batch size' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('verificationId',e.session_id,'ownerId',c.user_id,'kind',e.kind,
    'storageKey',e.storage_key,'sha256',e.sha256,'mimeType',e.mime_type,'sizeBytes',e.size_bytes,
    'keyVersion',e.key_version,'retentionUntil',e.retention_until) ORDER BY e.retention_until,e.session_id,e.kind),'[]'::jsonb)
    INTO v_result FROM (SELECT * FROM tnm_private.ekyc_review_evidence WHERE purged_at IS NULL AND retention_until<=clock_timestamp()
      ORDER BY retention_until,session_id,kind LIMIT p_limit) e JOIN tnm_private.ekyc_cases c ON c.session_id=e.session_id;
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_retention_purged(p_session uuid,p_kind text,p_storage_key text,p_requestid text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_evidence tnm_private.ekyc_review_evidence%ROWTYPE;
BEGIN
  IF p_session IS NULL OR p_kind IS NULL OR p_kind NOT IN('document_front','nfc_portrait','liveness_selfie') OR p_storage_key IS NULL THEN
    RAISE EXCEPTION 'Invalid retention receipt' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_evidence FROM tnm_private.ekyc_review_evidence WHERE session_id=p_session AND kind=p_kind AND storage_key=p_storage_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
  IF v_evidence.retention_until>clock_timestamp() THEN RAISE EXCEPTION 'Evidence retention still active' USING ERRCODE='TF004'; END IF;
  IF v_evidence.purged_at IS NULL THEN
    UPDATE tnm_private.ekyc_review_evidence SET purged_at=clock_timestamp() WHERE session_id=p_session AND kind=p_kind RETURNING * INTO v_evidence;
    PERFORM tnm_private.ekyc_audit(NULL,p_session,'ekyc.evidence.purged',jsonb_build_object('evidence_kind',p_kind,
      'evidence_sha256',v_evidence.sha256,'purged_at',v_evidence.purged_at),p_requestid);
  END IF;
  RETURN jsonb_build_object('purged',true,'purgedAt',v_evidence.purged_at);
END $$;
-- Storage upload can succeed before a failed DB finalization. Only unreferenced,
-- expired-session objects older than the DB retention policy may be reconciled.
CREATE FUNCTION tnm_private.ekyc_orphan_evidence_due(p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid retention batch size' USING ERRCODE='22023'; END IF;
  IF to_regclass('storage.objects') IS NULL THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('verificationId',q.session_id,'kind',q.kind,'storageKey',q.name,
    'sha256',q.sha256,'retentionUntil',q.retention_until)),'[]'::jsonb) INTO v_result FROM (
    SELECT c.session_id,o.name,split_part(split_part(o.name,'/',2),'-',1) AS kind,
      substring(o.name FROM '-([a-f0-9]{64})\.bin$') AS sha256,o.created_at+p.evidence_retention AS retention_until
    FROM storage.objects o JOIN tnm_private.ekyc_cases c ON o.name LIKE c.session_id::text||'/%'
      JOIN public.identity_verification_sessions s ON s.id=c.session_id CROSS JOIN tnm_private.ekyc_policy p
    WHERE o.bucket_id='identity-evidence-private' AND s.expires_at<=clock_timestamp()
      AND o.created_at>=c.created_at AND o.created_at<=clock_timestamp()-p.evidence_retention
      AND o.name~('^'||c.session_id::text||'/(document_front|nfc_portrait|liveness_selfie)-[a-f0-9]{64}\.bin$')
      AND NOT EXISTS(SELECT 1 FROM tnm_private.ekyc_review_evidence e WHERE e.storage_key=o.name)
    ORDER BY o.created_at,o.name LIMIT p_limit) q;
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.ekyc_orphan_evidence_purged(p_session uuid,p_kind text,p_storage_key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_hash text;
BEGIN
  IF p_session IS NULL OR p_kind IS NULL OR p_kind NOT IN('document_front','nfc_portrait','liveness_selfie')
    OR p_storage_key IS NULL OR p_storage_key!~('^'||p_session::text||'/'||p_kind||'-[a-f0-9]{64}\.bin$') THEN
    RAISE EXCEPTION 'Invalid orphan evidence reference' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM tnm_private.ekyc_cases c JOIN public.identity_verification_sessions s ON s.id=c.session_id
    CROSS JOIN tnm_private.ekyc_policy p WHERE c.session_id=p_session AND s.expires_at<=clock_timestamp()
      AND c.created_at<=clock_timestamp()-p.evidence_retention FOR UPDATE OF c;
  IF NOT FOUND OR to_regclass('storage.objects') IS NULL THEN RAISE EXCEPTION 'Orphan not eligible' USING ERRCODE='TF004'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.ekyc_review_evidence WHERE storage_key=p_storage_key)
    OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='identity-evidence-private' AND name=p_storage_key) THEN
    RAISE EXCEPTION 'Orphan deletion not confirmed' USING ERRCODE='TF004'; END IF;
  v_hash:=substring(p_storage_key FROM '-([a-f0-9]{64})\.bin$');
  IF NOT EXISTS(SELECT 1 FROM public.audit_logs WHERE entity_id=p_session AND action='ekyc.evidence.orphan_purged'
    AND metadata->>'evidence_kind'=p_kind AND metadata->>'evidence_sha256'=v_hash) THEN
    PERFORM tnm_private.ekyc_audit(NULL,p_session,'ekyc.evidence.orphan_purged',jsonb_build_object('evidence_kind',p_kind,'evidence_sha256',v_hash));
  END IF;
END $$;
CREATE FUNCTION tnm_private.ekyc_review_decide(p_actor uuid,p_op uuid,p_decision text,p_reason text,p_evidence_reviewed boolean,p_requestid text,p_expected uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_assignment tnm_private.ekyc_review_assignments%ROWTYPE; v_case tnm_private.ekyc_cases%ROWTYPE;
  v_policy tnm_private.ekyc_policy%ROWTYPE; v_op tnm_private.ekyc_operations%ROWTYPE; v_payload jsonb; v_result jsonb; v_status text; v_decision text;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor,true);
  IF p_op IS NULL OR p_expected IS NULL OR p_decision IS NULL OR p_decision NOT IN('approve','reject')
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 1000 OR p_evidence_reviewed IS NULL THEN RAISE EXCEPTION 'Invalid review decision' USING ERRCODE='22023'; END IF;
  v_payload:=jsonb_build_object('assignmentId',p_expected,'decision',p_decision,'reason',btrim(p_reason),'evidenceReviewed',p_evidence_reviewed);
  SELECT * INTO v_op FROM tnm_private.ekyc_operations WHERE actor_id=p_actor AND operation_id=p_op;
  IF FOUND THEN
    IF v_op.kind<>'decide' OR v_op.request_payload<>v_payload THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TF004'; END IF;
    RETURN v_op.response;
  END IF;
  SELECT * INTO v_assignment FROM tnm_private.ekyc_review_assignments WHERE id=p_expected AND admin_id=p_actor AND closed_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_assignment.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Review assignment unavailable' USING ERRCODE='TF004'; END IF;
  PERFORM 1 FROM public.users WHERE id=(SELECT user_id FROM tnm_private.ekyc_cases WHERE session_id=v_assignment.session_id) AND status='active' AND role IN('learner','tutor') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Identity owner unavailable' USING ERRCODE='TF004'; END IF;
  SELECT * INTO v_case FROM tnm_private.ekyc_cases WHERE session_id=v_assignment.session_id FOR UPDATE;
  IF v_case.status<>'pending_review' THEN RAISE EXCEPTION 'Review already decided' USING ERRCODE='TF004'; END IF;
  SELECT * INTO v_policy FROM tnm_private.ekyc_policy WHERE singleton FOR SHARE;
  IF p_decision='approve' AND (NOT p_evidence_reviewed OR v_case.policy_version IS DISTINCT FROM v_policy.version
    OR v_case.auto_threshold IS DISTINCT FROM v_policy.auto_threshold OR v_case.manual_threshold IS DISTINCT FROM v_policy.manual_threshold
    OR v_case.similarity<v_policy.manual_threshold OR v_case.similarity>=v_policy.auto_threshold
    OR v_case.checks IS DISTINCT FROM '{"documentAuthenticity":true,"nfc":true,"documentDataConsistency":true,"liveness":true,"binding":true,"ownership":true,"noReplay":true}'::jsonb
    OR (SELECT count(*) FROM tnm_private.ekyc_evidence_seen WHERE assignment_id=p_expected)<>3
    OR (SELECT count(*) FROM tnm_private.ekyc_review_evidence WHERE session_id=v_case.session_id AND retention_until>clock_timestamp())<>3) THEN
    RAISE EXCEPTION 'Review approval evidence incomplete' USING ERRCODE='TF004'; END IF;
  v_status:=CASE WHEN p_decision='approve' THEN 'verified' ELSE 'rejected' END;
  v_decision:=CASE WHEN p_decision='approve' THEN 'MANUAL_APPROVED' ELSE 'MANUAL_REJECTED' END;
  UPDATE public.user_identity_documents SET verification_status=v_status,verification_method=CASE WHEN p_decision='approve' THEN 'admin' ELSE verification_method END,
    verified_by=CASE WHEN p_decision='approve' THEN p_actor END,verified_at=CASE WHEN p_decision='approve' THEN clock_timestamp() END,
    rejection_reason=CASE WHEN p_decision='reject' THEN btrim(p_reason) END,updated_at=clock_timestamp() WHERE id=v_case.document_id AND verification_status='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Review document unavailable' USING ERRCODE='TF004'; END IF;
  IF p_decision='reject' THEN UPDATE public.users SET identity_verification_status='rejected',identity_verified_at=NULL,updated_at=clock_timestamp() WHERE id=v_case.user_id; END IF;
  v_result:=jsonb_build_object('success',true,'status',v_status,'decision',v_decision,'verificationId',v_case.session_id,'assignmentId',p_expected);
  UPDATE tnm_private.ekyc_cases SET status=v_status,result=v_result WHERE session_id=v_case.session_id;
  UPDATE tnm_private.ekyc_review_assignments SET closed_at=clock_timestamp(),close_reason=CASE WHEN p_decision='approve' THEN 'approved' ELSE 'rejected' END WHERE id=p_expected;
  IF p_decision='reject' THEN UPDATE public.identity_verification_sessions SET status='cancelled',updated_at=clock_timestamp() WHERE id=v_case.session_id; END IF;
  INSERT INTO tnm_private.ekyc_decisions(session_id,assignment_id,actor_id,decision,reason,similarity,evidence_digest)
    VALUES(v_case.session_id,p_expected,p_actor,v_decision,btrim(p_reason),v_case.similarity,v_case.evidence_digest);
  PERFORM tnm_private.ekyc_audit(p_actor,v_case.session_id,'ekyc.review.decision',jsonb_build_object('admin_assignment_id',p_expected,
    'decision',v_decision,'reason',btrim(p_reason),'similarity_score',v_case.similarity,'evidence_digest',v_case.evidence_digest),p_requestid);
  INSERT INTO tnm_private.ekyc_operations(actor_id,operation_id,kind,request_payload,session_id,assignment_id,response)
    VALUES(p_actor,p_op,'decide',v_payload,v_case.session_id,p_expected,v_result);
  RETURN v_result;
END $$;

-- Legacy inputs cannot supply encrypted identity provisioning; keep this entry closed.
CREATE OR REPLACE FUNCTION tnm_private.complete_regula_ekyc(uuid,uuid,uuid,uuid,text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'KYC_DOCUMENT_PROVISIONING_REQUIRED' USING ERRCODE='TF004'; END $$;
REVOKE ALL ON FUNCTION tnm_private.complete_regula_ekyc(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
-- Remove historical column writes too; table-level REVOKE alone does not revoke them.
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON public.identity_verification_sessions,public.identity_verification_start_operations FROM tnm_backend;
REVOKE INSERT(id,user_id,provider,status,current_step,expires_at),UPDATE(status,updated_at) ON public.identity_verification_sessions FROM tnm_backend;
REVOKE INSERT(user_id,operation_id,session_id) ON public.identity_verification_start_operations FROM tnm_backend;
REVOKE UPDATE,DELETE,TRUNCATE ON public.audit_logs FROM tnm_backend,anon,authenticated,service_role;
DO $$ DECLARE v_name text; v_function record; BEGIN
  IF to_regprocedure('tnm_private.admin_reject_identity(uuid,uuid,text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION tnm_private.admin_reject_identity(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
  END IF;
  FOREACH v_name IN ARRAY ARRAY['ekyc_policy','ekyc_cases','identity_regula_transactions','ekyc_review_evidence','ekyc_review_assignments','ekyc_evidence_seen','ekyc_decisions','ekyc_operations'] LOOP
    EXECUTE format('ALTER TABLE tnm_private.%I ENABLE ROW LEVEL SECURITY',v_name);
    EXECUTE format('ALTER TABLE tnm_private.%I FORCE ROW LEVEL SECURITY',v_name);
    EXECUTE format('REVOKE ALL ON tnm_private.%I FROM PUBLIC,anon,authenticated,service_role,tnm_backend',v_name);
  END LOOP;
  FOR v_function IN SELECT p.oid::regprocedure AS signature,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='tnm_private' AND p.proname LIKE 'ekyc\_%' ESCAPE '\' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,tnm_backend',v_function.signature);
    IF v_function.proname IN('ekyc_start','ekyc_status','ekyc_challenge','ekyc_capture_start','ekyc_bind_transaction','ekyc_capture_read','ekyc_capture_complete',
      'ekyc_submission_begin','ekyc_submission_release','ekyc_finalize','ekyc_review_claim','ekyc_review_current','ekyc_review_decide','ekyc_review_evidence','ekyc_review_seen',
      'ekyc_retention_due','ekyc_retention_purged','ekyc_orphan_evidence_due','ekyc_orphan_evidence_purged') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tnm_backend',v_function.signature);
    END IF;
  END LOOP;
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    EXECUTE 'INSERT INTO storage.buckets(id,name,public) VALUES(''identity-evidence-private'',''identity-evidence-private'',false) ON CONFLICT(id) DO UPDATE SET public=false';
  END IF;
END $$;
COMMIT;
