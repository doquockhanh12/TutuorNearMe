-- Preserve existing function ACLs and financial history; fix unassigned PL/pgSQL record shadowing SQL aliases.
CREATE OR REPLACE FUNCTION tnm_private.bind_request_tuition(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;f tnm_private.request_tuition_reservations%ROWTYPE;lesson_row record;v_escrow uuid;v_allocated numeric:=0;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 PERFORM tnm_private.assert_request_tuition_reserved(p_request);
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF f.status='bound' THEN RETURN; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
 PERFORM 1 FROM public.lessons WHERE request_id=p_request ORDER BY id FOR UPDATE;
 IF (SELECT count(*) FROM public.lessons WHERE request_id=p_request)<>f.session_count
  OR (SELECT count(DISTINCT request_schedule_slot_id) FROM public.lessons WHERE request_id=p_request)<>f.session_count
  OR EXISTS(SELECT 1 FROM public.lessons l LEFT JOIN public.request_schedule_slots s ON s.id=l.request_schedule_slot_id
    LEFT JOIN public.confirmed_schedule_slots c ON c.id=l.confirmed_schedule_slot_id
    WHERE l.request_id=p_request AND (s.request_id IS DISTINCT FROM p_request OR c.request_id IS DISTINCT FROM p_request
    OR c.source_request_schedule_slot_id IS DISTINCT FROM s.id OR c.status IS DISTINCT FROM 'confirmed'
    OR l.starts_at IS DISTINCT FROM s.starts_at OR l.ends_at IS DISTINCT FROM s.ends_at OR l.status<>'scheduled'
    OR l.learner_id<>r.learner_id OR l.tutor_id<>r.tutor_id OR l.fee_per_session_minor<>f.fee_per_session_minor OR l.currency<>f.currency))
  OR EXISTS(SELECT 1 FROM public.lessons l JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id WHERE l.request_id=p_request)
  OR EXISTS(SELECT 1 FROM public.lessons l JOIN public.escrow_allocations a ON a.lesson_id=l.id WHERE l.request_id=p_request)
  THEN RAISE EXCEPTION 'Exact full lesson set required for allocation' USING ERRCODE='TF004'; END IF;
 FOR lesson_row IN SELECT * FROM public.lessons WHERE request_id=p_request ORDER BY id LOOP
  INSERT INTO tnm_private.wallet_sandbox_operations(owner_user_id,beneficiary_user_id,operation_id,kind,amount_minor,status,lesson_id,initial_transaction_id)
  VALUES(f.learner_id,f.tutor_user_id,lesson_row.id,'escrow',f.fee_per_session_minor,'held',lesson_row.id,f.initial_transaction_id) RETURNING id INTO v_escrow;
  INSERT INTO tnm_private.request_tuition_allocations(request_id,lesson_id,escrow_id,amount_minor)
  VALUES(p_request,lesson_row.id,v_escrow,f.fee_per_session_minor);
  v_allocated:=v_allocated+f.fee_per_session_minor;
 END LOOP;
 IF v_allocated<>f.amount_minor THEN RAISE EXCEPTION 'Allocation total differs from original hold' USING ERRCODE='TF004'; END IF;
 UPDATE tnm_private.request_tuition_reservations SET status='bound',bound_at=clock_timestamp() WHERE request_id=p_request;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,'request.tuition.bound','tutoring_requests',p_request,
   jsonb_build_object('amountMinor',f.amount_minor::text,'sessionCount',f.session_count,'ledgerTransactionId',f.initial_transaction_id,'sandbox',true));
END $$;
