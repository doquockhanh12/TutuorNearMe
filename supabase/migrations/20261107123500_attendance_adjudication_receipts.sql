BEGIN;
SET LOCAL lock_timeout='5s';
-- Preserve every previously allowed operation; admit only the five existing
-- TutorEvaluationService commands omitted by the old receipt CHECK.
DO $$
DECLARE predicate text;
BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO STRICT predicate FROM pg_constraint
 WHERE conrelid='public.core_api_mutation_receipts'::regclass AND conname='core_api_mutation_receipts_operation_kind_check';
 ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
 EXECUTE format('ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind::text = ANY (ARRAY[''lesson.attendance-decision'',''lesson.attendance-appeal'',''lesson.no-show-decision'',''lesson.no-show-appeal'',''tutor.class.evaluate'']::text[]))',predicate);
END $$;
COMMIT;
