BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.tutor_rewards_eligible_tutor(p_tutor uuid,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u JOIN public.tutor_profiles t ON t.user_id=u.id
    WHERE u.id=p_tutor AND u.role='tutor' AND u.status='active' AND t.moderation_status='approved'
      AND u.identity_verification_status='verified' AND u.identity_verified_at IS NOT NULL
      AND u.date_of_birth IS NOT NULL
      AND (u.date_of_birth+interval '18 years')::date<=(p_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      -- This canonical gate is preserved across role-activation migrations.
      AND tnm_private.class_party_onboarding_ready(u.id,'tutor'::text,p_at)
  );
$$;

CREATE FUNCTION tnm_private.tutor_rewards_revoke(p_cycle uuid,p_reason text,p_rank_event text,p_decision uuid,p_effective_at timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO tnm_private.tutor_rewards_closeouts(cycle_id,resolved_at,resolution,gross_hundredths,withholding_hundredths,
    net_hundredths,reason,rank_event_key,decision_id,effective_at)
  VALUES (p_cycle,clock_timestamp(),'revoked',0,0,0,p_reason,p_rank_event,p_decision,p_effective_at);
  PERFORM tnm_private.tutor_rewards_close_reservation(p_cycle,false);
  UPDATE tnm_private.tutor_rewards_cycles SET status='revoked',status_reason=p_reason,updated_at=clock_timestamp(),closed_at=clock_timestamp()
  WHERE id=p_cycle;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES (NULL,'tutor_rewards.revoked','tutor_rewards_cycle',p_cycle,jsonb_build_object('reason',p_reason,
    'rankEventKey',p_rank_event,'decisionId',p_decision,'effectiveAt',p_effective_at));
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_review_queue_internal(p_limit integer)
RETURNS TABLE(tutor_account_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT tnm_private.tutor_rewards_sandbox_enabled() OR NOT EXISTS (
    SELECT 1 FROM tnm_private.tutor_rewards_sandbox_policy policy WHERE policy.effective_at<=now()) THEN RETURN; END IF;
  RETURN QUERY
  SELECT allowed.user_id FROM tnm_private.wallet_sandbox_users allowed
  LEFT JOIN tnm_private.tutor_rewards_worker_sweeps sweep ON sweep.tutor_account_id=allowed.user_id
  WHERE (sweep.swept_at IS NULL OR sweep.swept_at<=clock_timestamp()-interval '45 seconds')
    AND (EXISTS (SELECT 1 FROM tnm_private.tutor_rewards_cycles open_cycle
      WHERE open_cycle.tutor_account_id=allowed.user_id AND open_cycle.closed_at IS NULL)
      OR 12<=(SELECT count(*) FROM tnm_private.tutor_rank_history h WHERE h.tutor_user_id=allowed.user_id
        AND h.event_type IN ('qualified_period','promoted') AND h.period_snapshot <> '{}'::jsonb))
  ORDER BY sweep.swept_at NULLS FIRST,allowed.user_id
  LIMIT greatest(1,least(coalesce(p_limit,20),100));
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_tick(p_tutor uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  pool constant text := 'tutor_of_the_year_reward';
  tiers constant text[] := ARRAY['standard','elite','inspiring','tutor_of_the_year'];
  policy tnm_private.tutor_rewards_sandbox_policy%ROWTYPE;
  current_cycle tnm_private.tutor_rewards_cycles%ROWTYPE;
  prior_draw tnm_private.tutor_rewards_draws%ROWTYPE;
  actual_draw tnm_private.tutor_rewards_draws%ROWTYPE;
  demotion tnm_private.tutor_rank_history%ROWTYPE;
  json_claim jsonb; snapshot_evidence jsonb; eligibility_reason text; recovered_rank integer; recovery_started_at timestamptz;
  checked_at timestamptz; result_status text; cycle_id uuid; revenue uuid; ledger_tx uuid;
  found_lineages uuid[]; rate integer; rate_group text; maximum numeric; amounts record;
BEGIN
  IF NOT tnm_private.tutor_rewards_sandbox_enabled() OR NOT EXISTS (
     SELECT 1 FROM tnm_private.wallet_sandbox_users WHERE user_id=p_tutor) THEN RETURN 'sandbox_disabled'; END IF;
  PERFORM tnm_private.tutor_rewards_lock(p_tutor,pool);
  checked_at:=clock_timestamp();
  INSERT INTO tnm_private.tutor_rewards_worker_sweeps(tutor_account_id,swept_at) VALUES (p_tutor,checked_at)
  ON CONFLICT (tutor_account_id) DO UPDATE SET swept_at=excluded.swept_at
    WHERE tutor_rewards_worker_sweeps.swept_at<=excluded.swept_at-interval '45 seconds';
  IF NOT FOUND THEN RETURN 'already_swept'; END IF;

  SELECT * INTO current_cycle FROM tnm_private.tutor_rewards_cycles c
  WHERE c.tutor_account_id=p_tutor AND c.pool_id=pool AND c.closed_at IS NULL;
  IF current_cycle.id IS NULL THEN
    SELECT * INTO policy FROM tnm_private.tutor_rewards_sandbox_policy WHERE singleton FOR SHARE;
    IF NOT FOUND OR policy.paused OR policy.effective_at>checked_at
       OR NOT tnm_private.tutor_rewards_eligible_tutor(p_tutor,checked_at) THEN RETURN 'waiting_for_eligibility'; END IF;
    SELECT rank_code INTO result_status FROM tnm_private.tutor_rank_history
      WHERE tutor_user_id=p_tutor ORDER BY (period_snapshot->>'periodIndex')::integer DESC NULLS LAST,occurred_at DESC,id DESC LIMIT 1;
    IF result_status IS NULL THEN RETURN 'waiting_for_eligibility'; END IF;
    -- A verified entitlement, even if later revoked, establishes the first-cycle
    -- requirement. Demotion-based replacement must first recover the previous rank.
    IF NOT EXISTS (SELECT 1 FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id=p_tutor AND pool_id=pool)
      AND result_status<>'tutor_of_the_year' THEN RETURN 'waiting_for_eligibility'; END IF;
    SELECT array_position(tiers,h.period_snapshot->>'rankBefore'),h.occurred_at INTO recovered_rank,recovery_started_at
    FROM tnm_private.tutor_rewards_closeouts o JOIN tnm_private.tutor_rewards_cycles c ON c.id=o.cycle_id
    JOIN tnm_private.tutor_rank_history h ON h.event_key=o.rank_event_key
    WHERE o.reason='DEMOTED' AND c.tutor_account_id=p_tutor AND c.pool_id=pool
    ORDER BY o.resolved_at DESC LIMIT 1;
    IF FOUND AND (recovered_rank IS NULL OR array_position(tiers,result_status)<recovered_rank) AND NOT EXISTS (
      SELECT 1 FROM tnm_private.tutor_rewards_cycles c WHERE c.tutor_account_id=p_tutor AND c.pool_id=pool
        AND c.qualified_at>recovery_started_at
    ) THEN RETURN 'waiting_for_rank_recovery'; END IF;

    cycle_id:=gen_random_uuid();
    json_claim:=tnm_private.tutor_rewards_reserve(p_tutor,pool,cycle_id);
    IF json_claim IS NULL THEN RETURN 'waiting_for_qualified_weeks'; END IF;
    IF json_claim->'sandbox' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Tutor Rewards requires sandbox class provenance'; END IF;
    checked_at:=clock_timestamp();
    INSERT INTO tnm_private.tutor_rewards_cycles(id,tutor_account_id,policy_id,policy_version,pool_id,legal_policy_version,qualified_at,
      next_review_at,rank_code,rank_event_key,event_ids,period_ids,course_ids,ledger_refs,prior_cycle_ids,fee_hundredths,updated_at)
    VALUES (cycle_id,p_tutor,pool,'V2.0',pool,policy.legal_policy_version,checked_at,tnm_private.tutor_rewards_review_at(checked_at),
      json_claim->>'rankCode',json_claim->>'rankEventKey',ARRAY(SELECT jsonb_array_elements_text(json_claim->'eventIds')::uuid),
      ARRAY(SELECT jsonb_array_elements_text(json_claim->'periodIds')),ARRAY(SELECT jsonb_array_elements_text(json_claim->'courseIds')::uuid),
      json_claim->'ledgerRefs',ARRAY(SELECT jsonb_array_elements_text(json_claim->'priorCycleIds')::uuid),
      (json_claim->>'feeHundredths')::numeric,checked_at);
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES (NULL,'tutor_rewards.qualified','tutor_rewards_cycle',cycle_id,jsonb_build_object('policyVersion','V2.0','tutorAccountId',p_tutor,'sandbox',true));
    RETURN 'qualified';
  END IF;

  SELECT * INTO demotion FROM tnm_private.tutor_rank_history h
  WHERE h.tutor_user_id=p_tutor AND h.event_type='demoted' AND h.occurred_at>=current_cycle.qualified_at
    AND h.event_key<>current_cycle.rank_event_key
    AND array_position(tiers,h.period_snapshot->>'rankBefore')>array_position(tiers,h.period_snapshot->>'rankAfter')
  ORDER BY h.occurred_at,h.id LIMIT 1;
  snapshot_evidence:=tnm_private.tutor_rewards_snapshot_evidence(current_cycle.id);

  -- An uncertain external obligation, if a future verified provider introduces
  -- one, can never be closed, consumed or redistributed by this sandbox runner.
  IF current_cycle.status='payout_unknown' THEN RETURN 'payout_unknown'; END IF;
  IF demotion.id IS NOT NULL THEN
    PERFORM tnm_private.tutor_rewards_revoke(current_cycle.id,'DEMOTED',demotion.event_key,NULL,demotion.occurred_at);
    RETURN 'revoked';
  END IF;
  IF snapshot_evidence->>'status'='invalid' AND snapshot_evidence->>'decisionId' IS NOT NULL THEN
    PERFORM tnm_private.tutor_rewards_revoke(current_cycle.id,'INELIGIBLE_CONFIRMED',NULL,
      (snapshot_evidence->>'decisionId')::uuid,coalesce((snapshot_evidence->>'decidedAt')::timestamptz,checked_at));
    RETURN 'revoked';
  END IF;

  IF snapshot_evidence->>'reason'='SOURCE_RECONCILIATION_REQUIRED' THEN
    result_status:='reconciliation_required'; eligibility_reason:='SOURCE_RECONCILIATION_REQUIRED';
  ELSIF snapshot_evidence->>'status'='hold' OR NOT tnm_private.tutor_rewards_eligible_tutor(p_tutor,checked_at) THEN
    result_status:='held';
    eligibility_reason:=coalesce(snapshot_evidence->>'reason','ACCOUNT_ELIGIBILITY_REVIEW');
  ELSIF snapshot_evidence->>'status' IS DISTINCT FROM 'valid' THEN
    result_status:='reconciliation_required'; eligibility_reason:='SNAPSHOT_EVIDENCE_MISMATCH';
  END IF;
  IF eligibility_reason IS NOT NULL THEN
    UPDATE tnm_private.tutor_rewards_cycles SET status=result_status,status_reason=eligibility_reason,updated_at=checked_at
    WHERE id=current_cycle.id AND (status,status_reason) IS DISTINCT FROM (result_status,eligibility_reason);
    RETURN result_status;
  END IF;

  IF checked_at<current_cycle.next_review_at THEN
    UPDATE tnm_private.tutor_rewards_cycles SET status='waiting_for_review',status_reason=NULL,updated_at=checked_at
    WHERE id=current_cycle.id AND status<>'waiting_for_review';
    RETURN 'waiting_for_review';
  END IF;

  -- A single approved sandbox policy serializes budget reservations and posting
  -- across Tutors; each Tutor's rank and pool are already locked above.
  SELECT * INTO policy FROM tnm_private.tutor_rewards_sandbox_policy WHERE singleton FOR UPDATE;
  IF NOT FOUND OR policy.paused OR policy.effective_at>checked_at
     OR policy.legal_policy_version<>current_cycle.legal_policy_version THEN RETURN 'sandbox_policy_paused'; END IF;
  SELECT * INTO actual_draw FROM tnm_private.tutor_rewards_draws WHERE tutor_rewards_draws.cycle_id=current_cycle.id;
  IF actual_draw.cycle_id IS NOT NULL THEN
    IF current_cycle.fee_hundredths>0 AND tnm_private.tutor_rewards_revenue_account(current_cycle.id) IS DISTINCT FROM
      (SELECT f.revenue_account_id FROM tnm_private.tutor_rewards_funding f WHERE f.cycle_id=current_cycle.id) THEN
      UPDATE tnm_private.tutor_rewards_cycles SET status='reconciliation_required',status_reason='REVENUE_EVIDENCE_MISMATCH',updated_at=checked_at
      WHERE id=current_cycle.id;
      RETURN 'reconciliation_required';
    END IF;
    UPDATE tnm_private.tutor_rewards_cycles SET status='awaiting_settlement',status_reason=NULL,updated_at=checked_at
    WHERE id=current_cycle.id AND status<>'awaiting_settlement';
    ledger_tx:=tnm_private.tutor_rewards_post_sandbox(current_cycle.id);
    INSERT INTO tnm_private.tutor_rewards_closeouts(cycle_id,resolved_at,resolution,ledger_transaction_id,
      gross_hundredths,withholding_hundredths,net_hundredths)
    VALUES (current_cycle.id,clock_timestamp(),CASE WHEN actual_draw.reward_hundredths=0 THEN 'zero_obligation'
        ELSE 'sandbox_internal_credit' END,ledger_tx,actual_draw.reward_hundredths,0,actual_draw.reward_hundredths);
    PERFORM tnm_private.tutor_rewards_close_reservation(current_cycle.id,true);
    UPDATE tnm_private.tutor_rewards_cycles SET status='completed',status_reason=NULL,updated_at=clock_timestamp(),closed_at=clock_timestamp()
    WHERE id=current_cycle.id;
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES (NULL,'tutor_rewards.completed','tutor_rewards_cycle',current_cycle.id,
      jsonb_build_object('sandbox',true,'ledgerTransactionId',ledger_tx,'zeroObligation',actual_draw.reward_hundredths=0));
    RETURN 'completed';
  END IF;

  SELECT array_agg(DISTINCT coalesce(d.origin_cycle_id,d.cycle_id)) INTO found_lineages
  FROM tnm_private.tutor_rewards_draws d WHERE d.cycle_id=ANY(current_cycle.prior_cycle_ids) AND d.rate_bps IS NOT NULL;
  IF cardinality(found_lineages)>1 OR EXISTS (
     SELECT 1 FROM tnm_private.tutor_rewards_closeouts o
     WHERE o.cycle_id=ANY(current_cycle.prior_cycle_ids) AND o.resolution<>'revoked') THEN
    eligibility_reason:='DRAW_LINEAGE_RECONCILIATION';
  ELSIF current_cycle.fee_hundredths>0 THEN
    revenue:=tnm_private.tutor_rewards_revenue_account(current_cycle.id);
    SELECT * INTO prior_draw FROM tnm_private.tutor_rewards_draws WHERE tutor_rewards_draws.cycle_id=found_lineages[1];
    IF prior_draw.cycle_id IS NULL THEN
      maximum:=tnm_private.tutor_rewards_max_exposure(current_cycle.fee_hundredths);
    ELSE
      SELECT * INTO amounts FROM tnm_private.tutor_rewards_allocation(current_cycle.fee_hundredths,prior_draw.rate_bps);
      maximum:=amounts.reward_hundredths+amounts.donation_hundredths;
    END IF;
    eligibility_reason:=CASE WHEN revenue IS NULL THEN 'REVENUE_EVIDENCE_MISMATCH'
      ELSE tnm_private.tutor_rewards_reserve_draw(current_cycle.id,maximum,0,0,revenue,policy.budget_hundredths) END;
  ELSE
    maximum:=0;
  END IF;
  IF eligibility_reason IS NOT NULL THEN
    UPDATE tnm_private.tutor_rewards_cycles SET status='reconciliation_required',status_reason=eligibility_reason,updated_at=checked_at
    WHERE id=current_cycle.id AND (status,status_reason) IS DISTINCT FROM ('reconciliation_required',eligibility_reason);
    RETURN 'reconciliation_required';
  END IF;

  IF current_cycle.fee_hundredths=0 THEN rate_group:='zero_fee';
  ELSIF prior_draw.cycle_id IS NOT NULL THEN rate_group:=prior_draw.draw_group; rate:=prior_draw.rate_bps;
  ELSE SELECT draw_group,rate_bps INTO rate_group,rate FROM tnm_private.tutor_rewards_random_rate(); END IF;
  SELECT * INTO amounts FROM tnm_private.tutor_rewards_allocation(current_cycle.fee_hundredths,rate);
  INSERT INTO tnm_private.tutor_rewards_draws(cycle_id,origin_cycle_id,recorded_at,policy_version,draw_group,rate_bps,algorithm,
    procedure_reference,reward_hundredths,donation_hundredths,retained_hundredths)
  VALUES (current_cycle.id,prior_draw.cycle_id,clock_timestamp(),current_cycle.policy_version,rate_group,rate,
    CASE WHEN rate IS NULL THEN 'zero_fee_no_random_draw' WHEN prior_draw.cycle_id IS NOT NULL THEN 'inherited_record'
      ELSE 'postgres_gen_random_uuid_v4_rejection_sampling_v1' END,policy.approval_reference,
    amounts.reward_hundredths,amounts.donation_hundredths,amounts.retained_hundredths);
  INSERT INTO tnm_private.tutor_rewards_funding(cycle_id,revenue_account_id,maximum_hundredths,reward_hundredths,donation_hundredths,reserved_at)
  VALUES (current_cycle.id,revenue,maximum,amounts.reward_hundredths,amounts.donation_hundredths,clock_timestamp());
  UPDATE tnm_private.tutor_rewards_cycles SET status='awaiting_settlement',status_reason=NULL,updated_at=clock_timestamp()
  WHERE id=current_cycle.id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES (NULL,'tutor_rewards.draw_and_funding_recorded','tutor_rewards_cycle',current_cycle.id,
    jsonb_build_object('sandbox',true,'policyVersion',current_cycle.policy_version,'originCycleId',prior_draw.cycle_id));
  RETURN 'draw_recorded';
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_eligible_tutor(uuid,timestamptz),tnm_private.tutor_rewards_revoke(uuid,text,text,uuid,timestamptz),
  tnm_private.tutor_rewards_review_queue_internal(integer),tnm_private.tutor_rewards_tick(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_rewards_review_queue_internal(integer),tnm_private.tutor_rewards_tick(uuid) TO tnm_backend;

COMMIT;
