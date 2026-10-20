-- Temporary, fail-only instrumentation for this exact Staging fixture run.
-- A follow-up migration removes these triggers after the live rollback checks.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_config WHERE project_ref='axluynjbepziayabjlnv' AND enabled)
 THEN RAISE EXCEPTION 'Designated Staging sandbox required'; END IF;
END $$;
CREATE FUNCTION tnm_private.closeout_fault_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE point text:=current_setting('tnm.closeout_fault_point',true);
 v_request uuid; actor_id uuid; data jsonb; n integer:=0; hit boolean:=false;
BEGIN
 IF session_user<>'tnm_backend' OR point IS NULL OR point='' OR
   current_setting('tnm.closeout_run',true) IS DISTINCT FROM 'p0-closeout-20261019T052200' OR
   clock_timestamp()>timestamptz '2026-10-19 00:00:00+00' THEN RETURN NEW; END IF;
 v_request:=nullif(current_setting('tnm.closeout_request',true),'')::uuid;
 actor_id:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid;
 IF actor_id IS NULL OR actor_id NOT IN('1771de63-1625-4a9e-9e20-6f968b706e87'::uuid,'4cb0c45a-4b1f-4dd1-af35-8213e3722af0'::uuid) OR
   NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_config WHERE project_ref='axluynjbepziayabjlnv' AND enabled) OR
   NOT EXISTS(SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
    WHERE r.id=v_request AND r.learner_id='1771de63-1625-4a9e-9e20-6f968b706e87'::uuid
    AND t.user_id='4cb0c45a-4b1f-4dd1-af35-8213e3722af0'::uuid
    AND r.goal LIKE 'p0-closeout-20261019T052200:db-fault%') THEN RETURN NEW; END IF;
 data:=to_jsonb(NEW);
 IF TG_TABLE_NAME='ledger_entries' AND EXISTS(SELECT 1 FROM public.ledger_transactions x
   WHERE x.id=(data->>'transaction_id')::uuid AND x.reference_id=v_request AND x.transaction_type='escrow_hold') THEN
   SELECT count(*) INTO n FROM public.ledger_entries WHERE transaction_id=(data->>'transaction_id')::uuid;
   hit:=(point='first-ledger-leg' AND TG_WHEN='BEFORE' AND n=1)
     OR (point='later-ledger-leg' AND TG_WHEN='AFTER' AND n=2);
 ELSIF TG_TABLE_NAME='core_api_mutation_receipts' THEN
   hit:=point='receipt-insertion' AND data->>'actor_user_id'=actor_id::text
    AND data->>'operation_kind'='request_tuition_funding' AND data->'response'->>'requestId'=v_request::text;
   n:=CASE WHEN hit THEN 1 ELSE 0 END;
 ELSIF TG_TABLE_NAME='request_tuition_allocations' AND data->>'request_id'=v_request::text THEN
   SELECT count(*) INTO n FROM tnm_private.request_tuition_allocations a WHERE a.request_id=v_request;
   hit:=point='first-escrow-allocation' AND n=1;
 ELSIF TG_TABLE_NAME='request_tuition_reservations' AND data->>'request_id'=v_request::text THEN
   hit:=point='final-precommit';
   n:=CASE WHEN EXISTS(SELECT 1 FROM public.core_api_mutation_receipts c WHERE c.actor_user_id=actor_id
    AND c.operation_kind='request_tuition_funding' AND c.response->>'requestId'=v_request::text) THEN 1 ELSE 0 END;
   hit:=hit AND n=1;
 END IF;
 IF hit THEN RAISE EXCEPTION 'TNM_CLOSEOUT_FAULT:%:%',point,n USING ERRCODE='P9F01'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.closeout_fault_guard() FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
CREATE TRIGGER closeout_first_ledger_leg BEFORE INSERT ON public.ledger_entries
 FOR EACH ROW EXECUTE FUNCTION tnm_private.closeout_fault_guard();
CREATE TRIGGER closeout_later_ledger_leg AFTER INSERT ON public.ledger_entries
 FOR EACH ROW EXECUTE FUNCTION tnm_private.closeout_fault_guard();
CREATE TRIGGER closeout_receipt_insertion AFTER INSERT ON public.core_api_mutation_receipts
 FOR EACH ROW EXECUTE FUNCTION tnm_private.closeout_fault_guard();
CREATE TRIGGER closeout_first_escrow_allocation AFTER INSERT ON tnm_private.request_tuition_allocations
 FOR EACH ROW EXECUTE FUNCTION tnm_private.closeout_fault_guard();
CREATE CONSTRAINT TRIGGER closeout_final_precommit AFTER INSERT ON tnm_private.request_tuition_reservations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tnm_private.closeout_fault_guard();
COMMIT;
