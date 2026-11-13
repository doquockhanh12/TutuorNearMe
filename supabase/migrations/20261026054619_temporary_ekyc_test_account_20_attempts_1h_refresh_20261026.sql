DO $$
DECLARE definition text;
BEGIN
  definition := pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure);
  IF (length(definition)-length(replace(definition,'2026-10-26 05:40:46.412+00','')))/length('2026-10-26 05:40:46.412+00') <> 3
    OR (length(definition)-length(replace(definition,'2026-10-26 04:40:46.412+00','')))/length('2026-10-26 04:40:46.412+00') <> 1
  THEN RAISE EXCEPTION 'Unexpected eKYC limit function definition'; END IF;
  definition := replace(definition,'2026-10-26 05:40:46.412+00','2026-10-26 06:46:03.797+00');
  definition := replace(definition,'2026-10-26 04:40:46.412+00','2026-10-26 05:46:03.797+00');
  EXECUTE definition;
END $$;
