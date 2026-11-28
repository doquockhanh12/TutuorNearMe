BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.class_terminations
  ADD COLUMN evidence_refs uuid[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(evidence_refs)<=10 AND array_position(evidence_refs,NULL) IS NULL);

-- Extend the existing request transaction while preserving consent, cutoff, and posting behavior.
DO $migration$
DECLARE
  definition text:=replace(pg_get_functiondef('tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb)'::regprocedure),chr(13),'');
  patch text[];
BEGIN
  FOREACH patch SLICE 1 IN ARRAY ARRAY[
    ARRAY[$source$  activate boolean := false;$source$,
          $new$  activate boolean := false;
  evidence_refs uuid[] := '{}';$new$],
    ARRAY[$source$SELECT r.learner_id, t.user_id AS tutor_account_id INTO link$source$,
          $new$SELECT r.learner_id, r.tutor_id, t.user_id AS tutor_account_id INTO link$new$],
    ARRAY[$source$(p_body - 'reason') <> '{}'::jsonb$source$,
          $new$(p_body - ARRAY['reason','evidenceRefs']) <> '{}'::jsonb
        OR (p_body ? 'evidenceRefs' AND jsonb_typeof(p_body->'evidenceRefs') IS DISTINCT FROM 'array')$new$],
    ARRAY[$source$      INSERT INTO tnm_private.class_terminations ($source$,
          $new$      IF coalesce(jsonb_array_length(p_body->'evidenceRefs'),0)>10 OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceRefs') AS item(ref)
        WHERE ref IS NULL OR ref !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      ) THEN RAISE EXCEPTION 'Invalid class termination evidence' USING ERRCODE='CT001'; END IF;
      evidence_refs:=ARRAY(SELECT ref::uuid FROM jsonb_array_elements_text(p_body->'evidenceRefs') AS item(ref));
      IF cardinality(evidence_refs)<>(SELECT count(DISTINCT e.sha256)
        FROM tnm_private.lesson_evidence e JOIN public.lessons l ON l.id=e.lesson_id
        WHERE e.id=ANY(evidence_refs) AND l.request_id=p_request
          AND l.learner_id=link.learner_id AND l.tutor_id=link.tutor_id AND e.owner_user_id=p_actor
          AND e.status='ready' AND e.sha256 ~ '^[a-f0-9]{64}$') THEN
        RAISE EXCEPTION 'Invalid class termination evidence' USING ERRCODE='CT001';
      END IF;
      INSERT INTO tnm_private.class_terminations ($new$],
    ARRAY[$source$request_id, requested_by, requested_role, reason, requested_at, response_deadline, voluntary_cutoff$source$,
          $new$request_id, requested_by, requested_role, reason, requested_at, response_deadline, voluntary_cutoff, evidence_refs$new$],
    ARRAY[$source$least(server_now + interval '24 hours', cutoff), cutoff)$source$,
          $new$least(server_now + interval '24 hours', cutoff), cutoff, evidence_refs)$new$],
    ARRAY[$source$'id', termination.id, 'requestedRole', termination.requested_role, 'reason', termination.reason,$source$,
          $new$'id', termination.id, 'requestedRole', termination.requested_role, 'reason', termination.reason,
    'evidenceRefs', termination.evidence_refs,$new$]
  ] LOOP
    IF (length(definition)-length(replace(definition,patch[1],'')))/length(patch[1])<>1 THEN
      RAISE EXCEPTION 'Unexpected class termination contract: %',left(patch[1],100);
    END IF;
    definition:=replace(definition,patch[1],patch[2]);
  END LOOP;
  EXECUTE definition;
END $migration$;

COMMIT;
