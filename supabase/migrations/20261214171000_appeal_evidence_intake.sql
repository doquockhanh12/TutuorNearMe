BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.lesson_evidence
  ADD COLUMN appeal_case_id uuid REFERENCES tnm_private.class_appeal_cases(id),
  DROP CONSTRAINT lesson_evidence_purpose_check;
ALTER TABLE tnm_private.lesson_evidence
  ADD CONSTRAINT lesson_evidence_purpose_check CHECK (purpose IN ('completion','response','attendance','no_show','appeal')),
  ADD CONSTRAINT lesson_evidence_appeal_scope CHECK ((purpose='appeal')=(appeal_case_id IS NOT NULL)),
  ADD CONSTRAINT lesson_evidence_appeal_ready CHECK (purpose<>'appeal' OR (status='ready' AND original_storage_etag IS NOT NULL));

CREATE TABLE tnm_private.appeal_evidence_intakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES tnm_private.class_appeal_cases(id),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id),
  owner_user_id uuid NOT NULL REFERENCES public.users(id),
  operation_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  sha256 text CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes integer CHECK (size_bytes BETWEEN 1 AND 5242880),
  published_at timestamptz,
  cleanup_retry_at timestamptz,
  cleaned_at timestamptz,
  UNIQUE (owner_user_id, operation_id),
  CHECK ((sha256 IS NULL)=(size_bytes IS NULL))
);
ALTER TABLE tnm_private.appeal_evidence_intakes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.appeal_evidence_intakes FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE INDEX appeal_evidence_intakes_case_owner ON tnm_private.appeal_evidence_intakes(case_id,owner_user_id);
CREATE INDEX appeal_evidence_intakes_cleanup ON tnm_private.appeal_evidence_intakes(expires_at,id)
  WHERE sha256 IS NOT NULL AND published_at IS NULL AND cleaned_at IS NULL;

CREATE FUNCTION tnm_private.appeal_evidence_intake(
  p_actor uuid, p_session uuid, p_lesson uuid, p_case uuid, p_action text,
  p_id uuid, p_sha text, p_size integer, p_etag text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  c tnm_private.class_appeal_cases;
  intake tnm_private.appeal_evidence_intakes;
  request public.tutoring_requests;
  reviewer_role text;
  when_checked timestamptz;
BEGIN
  IF p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true)
    OR p_id IS NULL OR p_action IS NULL OR p_action NOT IN ('reserve','prepare','record') THEN
    RAISE EXCEPTION 'Appeal evidence unavailable' USING ERRCODE='TF003';
  END IF;
  SELECT s.role INTO reviewer_role FROM tnm_private.auth_v5_session_lookup(p_session) s
    JOIN public.users u ON u.id=s.account_id AND u.status='active' AND u.role=s.role
    WHERE s.account_id=p_actor AND s.expires_at>clock_timestamp();
  IF reviewer_role NOT IN ('learner','tutor') OR reviewer_role IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    WHERE l.id=p_lesson AND ((reviewer_role='learner' AND l.learner_id=p_actor) OR (reviewer_role='tutor' AND t.user_id=p_actor))
  ) OR tnm_private.canonical_teaching_appeal_read(p_actor,p_case,p_lesson) IS NULL THEN
    RAISE EXCEPTION 'Appeal evidence unavailable' USING ERRCODE='TF003';
  END IF;

  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE id=p_case AND lesson_id=p_lesson;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appeal evidence unavailable' USING ERRCODE='TF003'; END IF;
  request := tnm_private.request_tuition_lock(c.request_id,false);
  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE id=p_case AND lesson_id=p_lesson FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    WHERE l.id=p_lesson AND l.request_id=request.id AND request.learner_id=l.learner_id AND request.tutor_id=l.tutor_id
      AND ((reviewer_role='learner' AND l.learner_id=p_actor) OR (reviewer_role='tutor' AND t.user_id=p_actor))
  ) THEN RAISE EXCEPTION 'Appeal evidence unavailable' USING ERRCODE='TF003'; END IF;

  IF p_action<>'reserve' THEN
    SELECT * INTO intake FROM tnm_private.appeal_evidence_intakes
    WHERE id=p_id AND case_id=p_case AND lesson_id=p_lesson AND owner_user_id=p_actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Appeal evidence unavailable' USING ERRCODE='TF003'; END IF;
    IF p_sha IS NULL OR p_sha !~ '^[a-f0-9]{64}$' OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 5242880 THEN
      RAISE EXCEPTION 'Invalid image' USING ERRCODE='TF001';
    END IF;
    IF intake.sha256 IS NOT NULL AND (intake.sha256<>p_sha OR intake.size_bytes<>p_size) THEN
      RAISE EXCEPTION 'Evidence cannot be replaced' USING ERRCODE='TF004';
    END IF;
    -- A confirmed replay is a read of the same immutable content, even after closing.
    IF intake.published_at IS NOT NULL THEN
      RETURN jsonb_build_object('lessonId',p_lesson,'evidenceId',intake.id,'evidenceStatus','ready');
    END IF;
  END IF;

  when_checked := clock_timestamp();
  IF c.finalized_at IS NOT NULL OR request.status<>'accepted'
    OR (c.resolved_at IS NOT NULL AND when_checked>=c.original_reconsideration_deadline_at)
    OR (p_action<>'reserve' AND when_checked>=intake.expires_at)
    OR EXISTS (SELECT 1 FROM tnm_private.request_tuition_allocations a
      JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE a.request_id=c.request_id AND (c.affects_class_totals OR a.lesson_id=c.lesson_id)
        AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded'))) THEN
    RAISE EXCEPTION 'Appeal evidence window closed' USING ERRCODE='TF004';
  END IF;

  IF p_action='reserve' THEN
    SELECT * INTO intake FROM tnm_private.appeal_evidence_intakes
      WHERE owner_user_id=p_actor AND operation_id=p_id;
    IF FOUND THEN
      IF intake.case_id<>p_case OR intake.lesson_id<>p_lesson OR (intake.published_at IS NULL AND intake.expires_at<=when_checked) THEN
        RAISE EXCEPTION 'Evidence operation changed or expired' USING ERRCODE='TF004';
      END IF;
    ELSE
      IF (SELECT count(*) FROM tnm_private.appeal_evidence_intakes i
          WHERE i.case_id=p_case AND i.owner_user_id=p_actor AND (i.published_at IS NOT NULL OR i.expires_at>when_checked))>=10 THEN
        RAISE EXCEPTION 'Appeal evidence limit reached' USING ERRCODE='TF004';
      END IF;
      INSERT INTO tnm_private.appeal_evidence_intakes(case_id,lesson_id,owner_user_id,operation_id,expires_at)
        VALUES(p_case,p_lesson,p_actor,p_id,least(when_checked+interval '10 minutes',c.original_reconsideration_deadline_at))
        RETURNING * INTO intake;
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s
      JOIN tnm_private.class_appeal_submission_evidence e ON e.submission_id=s.id
      WHERE s.case_id=p_case AND e.content_sha256=p_sha)
      OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d
        JOIN tnm_private.lesson_evidence e ON e.id=ANY(d.evidence_ids)
        WHERE d.case_id=p_case AND e.sha256=p_sha)
      OR EXISTS (SELECT 1 FROM tnm_private.lesson_evidence e
        WHERE e.appeal_case_id=p_case AND e.owner_user_id=p_actor AND e.sha256=p_sha) THEN
      RAISE EXCEPTION 'This evidence is already in the appeal' USING ERRCODE='TF001';
    END IF;
    IF p_action='prepare' THEN
      UPDATE tnm_private.appeal_evidence_intakes SET sha256=p_sha,size_bytes=p_size WHERE id=intake.id;
    ELSE
      IF intake.sha256 IS NULL OR p_etag IS NULL OR length(p_etag) NOT BETWEEN 1 AND 256
        OR p_etag ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid evidence receipt' USING ERRCODE='TF001'; END IF;
      INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,object_path,status,sha256,size_bytes,
        mime_type,uploaded_at,original_storage_etag,appeal_case_id)
      VALUES(intake.id,p_lesson,p_actor,'appeal','appeals/'||intake.id||'.png','ready',p_sha,p_size,
        'image/png',when_checked,p_etag,p_case);
      UPDATE tnm_private.appeal_evidence_intakes SET published_at=when_checked WHERE id=intake.id;
      intake.published_at := when_checked;
    END IF;
  END IF;

  RETURN jsonb_build_object('lessonId',p_lesson,'evidenceId',intake.id,
    'evidenceStatus',CASE WHEN intake.published_at IS NULL THEN 'pending' ELSE 'ready' END);
END $$;
REVOKE ALL ON FUNCTION tnm_private.appeal_evidence_intake(uuid,uuid,uuid,uuid,text,uuid,text,integer,text)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.appeal_evidence_intake(uuid,uuid,uuid,uuid,text,uuid,text,integer,text) TO tnm_backend;

-- Case-bound uploads cannot be cited in a different canonical case.
CREATE FUNCTION tnm_private.enforce_appeal_evidence_scope() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE case_id uuid; evidence_ids uuid[];
BEGIN
  IF TG_TABLE_NAME='class_appeal_submission_evidence' THEN
    SELECT s.case_id INTO case_id FROM tnm_private.class_appeal_submissions s WHERE s.id=NEW.submission_id;
    evidence_ids:=ARRAY[NEW.evidence_id];
  ELSE
    case_id:=NEW.case_id;
    evidence_ids:=NEW.evidence_ids;
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.lesson_evidence e WHERE e.id=ANY(evidence_ids)
    AND e.appeal_case_id IS NOT NULL AND e.appeal_case_id IS DISTINCT FROM case_id) THEN
    RAISE EXCEPTION 'Appeal evidence unavailable' USING ERRCODE='TF001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.enforce_appeal_evidence_scope() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE TRIGGER class_appeal_submission_evidence_scope BEFORE INSERT OR UPDATE ON tnm_private.class_appeal_submission_evidence
  FOR EACH ROW EXECUTE FUNCTION tnm_private.enforce_appeal_evidence_scope();
CREATE TRIGGER class_appeal_decision_evidence_scope BEFORE INSERT OR UPDATE ON tnm_private.class_appeal_decisions
  FOR EACH ROW EXECUTE FUNCTION tnm_private.enforce_appeal_evidence_scope();

CREATE FUNCTION tnm_private.appeal_case_evidence_metadata(p_actor uuid,p_case uuid,p_lesson uuid)
RETURNS TABLE(id uuid,status text,sha256 text,size_bytes integer,mime_type text,uploaded_at timestamptz,purpose text,"ownedByMe" boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT e.id,e.status,e.sha256,e.size_bytes,e.mime_type,e.uploaded_at,e.purpose,e.owner_user_id=p_actor
  FROM tnm_private.lesson_evidence e
  WHERE e.appeal_case_id=p_case AND e.lesson_id=p_lesson AND e.status='ready'
    AND p_actor::text=current_setting('tnm.actor_user_id',true)
    AND tnm_private.canonical_teaching_appeal_read(p_actor,p_case,p_lesson) IS NOT NULL
    AND (e.owner_user_id=p_actor OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s
      JOIN tnm_private.class_appeal_submission_evidence r ON r.submission_id=s.id
      WHERE s.case_id=p_case AND r.evidence_id=e.id AND r.content_sha256=e.sha256))
  ORDER BY e.uploaded_at,e.id;
$$;
REVOKE ALL ON FUNCTION tnm_private.appeal_case_evidence_metadata(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.appeal_case_evidence_metadata(uuid,uuid,uuid) TO tnm_backend;

-- Permission to write expired intake objects has ended before the cleanup worker claims them.
CREATE FUNCTION tnm_private.claim_expired_appeal_evidence() RETURNS TABLE(id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH candidates AS (
    SELECT i.id FROM tnm_private.appeal_evidence_intakes i WHERE i.sha256 IS NOT NULL AND i.published_at IS NULL
      AND i.cleaned_at IS NULL AND i.expires_at<=clock_timestamp()-interval '2 minutes'
      AND (i.cleanup_retry_at IS NULL OR i.cleanup_retry_at<=clock_timestamp())
    ORDER BY i.expires_at,i.id LIMIT 5 FOR UPDATE SKIP LOCKED
  )
  UPDATE tnm_private.appeal_evidence_intakes i SET cleanup_retry_at=clock_timestamp()+interval '5 minutes'
    FROM candidates c WHERE i.id=c.id RETURNING i.id;
$$;
CREATE FUNCTION tnm_private.complete_expired_appeal_evidence(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE tnm_private.appeal_evidence_intakes SET cleaned_at=clock_timestamp()
    WHERE id=p_id AND published_at IS NULL AND cleaned_at IS NULL AND cleanup_retry_at IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION tnm_private.claim_expired_appeal_evidence(),tnm_private.complete_expired_appeal_evidence(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.claim_expired_appeal_evidence(),tnm_private.complete_expired_appeal_evidence(uuid) TO tnm_backend;

COMMIT;
