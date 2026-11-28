BEGIN;
SET LOCAL lock_timeout = '5s';

-- A Lesson's completion window and the class-wide appeal window are separate.
-- After final posting, the runtime intake also checks the allocation state.
CREATE FUNCTION tnm_private.teaching_appeal_time_allowed(
  p_now timestamptz,p_opens timestamptz,p_deadline timestamptz,p_closed timestamptz
) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT coalesce(
    (p_closed IS NULL OR p_now<p_closed+interval '24 hours')
    AND ((p_now>=p_opens AND p_now<p_deadline) OR (p_closed IS NOT NULL AND p_now>=p_closed)),
    false);
$$;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)'::regprocedure);
  marker constant text := 'OR now_at < w.opens_at OR now_at >= w.deadline_at THEN';
BEGIN
  IF length(definition)-length(replace(definition,marker,''))<>length(marker) THEN
    RAISE EXCEPTION 'Unexpected teaching appeal intake deadline';
  END IF;
  EXECUTE replace(definition,marker,$new$OR NOT tnm_private.teaching_appeal_time_allowed(
      now_at,w.opens_at,w.deadline_at,
      (SELECT c.closed_at FROM tnm_private.class_financial_closeouts c WHERE c.request_id=parent_id)
    ) THEN$new$);
END $migration$;

-- Read only the currently available original teaching issue for a known Lesson,
-- preserving opaque IDs and participant visibility in the generic Appeals API.
CREATE FUNCTION tnm_private.teaching_appeal_issue(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'id',l.id,'lessonId',l.id,'requestId',l.request_id,'category','teaching_outcome',
    'expectedRevision',w.revision,'completionOpensAt',w.opens_at,'completionDeadlineAt',w.deadline_at,
    'classAppealDeadlineAt',c.closed_at+interval '24 hours'
  )
  FROM public.lessons l
  JOIN public.tutoring_requests q ON q.id=l.request_id AND q.status='accepted'
  JOIN tnm_private.lesson_completion_windows w ON w.lesson_id=l.id
  LEFT JOIN tnm_private.class_financial_closeouts c ON c.request_id=l.request_id
  WHERE l.id=p_lesson AND l.status IN ('scheduled','in_progress','completed')
    AND p_actor::text=current_setting('tnm.actor_user_id',true)
    AND tnm_private.lesson_workflow_access(p_actor,l.id)
    AND tnm_private.teaching_appeal_time_allowed(statement_timestamp(),w.opens_at,w.deadline_at,c.closed_at)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_disputes d WHERE d.lesson_id=l.id)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases a
      WHERE a.request_id=l.request_id AND a.lesson_id=l.id AND a.issue_kind='teaching_outcome' AND a.resolved_at IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE a.request_id=l.request_id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded'))
    );
$$;

REVOKE ALL ON FUNCTION tnm_private.teaching_appeal_time_allowed(timestamptz,timestamptz,timestamptz,timestamptz),
  tnm_private.teaching_appeal_issue(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.teaching_appeal_issue(uuid,uuid) TO tnm_backend;

COMMIT;
