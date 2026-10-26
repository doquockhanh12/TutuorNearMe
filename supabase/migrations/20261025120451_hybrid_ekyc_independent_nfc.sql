-- Source-only. Review/apply separately; this migration does not enable Web Service RFID reprocessing.
BEGIN;
CREATE TABLE tnm_private.ekyc_nfc_captures (
  session_id uuid PRIMARY KEY REFERENCES tnm_private.ekyc_cases(session_id) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  challenge text NOT NULL UNIQUE CHECK(challenge ~ '^[a-f0-9]{16}$'),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  consumed_at timestamptz,
  operation_id uuid,
  input_digest text CHECK(input_digest ~ '^[a-f0-9]{64}$'),
  sealed text CHECK(length(sealed) BETWEEN 40 AND 14680064 AND sealed ~ '^[A-Za-z0-9+/]+={0,2}$'),
  sha256 text CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  key_version integer CHECK(key_version>0),
  checks jsonb,
  retention_until timestamptz,
  purged_at timestamptz,
  face_consent_at timestamptz,
  FOREIGN KEY(session_id,user_id) REFERENCES public.identity_verification_sessions(id,user_id) ON DELETE RESTRICT,
  UNIQUE(user_id,operation_id),
  CHECK(expires_at>created_at),
  CHECK((operation_id IS NULL)=(consumed_at IS NULL)),
  CHECK(consumed_at IS NULL OR (input_digest IS NOT NULL AND sha256 IS NOT NULL AND key_version IS NOT NULL
    AND checks IS NOT NULL AND retention_until IS NOT NULL AND (sealed IS NOT NULL OR purged_at IS NOT NULL))),
  CHECK(checks IS NULL OR (jsonb_typeof(checks)='object' AND checks ?& ARRAY['pa','aa','ca'] AND checks-ARRAY['pa','aa','ca']='{}'::jsonb
    AND coalesce(checks->>'pa','') IN('passed','failed','not_supported','unverified')
    AND coalesce(checks->>'aa','') IN('passed','failed','not_supported','unverified')
    AND coalesce(checks->>'ca','') IN('passed','failed','not_supported','unverified')))
);
CREATE INDEX ekyc_nfc_retention ON tnm_private.ekyc_nfc_captures(retention_until,session_id)
  WHERE sealed IS NOT NULL;
ALTER TABLE tnm_private.ekyc_nfc_captures ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.ekyc_nfc_captures FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.ekyc_nfc_captures FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.ekyc_nfc_challenge(p_actor uuid,p_session uuid,p_challenge text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c tnm_private.ekyc_cases%ROWTYPE; n tnm_private.ekyc_nfc_captures%ROWTYPE; deadline timestamptz;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF p_challenge IS NULL OR p_challenge !~ '^[a-f0-9]{16}$' THEN RAISE EXCEPTION 'Invalid challenge' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  SELECT expires_at INTO deadline FROM public.identity_verification_sessions WHERE id=p_session;
  IF c.status<>'in_progress' OR NOT c.document_completed OR deadline<=clock_timestamp() THEN
    RAISE EXCEPTION 'Optical capture required' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.ekyc_nfc_captures(session_id,user_id,challenge,expires_at)
    VALUES(p_session,p_actor,p_challenge,least(deadline,clock_timestamp()+interval '5 minutes')) ON CONFLICT(session_id) DO NOTHING;
  SELECT * INTO n FROM tnm_private.ekyc_nfc_captures WHERE session_id=p_session;
  IF n.consumed_at IS NULL AND n.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Chip challenge expired' USING ERRCODE='TF004'; END IF;
  RETURN jsonb_build_object('challenge',n.challenge,'expiresAt',n.expires_at,'operationId',n.operation_id,'checks',n.checks);
END $$;

CREATE FUNCTION tnm_private.ekyc_nfc_read(p_actor uuid,p_session uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  SELECT jsonb_build_object('challenge',n.challenge,'challengeNonce',s.challenge_nonce,'expiresAt',n.expires_at,'operationId',n.operation_id,
    'inputDigest',n.input_digest,'sealed',n.sealed,'sha256',n.sha256,'keyVersion',n.key_version,'checks',n.checks,
    'docTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=p_session AND phase='document'))
  INTO result FROM tnm_private.ekyc_nfc_captures n JOIN tnm_private.ekyc_cases c ON c.session_id=n.session_id
    JOIN public.identity_verification_sessions s ON s.id=n.session_id
  WHERE n.session_id=p_session AND n.user_id=p_actor AND c.user_id=p_actor AND c.status IN('in_progress','processing')
    AND ((n.consumed_at IS NULL AND n.expires_at>clock_timestamp() AND c.status='in_progress')
      OR (n.consumed_at IS NOT NULL AND n.retention_until>clock_timestamp() AND n.sealed IS NOT NULL))
    AND s.expires_at>clock_timestamp();
  IF result IS NULL THEN RAISE EXCEPTION 'Chip capture unavailable' USING ERRCODE='TF004'; END IF;
  RETURN result;
END $$;

CREATE FUNCTION tnm_private.ekyc_nfc_complete(p_actor uuid,p_session uuid,p_op uuid,p_digest text,
  p_sealed text,p_sha256 text,p_version integer,p_checks jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c tnm_private.ekyc_cases%ROWTYPE; n tnm_private.ekyc_nfc_captures%ROWTYPE; retention interval;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  SELECT * INTO c FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  SELECT * INTO n FROM tnm_private.ekyc_nfc_captures WHERE session_id=p_session FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chip challenge required' USING ERRCODE='TF004'; END IF;
  IF n.operation_id IS NOT NULL THEN
    IF n.operation_id=p_op AND n.input_digest=p_digest THEN RETURN; END IF;
    RAISE EXCEPTION 'Chip evidence replacement forbidden' USING ERRCODE='TF004';
  END IF;
  IF c.status<>'in_progress' OR NOT c.document_completed OR n.expires_at<=clock_timestamp()
    OR NOT EXISTS(SELECT 1 FROM public.identity_verification_sessions WHERE id=p_session AND expires_at>clock_timestamp()) THEN
    RAISE EXCEPTION 'Chip capture expired' USING ERRCODE='TF004'; END IF;
  IF p_op IS NULL OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$'
    OR p_sealed IS NULL OR p_version IS NULL OR p_version<1 OR jsonb_typeof(p_checks) IS DISTINCT FROM 'object'
    OR p_checks->>'pa' IS DISTINCT FROM 'passed' OR NOT(p_checks ?& ARRAY['pa','aa','ca']) OR p_checks-ARRAY['pa','aa','ca']<>'{}'::jsonb
    OR coalesce(p_checks->>'aa','') NOT IN('passed','failed','not_supported','unverified')
    OR coalesce(p_checks->>'ca','') NOT IN('passed','failed','not_supported','unverified') THEN
    RAISE EXCEPTION 'Invalid independently checked chip evidence' USING ERRCODE='22023'; END IF;
  SELECT evidence_retention INTO retention FROM tnm_private.ekyc_policy WHERE singleton;
  UPDATE tnm_private.ekyc_nfc_captures SET operation_id=p_op,input_digest=p_digest,sealed=p_sealed,sha256=p_sha256,
    key_version=p_version,checks=p_checks,consumed_at=clock_timestamp(),retention_until=clock_timestamp()+retention WHERE session_id=p_session;
  PERFORM tnm_private.ekyc_audit(p_actor,p_session,'ekyc.nfc.evidence.received',p_checks,NULL);
END $$;

CREATE FUNCTION tnm_private.ekyc_nfc_purge_expired() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n record; total integer:=0;
BEGIN
  FOR n IN SELECT session_id FROM tnm_private.ekyc_nfc_captures WHERE sealed IS NOT NULL
    AND retention_until<=clock_timestamp() ORDER BY retention_until,session_id LIMIT 20 FOR UPDATE SKIP LOCKED LOOP
    UPDATE tnm_private.ekyc_nfc_captures SET sealed=NULL,purged_at=clock_timestamp() WHERE session_id=n.session_id;
    PERFORM tnm_private.ekyc_audit(NULL,n.session_id,'ekyc.nfc.evidence.purged','{}',NULL);
    total:=total+1;
  END LOOP;
  RETURN total;
END $$;

CREATE FUNCTION tnm_private.ekyc_nfc_rejected(p_actor uuid,p_session uuid,p_code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE proof jsonb;
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF p_code IS NULL OR p_code !~ '^KYC_[A-Z0-9_]{1,60}$' THEN RAISE EXCEPTION 'Invalid error code' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.ekyc_cases WHERE session_id=p_session AND user_id=p_actor) THEN
    RAISE EXCEPTION 'Verification not found' USING ERRCODE='TF003'; END IF;
  proof:=jsonb_build_object('pa',CASE WHEN p_code IN('KYC_NFC_PA_FAILED','KYC_NFC_DG_HASH_MISMATCH') THEN 'failed'
      WHEN p_code='KYC_NFC_AA_FAILED' THEN 'passed' ELSE 'unverified' END,
    'aa',CASE WHEN p_code='KYC_NFC_AA_FAILED' THEN 'failed' ELSE 'unverified' END,'ca','unverified');
  UPDATE tnm_private.ekyc_nfc_captures SET checks=proof WHERE session_id=p_session AND user_id=p_actor AND consumed_at IS NULL
    AND EXISTS(SELECT 1 FROM tnm_private.ekyc_cases WHERE session_id=p_session AND status='in_progress');
  PERFORM tnm_private.ekyc_audit(p_actor,p_session,'ekyc.nfc.evidence.rejected',jsonb_build_object('code',p_code,'checks',proof),NULL);
END $$;

CREATE FUNCTION tnm_private.ekyc_face_consent(p_actor uuid,p_session uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  PERFORM 1 FROM tnm_private.ekyc_cases c JOIN public.identity_verification_sessions s ON s.id=c.session_id
    WHERE c.session_id=p_session AND c.user_id=p_actor AND c.status='in_progress' AND s.expires_at>clock_timestamp() FOR UPDATE OF c;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active verification required' USING ERRCODE='TF004'; END IF;
  UPDATE tnm_private.ekyc_nfc_captures SET face_consent_at=coalesce(face_consent_at,clock_timestamp())
    WHERE session_id=p_session AND user_id=p_actor AND checks->>'pa'='passed' AND sealed IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authenticated chip portrait required' USING ERRCODE='TF004'; END IF;
  PERFORM tnm_private.ekyc_audit(p_actor,p_session,'ekyc.face.consent.recorded','{}',NULL);
END $$;

CREATE FUNCTION tnm_private.ekyc_nfc_face_ready(p_actor uuid,p_session uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.ekyc_actor(p_actor);
  IF NOT EXISTS(SELECT 1 FROM tnm_private.ekyc_nfc_captures n JOIN tnm_private.ekyc_cases c ON c.session_id=n.session_id
    JOIN public.identity_verification_sessions s ON s.id=n.session_id
    WHERE n.session_id=p_session AND n.user_id=p_actor AND c.user_id=p_actor AND c.status='in_progress'
      AND s.expires_at>clock_timestamp() AND n.retention_until>clock_timestamp() AND n.checks->>'pa'='passed'
      AND n.face_consent_at IS NOT NULL AND n.sealed IS NOT NULL) THEN
    RAISE EXCEPTION 'Face consent and authenticated chip portrait required' USING ERRCODE='TF004'; END IF;
END $$;

CREATE FUNCTION tnm_private.ekyc_hybrid_trust_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE proof jsonb;
BEGIN
  SELECT checks INTO proof FROM tnm_private.ekyc_nfc_captures WHERE session_id=NEW.session_id AND sealed IS NOT NULL
    AND retention_until>clock_timestamp() AND face_consent_at IS NOT NULL FOR SHARE;
  IF NEW.face_intent_at IS NOT NULL AND OLD.face_intent_at IS NULL AND coalesce(proof->>'pa','')<>'passed' THEN
    RAISE EXCEPTION 'Authenticated chip portrait required before Face' USING ERRCODE='TF004'; END IF;
  IF NEW.status IN('verified','pending_review') AND OLD.status IS DISTINCT FROM NEW.status
    AND (coalesce(proof->>'pa','')<>'passed' OR NOT(coalesce(proof->>'aa','')='passed' OR coalesce(proof->>'ca','')='passed')) THEN
    RAISE EXCEPTION 'Independent anti-cloning proof required' USING ERRCODE='TF004'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ekyc_hybrid_trust_gate BEFORE UPDATE ON tnm_private.ekyc_cases
  FOR EACH ROW EXECUTE FUNCTION tnm_private.ekyc_hybrid_trust_gate();

CREATE OR REPLACE FUNCTION tnm_private.ekyc_session_json(p_session uuid,p_resumed boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('verificationId',s.id,'provider',s.provider,
    'status',CASE WHEN c.status IN('in_progress','processing') AND s.expires_at<=clock_timestamp() THEN 'expired' ELSE c.status END,
    'currentStep',s.current_step,'expiresAt',s.expires_at,'resumed',p_resumed,
    'documentCompleted',c.document_completed,'faceCompleted',c.face_completed,
    'nfcCompleted',coalesce(n.consumed_at IS NOT NULL AND n.sealed IS NOT NULL AND n.retention_until>clock_timestamp(),false),
    'chipChecks',n.checks,
    'docTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase='document'),
    'faceTransactionId',(SELECT transaction_id FROM tnm_private.identity_regula_transactions WHERE session_id=s.id AND phase='face'))
  FROM public.identity_verification_sessions s JOIN tnm_private.ekyc_cases c ON c.session_id=s.id
    LEFT JOIN tnm_private.ekyc_nfc_captures n ON n.session_id=s.id WHERE s.id=p_session
$$;

CREATE OR REPLACE FUNCTION tnm_private.ekyc_assignment_json(p_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('assignmentId',a.id,'verificationId',a.session_id,'expiresAt',a.expires_at,'similarityPercent',c.similarity,
    'checks',c.checks,'evidenceKinds',(SELECT jsonb_agg(e.kind ORDER BY e.kind) FROM tnm_private.ekyc_review_evidence e WHERE e.session_id=a.session_id),
    'hybridProofReady',EXISTS(SELECT 1 FROM tnm_private.ekyc_nfc_captures n WHERE n.session_id=a.session_id
      AND n.sealed IS NOT NULL AND n.face_consent_at IS NOT NULL AND n.retention_until>clock_timestamp()
      AND n.checks->>'pa'='passed' AND (n.checks->>'aa'='passed' OR n.checks->>'ca'='passed')))
  FROM tnm_private.ekyc_review_assignments a JOIN tnm_private.ekyc_cases c ON c.session_id=a.session_id WHERE a.id=p_id
$$;

-- Keep all four images encrypted and subject to the existing assignment/retention/audit rules.
ALTER TABLE tnm_private.ekyc_review_evidence DROP CONSTRAINT ekyc_review_evidence_kind_check;
ALTER TABLE tnm_private.ekyc_review_evidence ADD CHECK(kind IN('document_front','document_back','nfc_portrait','liveness_selfie'));
ALTER TABLE tnm_private.ekyc_evidence_seen DROP CONSTRAINT ekyc_evidence_seen_kind_check;
ALTER TABLE tnm_private.ekyc_evidence_seen ADD CHECK(kind IN('document_front','document_back','nfc_portrait','liveness_selfie'));

-- Preserve the audited legacy function bodies; change only the evidence set and decision gate.
DO $patch$
DECLARE signature text; definition text; updated text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'tnm_private.ekyc_finalize(uuid,uuid,uuid,jsonb,text)',
    'tnm_private.ekyc_review_claim(uuid,uuid,text)',
    'tnm_private.ekyc_review_evidence(uuid,text,uuid)',
    'tnm_private.ekyc_retention_purged(uuid,text,text,text)',
    'tnm_private.ekyc_orphan_evidence_due(integer)',
    'tnm_private.ekyc_orphan_evidence_purged(uuid,text,text)',
    'tnm_private.ekyc_review_decide(uuid,uuid,text,text,boolean,text,uuid)'
  ] LOOP
    -- Resolve overloads from the current schema rather than patching unrelated modules.
    IF to_regprocedure(signature) IS NULL THEN RAISE EXCEPTION 'Missing prerequisite function: %',signature; END IF;
    definition:=pg_get_functiondef(to_regprocedure(signature));
    updated:=replace(definition,'''document_front'',''nfc_portrait'',''liveness_selfie''','''document_front'',''document_back'',''nfc_portrait'',''liveness_selfie''');
    updated:=replace(updated,'document_front|nfc_portrait|liveness_selfie','document_front|document_back|nfc_portrait|liveness_selfie');
    updated:=replace(updated,'jsonb_array_length(p_payload->''evidence'')<>3','jsonb_array_length(p_payload->''evidence'')<>4');
    -- Legacy three-image cases remain claimable for rejection/restart, never for a Hybrid approval.
    updated:=replace(updated,'retention_until>clock_timestamp())=3','retention_until>clock_timestamp()) IN(3,4)');
    updated:=replace(updated,'assignment_id=p_expected)<>3','assignment_id=p_expected)<>4');
    updated:=replace(updated,'retention_until>clock_timestamp())<>3','retention_until>clock_timestamp())<>4');
    IF signature='tnm_private.ekyc_finalize(uuid,uuid,uuid,jsonb,text)' THEN
      updated:=replace(updated,
        'p_payload->''checks'' IS DISTINCT FROM ''{"documentAuthenticity":true,"nfc":true,"documentDataConsistency":true,"liveness":true,"binding":true,"ownership":true,"noReplay":true}''::jsonb',
        '(p_payload->''checks'' - ''nfc'') IS DISTINCT FROM ''{"documentAuthenticity":true,"documentDataConsistency":true,"liveness":true,"binding":true,"ownership":true,"noReplay":true}''::jsonb OR jsonb_typeof(p_payload->''checks''->''nfc'') IS DISTINCT FROM ''boolean''');
      updated:=replace(updated,'v_decision:=CASE WHEN v_score>=v_policy.auto_threshold',
        'v_decision:=CASE WHEN p_payload->''checks''->''nfc''<>''true''::jsonb THEN ''RETRY_REQUIRED'' WHEN v_score>=v_policy.auto_threshold');
      updated:=replace(updated,
        'v_result:=jsonb_build_object(''success'',true,''status'',v_status,''decision'',v_decision,''verificationId'',p_session);',
        'v_result:=jsonb_build_object(''success'',true,''status'',v_status,''decision'',v_decision,''verificationId'',p_session) || CASE WHEN p_payload->''checks''->''nfc''=''false''::jsonb THEN jsonb_build_object(''reasonCode'',''KYC_NFC_ANTI_CLONING_UNVERIFIED'') ELSE ''{}''::jsonb END;');
    END IF;
    IF updated=definition THEN RAISE EXCEPTION 'Prerequisite function contract changed: %',signature; END IF;
    EXECUTE updated;
  END LOOP;
END $patch$;

REVOKE ALL ON FUNCTION tnm_private.ekyc_nfc_challenge(uuid,uuid,text),tnm_private.ekyc_nfc_read(uuid,uuid),
  tnm_private.ekyc_nfc_complete(uuid,uuid,uuid,text,text,text,integer,jsonb),tnm_private.ekyc_nfc_purge_expired(),
  tnm_private.ekyc_face_consent(uuid,uuid),tnm_private.ekyc_nfc_face_ready(uuid,uuid),
  tnm_private.ekyc_nfc_rejected(uuid,uuid,text),
  tnm_private.ekyc_hybrid_trust_gate() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.ekyc_nfc_challenge(uuid,uuid,text),tnm_private.ekyc_nfc_read(uuid,uuid),
  tnm_private.ekyc_nfc_complete(uuid,uuid,uuid,text,text,text,integer,jsonb),tnm_private.ekyc_nfc_purge_expired(),
  tnm_private.ekyc_face_consent(uuid,uuid),tnm_private.ekyc_nfc_face_ready(uuid,uuid) TO tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.ekyc_nfc_rejected(uuid,uuid,text) TO tnm_backend;
COMMIT;
