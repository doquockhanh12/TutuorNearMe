BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION tnm_private.lesson_participant_status(p_actor uuid,p_lesson uuid)
RETURNS TABLE(id uuid,status text,outcome text,outcome_at timestamptz,completed_at timestamptz,physically_cancelled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT l.id,
    CASE WHEN l.status='cancelled' THEN l.status::text
         WHEN fact.outcome='completed' THEN 'completed'
         WHEN fact.outcome='not_completed' THEN 'cancelled'
         ELSE l.status::text END,
    fact.outcome,fact.outcome_at,
    CASE WHEN l.status='cancelled' THEN l.completed_at
         WHEN fact.outcome='completed' THEN fact.outcome_at
         WHEN fact.outcome='not_completed' THEN NULL
         ELSE l.completed_at END,
    l.status='cancelled'
  FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN public.users actor ON actor.id=p_actor AND actor.status='active'
    AND ((actor.role='learner' AND l.learner_id=actor.id) OR (actor.role='tutor' AND t.user_id=actor.id))
  LEFT JOIN tnm_private.lesson_teaching_outcomes original ON original.lesson_id=l.id
  LEFT JOIN LATERAL (
    SELECT d.outcome,c.finalized_at FROM tnm_private.class_appeal_cases c
    JOIN tnm_private.class_appeal_decisions d ON d.case_id=c.id
      AND d.phase=CASE WHEN c.reopened_at IS NULL THEN 'initial' ELSE 'final' END
      AND d.outcome IN ('completed','not_completed')
    WHERE c.request_id=l.request_id AND c.issue_kind='teaching_outcome'
      AND c.lesson_id=l.id AND c.subject_id=l.id AND c.responsible_account_id IS NULL AND c.finalized_at IS NOT NULL
  ) verdict ON true
  CROSS JOIN LATERAL (VALUES(coalesce(verdict.outcome,original.outcome),
    coalesce(verdict.finalized_at,original.recorded_at))) fact(outcome,outcome_at)
  WHERE l.id=p_lesson AND p_actor::text=current_setting('tnm.actor_user_id',true);
$$;
REVOKE ALL ON FUNCTION tnm_private.lesson_participant_status(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_participant_status(uuid,uuid) TO tnm_backend;

COMMIT;
