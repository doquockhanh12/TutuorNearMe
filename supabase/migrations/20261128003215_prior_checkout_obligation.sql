BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.require_tutor_prior_checkout(
  p_tutor_account uuid, p_group_start timestamptz, p_group uuid[]
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.tutor_profiles t
    JOIN public.lessons prior ON prior.tutor_id = t.id
    LEFT JOIN tnm_private.lesson_completion_windows w ON w.lesson_id = prior.id
    LEFT JOIN public.lessons boundary ON boundary.id = coalesce(
      w.group_lesson_ids[cardinality(w.group_lesson_ids)], prior.id)
    WHERE t.user_id = p_tutor_account
      AND prior.starts_at < p_group_start AND prior.id <> ALL(p_group)
      AND prior.status IN ('scheduled', 'in_progress')
      AND tnm_private.lesson_adjudicated_teaching_outcome(prior.id) IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = prior.id
          AND c.status IN ('completion_confirmed', 'resolved_release', 'resolved_refund')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM (VALUES ('learner', prior.learner_id), ('tutor', p_tutor_account)) party(role, account_id)
        LEFT JOIN LATERAL tnm_private.class_absence_appeal_verdict(prior.id, party.role, party.account_id)
          verdict ON true
        WHERE CASE WHEN verdict.finalized_at IS NOT NULL THEN verdict.outcome ELSE coalesce(
          (SELECT a.decision FROM tnm_private.lesson_absence_resolutions a
            WHERE a.lesson_id = prior.id AND a.actor_role = party.role AND a.subject_account_id = party.account_id
            ORDER BY a.revision DESC LIMIT 1),
          (SELECT CASE WHEN n.decision = 'verified' THEN 'verified_absence' END
            FROM tnm_private.lesson_no_show_decisions n
            WHERE party.role = 'tutor' AND n.lesson_id = prior.id AND n.tutor_user_id = p_tutor_account
            ORDER BY n.revision DESC LIMIT 1)
        ) END = 'verified_absence'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM tnm_private.lesson_attendance_effective_events e
        JOIN tnm_private.lesson_attendance_events raw ON raw.id = e.id
        LEFT JOIN tnm_private.lesson_attendance_captures capture ON capture.id = raw.capture_id
        WHERE e.lesson_id = boundary.id AND e.tutor_user_id = p_tutor_account
          AND e.event_type = 'check_out' AND e.verification_result = 'verified'
          AND e.recorded_at >= boundary.ends_at AND e.recorded_at <= clock_timestamp()
          AND (
            capture.group_lesson_ids[1] = w.group_lesson_ids[1]
            OR (capture.group_lesson_ids IS NULL AND cardinality(w.group_lesson_ids) = 1)
            OR w.lesson_id IS NULL
          )
      )
  ) THEN
    RAISE EXCEPTION 'An earlier lesson still has a checkout obligation' USING ERRCODE = 'AT014';
  END IF;
END $$;

REVOKE ALL ON FUNCTION tnm_private.require_tutor_prior_checkout(uuid,timestamptz,uuid[])
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

DO $migration$
DECLARE
  definition text := pg_get_functiondef(
    'tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure);
  marker text;
BEGIN
  -- The capture RPC already takes the tutor account lock before reading schedule state.
  marker := $src$  IF p_body->>'eventType'='check_out' AND clock_timestamp()<l.ends_at THEN$src$;
  IF strpos(definition, marker) = 0 THEN RAISE EXCEPTION 'Unexpected attendance intent guard'; END IF;
  definition := replace(definition, marker, $src$  IF p_body->>'eventType'='check_in' THEN
   PERFORM tnm_private.require_tutor_prior_checkout(p_actor,first_start,coalesce(w.group_lesson_ids,ARRAY[p_lesson]));
  END IF;
$src$ || marker);
  marker := $src$ ELSIF p_action='prepare' THEN$src$;
  IF strpos(definition, marker) = 0 THEN RAISE EXCEPTION 'Unexpected attendance prepare guard'; END IF;
  definition := replace(definition, marker, marker || $src$
  IF c.event_type='check_in' THEN
   PERFORM tnm_private.require_tutor_prior_checkout(p_actor,first_start,coalesce(w.group_lesson_ids,ARRAY[p_lesson]));
  END IF;$src$);
  marker := $src$ ELSIF p_action='complete' THEN$src$;
  IF strpos(definition, marker) = 0 THEN RAISE EXCEPTION 'Unexpected attendance completion guard'; END IF;
  definition := replace(definition, marker, marker || $src$
  IF c.event_type='check_in' THEN
   PERFORM tnm_private.require_tutor_prior_checkout(p_actor,first_start,coalesce(w.group_lesson_ids,ARRAY[p_lesson]));
  END IF;$src$);
  EXECUTE definition;
END $migration$;

COMMIT;
