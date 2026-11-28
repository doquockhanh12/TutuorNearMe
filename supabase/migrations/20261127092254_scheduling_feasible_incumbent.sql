CREATE OR REPLACE FUNCTION tnm_private.complete_scheduling_batch(p_batch uuid, p_lease uuid, p_result jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM tnm_private.assert_scheduling_lease(p_batch, p_lease);

  IF jsonb_typeof(p_result->'provenOptimal') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_result->'winnerIds') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid scheduling result' USING ERRCODE = 'TS005';
  END IF;

  IF (p_result->'provenOptimal' = 'false'::jsonb AND jsonb_array_length(p_result->'winnerIds') = 0)
     OR EXISTS (
       SELECT 1 FROM jsonb_array_elements_text(p_result->'winnerIds') AS winner(id)
       WHERE NOT EXISTS (
         SELECT 1 FROM tnm_private.scheduling_candidates c
         JOIN public.tutoring_requests r ON r.id = c.request_id
         WHERE c.batch_id = p_batch AND r.id::text = winner.id AND r.status = 'accepted'
       )
     )
     OR EXISTS (
       SELECT 1 FROM tnm_private.scheduling_candidates c
       JOIN public.tutoring_requests r ON r.id = c.request_id
       WHERE c.batch_id = p_batch AND r.status = 'accepted'
         AND NOT ((p_result->'winnerIds') ? r.id::text)
     ) THEN
    RAISE EXCEPTION 'Fully committed feasible batch result required' USING ERRCODE = 'TS005';
  END IF;

  UPDATE tnm_private.scheduling_batches
     SET status = 'completed', result = p_result, error_code = NULL, lease_token = NULL, lease_until = NULL
   WHERE id = p_batch;
END;
$$;
