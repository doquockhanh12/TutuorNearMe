-- A new first attempt is still closed at its deadline. An already-issued
-- intent with an unknown Storage outcome must remain retryable without a new write.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure);
  previous constant text := $old$      IF intent.deadline_at IS NOT NULL AND now_at>=intent.deadline_at THEN
        RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
      END IF;
      IF intent.upload_lease_until IS NULL OR intent.upload_lease_until<=now_at THEN$old$;
  updated constant text := $new$      IF (intent.deadline_at IS NULL OR now_at<intent.deadline_at)
        AND (intent.upload_lease_until IS NULL OR intent.upload_lease_until<=now_at) THEN$new$;
BEGIN
  IF strpos(definition, previous) = 0
    OR strpos(substr(definition, strpos(definition, previous) + length(previous)), previous) > 0 THEN
    RAISE EXCEPTION 'Unexpected homework intent definition';
  END IF;
  EXECUTE replace(definition, previous, updated);
END
$migration$;
