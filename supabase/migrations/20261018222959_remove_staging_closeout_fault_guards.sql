-- Remove only the temporary instrumentation installed for the completed live checks.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_config WHERE project_ref='gxplhjprdiomwdrmjwge' AND enabled)
 THEN RAISE EXCEPTION 'Designated Staging sandbox required'; END IF;
END $$;
DROP TRIGGER closeout_first_ledger_leg ON public.ledger_entries;
DROP TRIGGER closeout_later_ledger_leg ON public.ledger_entries;
DROP TRIGGER closeout_receipt_insertion ON public.core_api_mutation_receipts;
DROP TRIGGER closeout_first_escrow_allocation ON tnm_private.request_tuition_allocations;
DROP TRIGGER closeout_final_precommit ON tnm_private.request_tuition_reservations;
DROP FUNCTION tnm_private.closeout_fault_guard();
COMMIT;
