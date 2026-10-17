BEGIN;
SET LOCAL lock_timeout='5s';
CREATE FUNCTION tnm_private.lesson_evidence_access(p_actor uuid,p_lesson uuid,p_evidence uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e tnm_private.lesson_evidence%ROWTYPE;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT tnm_private.lesson_workflow_access(p_actor,p_lesson) THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
 SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=p_evidence AND lesson_id=p_lesson AND status='ready'
  AND (owner_user_id=p_actor OR EXISTS(SELECT 1 FROM tnm_private.lesson_completion_evidence WHERE evidence_id=p_evidence)
   OR EXISTS(SELECT 1 FROM tnm_private.lesson_dispute_evidence WHERE evidence_id=p_evidence));
 IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.evidence.read','lessons',p_lesson,
  jsonb_build_object('namespace','lesson-evidence-v1','evidenceId',p_evidence));
 RETURN jsonb_build_object('object_path',e.object_path);
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) TO tnm_backend;
-- Accepted proof, assessments, allocations and decisions are append-only, including against accidental maintenance updates.
CREATE FUNCTION tnm_private.lesson_proof_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Accepted evidence and financial attribution are immutable' USING ERRCODE='23514'; END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_proof_immutable() FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE TRIGGER lesson_evidence_frozen BEFORE UPDATE OR DELETE ON tnm_private.lesson_evidence
 FOR EACH ROW WHEN(OLD.status='ready') EXECUTE FUNCTION tnm_private.lesson_proof_immutable();
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['lesson_completion_evidence','lesson_completion_assessments','lesson_dispute_evidence','lesson_dispute_decisions','tutor_earning_lots','payout_earning_allocations'] LOOP
  EXECUTE format('CREATE TRIGGER proof_append_only BEFORE UPDATE OR DELETE ON tnm_private.%I FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable()',n);
 END LOOP;
END $$;
COMMIT;
