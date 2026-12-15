BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  definition text := replace(pg_get_functiondef('tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)'::regprocedure),chr(13),'');
  original constant text := $old$  IF NOT FOUND OR w.request_id <> parent_id OR r.status <> 'accepted' OR l.status NOT IN ('scheduled', 'in_progress', 'completed')
    OR w.revision <> (p_body->>'expectedRevision')::numeric OR NOT tnm_private.teaching_appeal_time_allowed(
      now_at,w.opens_at,w.deadline_at,
      (SELECT c.closed_at FROM tnm_private.class_financial_closeouts c WHERE c.request_id=parent_id)
    ) THEN
    RAISE EXCEPTION 'Teaching appeal window changed or is closed' USING ERRCODE = 'TF004';
  END IF;$old$;
  replacement constant text := $new$  IF NOT FOUND OR w.request_id <> parent_id OR r.status <> 'accepted' OR l.status NOT IN ('scheduled', 'in_progress', 'completed')
    OR w.revision <> (p_body->>'expectedRevision')::numeric THEN
    RAISE EXCEPTION 'Teaching appeal window changed or is closed' USING ERRCODE = 'TF004';
  END IF;
  IF NOT tnm_private.teaching_appeal_time_allowed(
      now_at,w.opens_at,w.deadline_at,
      (SELECT c.closed_at FROM tnm_private.class_financial_closeouts c WHERE c.request_id=parent_id)
    ) THEN
    IF EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c
        WHERE c.request_id=parent_id AND now_at>=c.closed_at+interval '24 hours')
      AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_disputes d WHERE d.lesson_id=p_lesson)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases c
        WHERE c.request_id=parent_id AND c.issue_kind='teaching_outcome' AND c.subject_id=p_lesson
          AND c.responsible_account_id IS NULL AND c.responsible_role IS NULL) THEN
      RAISE EXCEPTION 'The class dispute window has closed' USING ERRCODE = 'TF013';
    END IF;
    RAISE EXCEPTION 'Teaching appeal window changed or is closed' USING ERRCODE = 'TF004';
  END IF;$new$;
BEGIN
  IF length(definition)-length(replace(definition,original,''))<>length(original) THEN
    RAISE EXCEPTION 'Unexpected teaching appeal intake conditions';
  END IF;
  EXECUTE replace(definition,original,replacement);
END $migration$;

COMMIT;
