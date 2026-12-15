BEGIN;
SET LOCAL lock_timeout = '5s';

-- An active class can have many lessons but no closeout yet. Avoid planning
-- and evaluating the liability checks until the required inner join can match.
-- Keep the actor guard first, and keep every eligibility check in the full query.
DO $migration$
DECLARE
  original text := replace(pg_get_functiondef(
    'tnm_private.tutor_class_closeout_facts(uuid,uuid)'::regprocedure), chr(13), '');
  anchor constant text := $body$  RETURN QUERY
  SELECT r.id, f.session_count,$body$;
  guard constant text := $body$  IF NOT EXISTS (
    SELECT 1
    FROM tnm_private.class_financial_closeouts c
    JOIN public.tutoring_requests r ON r.id=c.request_id
    JOIN public.tutor_profiles t ON t.id=r.tutor_id
    WHERE t.user_id=p_actor AND (p_request IS NULL OR r.id=p_request)
  ) THEN
    RETURN;
  END IF;

$body$;
BEGIN
  IF length(original) - length(replace(original, anchor, '')) <> length(anchor)
    OR strpos(original, 'JOIN tnm_private.class_financial_closeouts closeout ON closeout.request_id=r.id') = 0
    OR strpos(original, guard) > 0 THEN
    RAISE EXCEPTION 'Unexpected tutor closeout facts definition';
  END IF;
  EXECUTE replace(original, anchor, guard || anchor);
END $migration$;

COMMIT;
