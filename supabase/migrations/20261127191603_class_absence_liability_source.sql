BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.lesson_absence_resolutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
  subject_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('learner','tutor')),
  decision text NOT NULL CHECK (decision IN ('verified_absence','not_verified','force_majeure')),
  evidence_ids uuid[] NOT NULL CHECK (cardinality(evidence_ids) BETWEEN 1 AND 10),
  decided_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),
  revision integer NOT NULL CHECK (revision >= 1),
  UNIQUE (lesson_id,actor_role,revision)
);
ALTER TABLE tnm_private.lesson_absence_resolutions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.lesson_absence_resolutions
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.class_absence_liability_rows(p_request uuid)
RETURNS TABLE (lesson_id uuid, actor_role text, state text, weight_half_units smallint)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH facts AS (
    SELECT l.id, party.role, c.absence_notice_id, c.class_termination_id, c.cancelled_at, l.starts_at, l.status,
      coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id), teaching.outcome) AS outcome,
      notice.id AS notice_id, notice.is_timely, notice.agreed, resolution.decision,
      legacy_no_show.id AS legacy_no_show_id,
      party.role='tutor' AND EXISTS (SELECT 1 FROM tnm_private.lesson_evidence e
        WHERE e.lesson_id=l.id AND e.purpose='no_show' AND e.status='ready') AS filed_no_show
    FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    CROSS JOIN LATERAL (VALUES ('learner',l.learner_id),('tutor',t.user_id)) AS party(role,account_id)
    LEFT JOIN public.lesson_cancellations c ON c.lesson_id=l.id
    LEFT JOIN tnm_private.lesson_teaching_outcomes teaching ON teaching.lesson_id=l.id
    LEFT JOIN tnm_private.lesson_absence_notices notice ON notice.lesson_id=l.id
      AND notice.actor_role=party.role AND notice.actor_account_id=party.account_id AND notice.withdrawn_at IS NULL
    LEFT JOIN LATERAL (
      SELECT d.decision FROM tnm_private.lesson_absence_resolutions d WHERE d.lesson_id=l.id
        AND d.actor_role=party.role AND d.subject_account_id=party.account_id ORDER BY d.revision DESC LIMIT 1
    ) resolution ON true
    LEFT JOIN LATERAL (
      SELECT d.id FROM tnm_private.lesson_no_show_decisions d WHERE d.lesson_id=l.id AND party.role='tutor' LIMIT 1
    ) legacy_no_show ON true
    WHERE l.request_id=p_request
  ), evaluated AS (
    SELECT facts.*, CASE
      WHEN status='cancelled' AND class_termination_id IS NOT NULL THEN 0
      WHEN decision IN ('not_verified','force_majeure') THEN 0
      WHEN decision='verified_absence' THEN CASE WHEN agreed IS TRUE THEN 0 WHEN is_timely IS TRUE THEN 1 ELSE 2 END
      WHEN legacy_no_show_id IS NOT NULL OR notice_id IS NOT NULL OR filed_no_show THEN NULL
      WHEN outcome IN ('completed','not_completed') THEN 0
      WHEN status='cancelled' AND absence_notice_id IS NOT NULL AND cancelled_at < starts_at THEN 0
      ELSE NULL END AS units
    FROM facts
  )
  SELECT id, role, CASE WHEN units IS NULL THEN 'pending' WHEN units=0 THEN 'clear' ELSE 'verified' END, units::smallint
  FROM evaluated;
$$;

CREATE FUNCTION tnm_private.adjudicate_class_absence(
  p_actor uuid,p_session uuid,p_lesson uuid,p_body jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  related record;
  r public.tutoring_requests;
  l public.lessons;
  current_revision integer;
  subject_role text;
  subject_account uuid;
  ids uuid[];
  result tnm_private.lesson_absence_resolutions;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Administrator required' USING ERRCODE='TF002';
  END IF;
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR p_body - ARRAY['subjectRole','decision','reason','expectedRevision','evidenceIds'] <> '{}'::jsonb
    OR coalesce(p_body->>'subjectRole','') NOT IN ('learner','tutor')
    OR coalesce(p_body->>'decision','') NOT IN ('verified_absence','not_verified','force_majeure')
    OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
    OR p_body->>'expectedRevision' !~ '^(0|[1-9][0-9]{0,8})$'
    OR jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string'
    OR length(btrim(p_body->>'reason')) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'An evidence-backed absence decision is required' USING ERRCODE='TF001';
  END IF;
  IF jsonb_array_length(p_body->'evidenceIds') NOT BETWEEN 1 AND 10 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value)
    WHERE value IS NULL OR value !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  ) THEN RAISE EXCEPTION 'Invalid absence evidence' USING ERRCODE='TF001'; END IF;

  SELECT s.request_id,s.learner_id,t.user_id AS tutor_account INTO related FROM public.lessons s
  JOIN public.tutor_profiles t ON t.id=s.tutor_id WHERE s.id=p_lesson;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
  PERFORM 1 FROM public.users u WHERE u.id IN(p_actor,related.learner_id,related.tutor_account) ORDER BY u.id FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.users u JOIN tnm_private.auth_v5_session_lookup(p_session) a ON a.account_id=u.id
    WHERE u.id=p_actor AND u.role='admin' AND u.status='active' AND a.role='admin' AND a.expires_at>clock_timestamp()
  ) THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='TF002'; END IF;

  r:=tnm_private.request_tuition_lock(related.request_id,false);
  SELECT s.* INTO l FROM public.lessons s WHERE s.id=p_lesson AND s.request_id=r.id FOR UPDATE;
  IF l.id IS NULL OR l.learner_id IS DISTINCT FROM r.learner_id OR l.tutor_id IS DISTINCT FROM r.tutor_id
    OR NOT EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=p_lesson) THEN
    RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003';
  END IF;
  IF r.status<>'accepted' OR clock_timestamp()<l.ends_at OR EXISTS (
    SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
    WHERE a.request_id=r.id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded'))
  ) OR EXISTS (SELECT 1 FROM public.lesson_cancellations c WHERE c.lesson_id=p_lesson AND c.class_termination_id IS NOT NULL)
  THEN RAISE EXCEPTION 'Absence fact cannot be decided at this stage' USING ERRCODE='TF004'; END IF;

  subject_role:=p_body->>'subjectRole';
  subject_account:=CASE WHEN subject_role='learner' THEN l.learner_id ELSE related.tutor_account END;
  IF EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c
    WHERE c.request_id=r.id AND clock_timestamp()>=c.closed_at+interval '24 hours')
    OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.lesson_id=p_lesson
      AND c.issue_kind='absence' AND c.responsible_account_id=subject_account AND c.responsible_role=subject_role) THEN
    RAISE EXCEPTION 'Use the existing canonical appeal for this finding' USING ERRCODE='TF004';
  END IF;
  ids:=ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value));
  IF cardinality(ids)<>(SELECT count(*) FROM tnm_private.lesson_evidence e WHERE e.id=ANY(ids)
    AND e.lesson_id=p_lesson AND e.owner_user_id IN(related.learner_id,related.tutor_account)
    AND e.status='ready' AND e.sha256 ~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'Only ready original lesson evidence may support a finding' USING ERRCODE='TF001';
  END IF;
  SELECT coalesce(max(d.revision),0) INTO current_revision FROM tnm_private.lesson_absence_resolutions d
    WHERE d.lesson_id=p_lesson AND d.actor_role=subject_role;
  IF current_revision<>(p_body->>'expectedRevision')::integer THEN
    RAISE EXCEPTION 'Absence fact revision changed' USING ERRCODE='TF004';
  END IF;
  INSERT INTO tnm_private.lesson_absence_resolutions(
    lesson_id,subject_account_id,actor_role,decision,evidence_ids,decided_by,reason,revision
  ) VALUES (p_lesson,subject_account,subject_role,p_body->>'decision',ids,p_actor,btrim(p_body->>'reason'),current_revision+1)
  RETURNING * INTO result;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'lesson.absence.verified','lessons',p_lesson,jsonb_build_object(
    'resolutionId',result.id,'subjectRole',subject_role,'decision',result.decision,'revision',result.revision));
  RETURN jsonb_build_object('lessonId',p_lesson,'resolutionId',result.id,'subjectRole',subject_role,
    'decision',result.decision,'revision',result.revision,'decidedAt',result.decided_at);
END $$;

REVOKE ALL ON FUNCTION tnm_private.class_absence_liability_rows(uuid),
  tnm_private.adjudicate_class_absence(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.adjudicate_class_absence(uuid,uuid,uuid,jsonb) TO tnm_backend;

COMMIT;
