-- Fence request-level tuition allocations until the authoritative class closeout,
-- appeal dependency and exact multi-entry posting are integrated. Legacy escrows
-- without a request reservation retain their existing behavior.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  definition text;
  marker text;
  replacement text;
BEGIN
  -- The legacy poller must not repeatedly select fenced classes before LIMIT,
  -- which would starve unrelated legacy escrows.
  definition := pg_get_functiondef('tnm_private.finalize_due_lesson_escrows(integer)'::regprocedure);
  marker := 'AND tnm_private.held_lesson_escrow_valid(l.id)';
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected legacy finalizer definition';
  END IF;
  replacement := marker || $sql$
  AND NOT EXISTS (SELECT 1 FROM tnm_private.request_tuition_reservations fence WHERE fence.request_id=l.request_id)$sql$;
  EXECUTE replace(definition, marker, replacement);

  -- Other workflow entrypoints can invoke the finalizer directly. Serialize with
  -- reservation creation using the existing participant lock order, then defer
  -- only the financial posting; the confirmed teaching outcome may still persist.
  definition := pg_get_functiondef('tnm_private.lesson_escrow_finalize(uuid,uuid,text)'::regprocedure);
  marker := ' PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user_id,p_actor) ORDER BY id FOR UPDATE;';
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected legacy lesson finalizer definition';
  END IF;
  replacement := marker || $sql$
 IF EXISTS (SELECT 1 FROM tnm_private.request_tuition_reservations fence WHERE fence.request_id=l.request_id) THEN
  RETURN;
 END IF;$sql$;
  EXECUTE replace(definition, marker, replacement);

  -- Cancelled-lesson refunds use a separate legacy worker branch.
  definition := pg_get_functiondef('tnm_private.refund_cancelled_lesson_escrow(uuid)'::regprocedure);
  marker := ' PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user_id) ORDER BY id FOR UPDATE;';
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected legacy cancellation refund definition';
  END IF;
  replacement := marker || $sql$
 IF EXISTS (SELECT 1 FROM tnm_private.request_tuition_reservations fence WHERE fence.request_id=l.request_id) THEN
  RETURN false;
 END IF;$sql$;
  EXECUTE replace(definition, marker, replacement);

  -- PaymentsService rejects settle, but tnm_backend can also call this RPC.
  -- Preserve existing authorization and unrelated deposit, payout and cancellation.
  definition := pg_get_functiondef('tnm_private.wallet_sandbox_command(uuid,text,jsonb)'::regprocedure);
  marker := ' PERFORM tnm_private.wallet_sandbox_authorize(p_actor);';
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected sandbox command definition';
  END IF;
  replacement := marker || $sql$
 IF p_action='settle' AND jsonb_typeof(p_body)='object'
   AND coalesce(p_body->>'id','') ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN
  PERFORM 1 FROM public.users u WHERE u.id IN (
    SELECT o.owner_user_id FROM tnm_private.wallet_sandbox_operations o
      WHERE o.id=(p_body->>'id')::uuid AND o.beneficiary_user_id=p_actor
    UNION SELECT o.beneficiary_user_id FROM tnm_private.wallet_sandbox_operations o
      WHERE o.id=(p_body->>'id')::uuid AND o.beneficiary_user_id=p_actor
  ) ORDER BY u.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM tnm_private.wallet_sandbox_operations o
    JOIN tnm_private.request_tuition_allocations a ON a.escrow_id=o.id
    WHERE o.id=(p_body->>'id')::uuid AND o.beneficiary_user_id=p_actor) THEN
   RAISE EXCEPTION 'Request tuition requires class closeout' USING ERRCODE='TF008';
  END IF;
 END IF;$sql$;
  EXECUTE replace(definition, marker, replacement);
END
$migration$;

COMMIT;
