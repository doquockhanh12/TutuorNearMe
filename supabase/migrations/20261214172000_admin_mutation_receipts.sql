BEGIN;
SET LOCAL lock_timeout = '5s';

-- These existing Admin commands record their operation in the same transaction as the audited change.
DO $migration$
DECLARE
  predicate text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO STRICT predicate
    FROM pg_constraint
    WHERE conrelid = 'public.core_api_mutation_receipts'::regclass
      AND conname = 'core_api_mutation_receipts_operation_kind_check';

  ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
  EXECUTE format(
    'ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind IN (%L, %L, %L))',
    predicate, 'admin.user.status', 'admin.tutor.review', 'admin.report.resolve'
  );
END $migration$;

COMMIT;
