BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN PERFORM tnm_private.wallet_sandbox_ready(); END $$;
-- Preserve every existing receipt kind; add only the six new sandbox commands.
ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK(operation_kind IN (
  'learner_class','tutor_class','direct_request','class_offer','class_application','chat_message','lesson_review',
  'conversation_start','fixed_invitation','lesson_note','lesson_completion',
  'sandbox.finance.deposit','sandbox.finance.payout','sandbox.finance.hold','sandbox.finance.refund','sandbox.finance.settle','sandbox.finance.cancel'
));

CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_command(p_actor uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.wallet_sandbox_operations%ROWTYPE; v_lesson record; v_owner uuid; v_beneficiary uuid;
  v_available uuid; v_counter uuid; v_tx uuid; v_amount bigint; v_role text; v_target uuid;
BEGIN
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  SELECT role INTO v_role FROM public.users WHERE id=p_actor;
  IF p_action IN ('deposit','payout','hold') THEN
    v_owner:=p_actor;
    IF p_action='hold' THEN
      SELECT l.*,t.user_id AS tutor_user INTO v_lesson FROM public.lessons l
        JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.id=(p_body->>'lessonId')::uuid AND l.learner_id=p_actor;
      IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
      v_beneficiary:=v_lesson.tutor_user;
    END IF;
  ELSE
    SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=(p_body->>'id')::uuid;
    IF NOT FOUND OR (p_actor<>v.owner_user_id AND p_actor IS DISTINCT FROM v.beneficiary_user_id)
      THEN RAISE EXCEPTION 'Operation not found' USING ERRCODE='TF003'; END IF;
    v_owner:=v.owner_user_id;v_beneficiary:=v.beneficiary_user_id;
  END IF;
  -- All participant locks precede operation/lesson/account locks, in UUID order.
  PERFORM 1 FROM public.users WHERE id IN(v_owner,v_beneficiary) ORDER BY id FOR UPDATE;
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  IF v_beneficiary IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_users a
    JOIN public.users u ON u.id=a.user_id JOIN public.tutor_profiles t ON t.user_id=u.id
    WHERE u.id=v_beneficiary AND u.status='active' AND u.identity_verification_status='verified' AND t.moderation_status='approved')
    THEN RAISE EXCEPTION 'Tutor not eligible' USING ERRCODE='TF002'; END IF;
  IF p_action IN ('deposit','payout') THEN
    IF p_body->>'currency' IS DISTINCT FROM 'VND' OR (p_body->>'amountMinor') IS NULL
      OR (p_body->>'amountMinor') !~ '^[1-9][0-9]{0,7}$' THEN RAISE EXCEPTION 'Invalid amount/currency' USING ERRCODE='TF001'; END IF;
    v_amount:=(p_body->>'amountMinor')::bigint;
    IF v_amount>50000000 OR (p_action='deposit' AND v_amount>5000000)
      THEN RAISE EXCEPTION 'Sandbox amount limit' USING ERRCODE='TF001'; END IF;
    IF p_action='payout' AND v_role<>'tutor' THEN RAISE EXCEPTION 'Tutor required' USING ERRCODE='TF002'; END IF;
    INSERT INTO tnm_private.wallet_sandbox_operations(owner_user_id,operation_id,kind,amount_minor,status)
      VALUES(p_actor,(p_body->>'operationId')::uuid,p_action,v_amount,'pending') RETURNING * INTO v;
  ELSIF p_action='hold' THEN
    IF v_role<>'learner' THEN RAISE EXCEPTION 'Learner required' USING ERRCODE='TF002'; END IF;
    SELECT l.*,t.user_id AS tutor_user INTO v_lesson FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.id=(p_body->>'lessonId')::uuid AND l.learner_id=p_actor FOR UPDATE OF l;
    IF v_lesson.status<>'scheduled' OR v_lesson.currency<>'VND' OR v_lesson.fee_per_session_minor<=0
      OR EXISTS(SELECT 1 FROM public.escrow_allocations WHERE lesson_id=v_lesson.id)
      OR NOT EXISTS(SELECT 1 FROM public.tutoring_requests WHERE id=v_lesson.request_id AND status='accepted')
      THEN RAISE EXCEPTION 'Lesson cannot be funded' USING ERRCODE='TF004'; END IF;
    INSERT INTO tnm_private.wallet_sandbox_operations(owner_user_id,beneficiary_user_id,operation_id,kind,amount_minor,status,lesson_id)
      VALUES(p_actor,v_beneficiary,(p_body->>'operationId')::uuid,'escrow',v_lesson.fee_per_session_minor,'held',v_lesson.id) RETURNING * INTO v;
  ELSE
    SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=v.id FOR UPDATE;
    IF p_action='settle' THEN
      IF p_actor IS DISTINCT FROM v.beneficiary_user_id OR v.kind<>'escrow' OR v.status<>'held'
        THEN RAISE EXCEPTION 'Escrow not settleable' USING ERRCODE='TF004'; END IF;
      PERFORM 1 FROM public.lessons WHERE id=v.lesson_id AND status='completed' AND completed_at IS NOT NULL AND ends_at<=clock_timestamp() FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Lesson completion required' USING ERRCODE='TF004'; END IF;
    ELSIF p_action='refund' THEN
      IF p_actor<>v.owner_user_id OR v.kind NOT IN ('deposit','escrow')
        OR (v.kind='deposit' AND v.status<>'succeeded') OR (v.kind='escrow' AND v.status<>'held')
        THEN RAISE EXCEPTION 'Operation not refundable' USING ERRCODE='TF004'; END IF;
      IF v.kind='escrow' THEN
        PERFORM 1 FROM public.lessons WHERE id=v.lesson_id AND status='scheduled' AND starts_at>clock_timestamp() FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Only a future uncompleted sandbox hold can be released' USING ERRCODE='TF004'; END IF;
      END IF;
    ELSIF p_action='cancel' THEN
      IF p_actor<>v.owner_user_id OR v.kind<>'payout' OR v.status<>'pending'
        THEN RAISE EXCEPTION 'Payout cannot be cancelled' USING ERRCODE='TF004'; END IF;
    ELSE RAISE EXCEPTION 'Invalid action' USING ERRCODE='TF001'; END IF;
  END IF;
  SELECT id INTO v_available FROM public.financial_accounts WHERE owner_user_id=
    CASE WHEN p_action='settle' THEN v.beneficiary_user_id ELSE v.owner_user_id END AND account_type='user_available' AND currency='VND';
  SELECT id INTO v_counter FROM public.financial_accounts WHERE owner_user_id IS NULL AND currency='VND' AND account_type=
    CASE WHEN v.kind='deposit' THEN 'payment_clearing' WHEN v.kind='payout' THEN 'payout_pending' ELSE 'escrow_liability' END;
  IF p_action IN ('payout','hold') THEN
    v_tx:=tnm_private.wallet_sandbox_post(CASE WHEN p_action='hold' THEN 'escrow_hold' ELSE 'payout_hold' END,v.id,v_available,v_counter,v.amount_minor,'wallet-stage-v1:hold:'||v.id);
    UPDATE tnm_private.wallet_sandbox_operations SET initial_transaction_id=v_tx WHERE id=v.id RETURNING * INTO v;
  ELSIF p_action IN ('refund','settle','cancel') THEN
    v_tx:=tnm_private.wallet_sandbox_post(CASE WHEN p_action='settle' THEN 'lesson_settlement' WHEN p_action='cancel' THEN 'payout_reversal' ELSE 'refund' END,
      v.id,CASE WHEN v.kind='deposit' THEN v_available ELSE v_counter END,
      CASE WHEN v.kind='deposit' THEN v_counter ELSE v_available END,v.amount_minor,'wallet-stage-v1:final:'||v.id);
    UPDATE tnm_private.wallet_sandbox_operations SET final_transaction_id=v_tx,status=
      CASE WHEN p_action='settle' THEN 'settled' WHEN p_action='cancel' THEN 'cancelled' ELSE 'refunded' END,updated_at=clock_timestamp() WHERE id=v.id RETURNING * INTO v;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor,'sandbox.wallet.'||p_action,'wallet_staging_sandbox',v.id,jsonb_build_object('namespace',v.namespace,'status',v.status,'reason',left(btrim(p_body->>'reason'),500)));
  RETURN jsonb_build_object('id',v.id,'kind',v.kind,'status',v.status,'amountMinor',v.amount_minor::text,'currency',v.currency,'lessonId',v.lesson_id,'sandbox',true,'namespace',v.namespace);
END $$;
COMMIT;
