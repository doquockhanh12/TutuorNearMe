BEGIN;

CREATE OR REPLACE FUNCTION tnm_private.appeal_actor_ready() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
      AND status='active' AND role IN ('learner','tutor')
  )
$$;
REVOKE ALL ON FUNCTION tnm_private.appeal_actor_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.appeal_actor_ready() TO tnm_backend;

GRANT SELECT(id,code,reporter_id,target_user_id,category,status,created_at) ON public.issues TO tnm_backend;
GRANT SELECT(id,issue_id,appellant_id,reason,content,status,review_note,reviewed_at,created_at),
  INSERT(issue_id,appellant_id,reason,content,truthful_declared) ON public.appeals TO tnm_backend;
GRANT SELECT(id,appeal_id,user_id,content,truthful_declared,created_at),
  INSERT(appeal_id,user_id,content,truthful_declared) ON public.appeal_responses TO tnm_backend;
GRANT SELECT(id,appeal_id,response_id,submitted_by,kind,external_url,description,created_at),
  INSERT(appeal_id,response_id,submitted_by,kind,external_url,description)
  ON public.appeal_evidence TO tnm_backend;

DROP POLICY IF EXISTS tnm_appeal_participant_issue_read ON public.issues;
CREATE POLICY tnm_appeal_participant_issue_read ON public.issues FOR SELECT TO tnm_backend
  USING (tnm_private.appeal_actor_ready() AND current_setting('tnm.actor_user_id',true)::uuid IN (reporter_id,target_user_id));

DROP POLICY IF EXISTS tnm_appeal_participant_read ON public.appeals;
CREATE POLICY tnm_appeal_participant_read ON public.appeals FOR SELECT TO tnm_backend
  USING (tnm_private.appeal_actor_ready() AND EXISTS (
    SELECT 1 FROM public.issues i WHERE i.id=appeals.issue_id
      AND current_setting('tnm.actor_user_id',true)::uuid IN (appeals.appellant_id,i.reporter_id,i.target_user_id)
  ));
DROP POLICY IF EXISTS tnm_appeal_target_create ON public.appeals;
CREATE POLICY tnm_appeal_target_create ON public.appeals FOR INSERT TO tnm_backend
  WITH CHECK (tnm_private.appeal_actor_ready() AND appellant_id=current_setting('tnm.actor_user_id',true)::uuid
    AND EXISTS (SELECT 1 FROM public.issues i WHERE i.id=appeals.issue_id AND i.target_user_id=appellant_id));

DROP POLICY IF EXISTS tnm_appeal_participant_response_read ON public.appeal_responses;
CREATE POLICY tnm_appeal_participant_response_read ON public.appeal_responses FOR SELECT TO tnm_backend
  USING (tnm_private.appeal_actor_ready() AND EXISTS (
    SELECT 1 FROM public.appeals a JOIN public.issues i ON i.id=a.issue_id
    WHERE a.id=appeal_responses.appeal_id
      AND current_setting('tnm.actor_user_id',true)::uuid IN (a.appellant_id,i.reporter_id,i.target_user_id)
  ));
DROP POLICY IF EXISTS tnm_appeal_party_response_create ON public.appeal_responses;
CREATE POLICY tnm_appeal_party_response_create ON public.appeal_responses FOR INSERT TO tnm_backend
  WITH CHECK (tnm_private.appeal_actor_ready() AND user_id=current_setting('tnm.actor_user_id',true)::uuid
    AND EXISTS (SELECT 1 FROM public.appeals a JOIN public.issues i ON i.id=a.issue_id
      WHERE a.id=appeal_responses.appeal_id AND a.status IN ('pending','in_review')
        AND user_id IN (a.appellant_id,i.reporter_id,i.target_user_id)));

DROP POLICY IF EXISTS tnm_appeal_participant_evidence_read ON public.appeal_evidence;
CREATE POLICY tnm_appeal_participant_evidence_read ON public.appeal_evidence FOR SELECT TO tnm_backend
  USING (tnm_private.appeal_actor_ready() AND EXISTS (
    SELECT 1 FROM public.appeals a JOIN public.issues i ON i.id=a.issue_id
    WHERE a.id=appeal_evidence.appeal_id
      AND current_setting('tnm.actor_user_id',true)::uuid IN (a.appellant_id,i.reporter_id,i.target_user_id)
  ));
DROP POLICY IF EXISTS tnm_appeal_party_link_create ON public.appeal_evidence;
CREATE POLICY tnm_appeal_party_link_create ON public.appeal_evidence FOR INSERT TO tnm_backend
  WITH CHECK (tnm_private.appeal_actor_ready() AND submitted_by=current_setting('tnm.actor_user_id',true)::uuid
    AND kind='link' AND storage_key IS NULL AND external_url IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.appeals a JOIN public.issues i ON i.id=a.issue_id
      WHERE a.id=appeal_evidence.appeal_id AND a.status IN ('pending','in_review')
        AND current_setting('tnm.actor_user_id',true)::uuid IN (a.appellant_id,i.reporter_id,i.target_user_id)
        AND ((response_id IS NULL AND submitted_by=a.appellant_id) OR EXISTS (
          SELECT 1 FROM public.appeal_responses r WHERE r.id=appeal_evidence.response_id
            AND r.appeal_id=appeal_evidence.appeal_id AND r.user_id=submitted_by))));

DO $$
DECLARE previous_check text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO STRICT previous_check
  FROM pg_constraint
  WHERE conrelid='public.core_api_mutation_receipts'::regclass
    AND conname='core_api_mutation_receipts_operation_kind_check';
  IF previous_check IS NOT NULL THEN
    ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
    EXECUTE format('ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind IN (''appeal_create'',''appeal_response''))',previous_check);
  END IF;
END $$;

COMMIT;
