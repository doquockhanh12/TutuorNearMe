BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.tutor_rewards_actor(p_actor uuid,p_session uuid,p_role text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_actor AND role::text=p_role AND status='active')
    OR NOT EXISTS (SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) s WHERE s.account_id=p_actor) THEN
    RAISE EXCEPTION 'Tutor Rewards authorization required' USING ERRCODE='TF002';
  END IF;
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_cycle_projection(p_tutor uuid,p_cycle uuid,p_finance boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('cycleId',c.id,'policyVersion',c.policy_version,'legalPolicyVersion',c.legal_policy_version,
    'qualifiedAt',c.qualified_at,'nextReviewAt',c.next_review_at,'status',c.status,'statusReason',c.status_reason,
    'closedAt',c.closed_at,'sandbox',true)
    || CASE WHEN d.cycle_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('result',jsonb_build_object(
      'feeHundredths',c.fee_hundredths::text,'currency',c.currency,'rateBps',d.rate_bps,'drawGroup',d.draw_group,
      'rewardHundredths',d.reward_hundredths::text,'donationHundredths',d.donation_hundredths::text,
      'retainedHundredths',d.retained_hundredths::text,'recordedAt',d.recorded_at)) END
    || CASE WHEN o.cycle_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reconciliation',jsonb_build_object(
      'resolution',o.resolution,'resolvedAt',o.resolved_at,'ledgerTransactionId',o.ledger_transaction_id,
      'grossHundredths',CASE WHEN o.resolution<>'revoked' THEN o.gross_hundredths::text END,
      'withholdingHundredths',CASE WHEN o.resolution<>'revoked' THEN o.withholding_hundredths::text END,
      'netHundredths',CASE WHEN o.resolution<>'revoked' THEN o.net_hundredths::text END)) END
    || CASE WHEN p_finance THEN jsonb_build_object('evidence',jsonb_build_object('eventIds',c.event_ids,
      'periodIds',c.period_ids,'courseIds',c.course_ids,'ledgerRefs',c.ledger_refs,'priorCycleIds',c.prior_cycle_ids,
      'drawOriginCycleId',d.origin_cycle_id,'algorithm',d.algorithm,'procedureReference',d.procedure_reference,
      'maximumObligationHundredths',f.maximum_hundredths::text,'rankEventKey',coalesce(o.rank_event_key,c.rank_event_key),
      'decisionId',o.decision_id,'revocationEffectiveAt',o.effective_at,'reservedAt',f.reserved_at)) ELSE '{}'::jsonb END
  FROM tnm_private.tutor_rewards_cycles c
  LEFT JOIN tnm_private.tutor_rewards_draws d ON d.cycle_id=c.id
  LEFT JOIN tnm_private.tutor_rewards_funding f ON f.cycle_id=c.id
  LEFT JOIN tnm_private.tutor_rewards_closeouts o ON o.cycle_id=c.id
  WHERE c.tutor_account_id=p_tutor AND c.id=p_cycle;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_status(p_actor uuid,p_session uuid,p_tutor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  pool constant text := 'tutor_of_the_year_reward';
  finances boolean := p_actor IS DISTINCT FROM p_tutor;
  enabled boolean; configuration tnm_private.tutor_rewards_sandbox_policy%ROWTYPE;
  weeks jsonb; recent jsonb; latest uuid;
BEGIN
  PERFORM tnm_private.tutor_rewards_actor(p_actor,p_session,CASE WHEN finances THEN 'admin' ELSE 'tutor' END);
  weeks:=tnm_private.tutor_rewards_pool_status(p_tutor,pool);
  SELECT * INTO configuration FROM tnm_private.tutor_rewards_sandbox_policy WHERE singleton;
  enabled:=tnm_private.tutor_rewards_sandbox_enabled() AND coalesce(NOT configuration.paused AND configuration.effective_at<=clock_timestamp(),false);
  IF enabled THEN
    enabled:=EXISTS (SELECT 1 FROM tnm_private.wallet_sandbox_users WHERE user_id=p_tutor);
  END IF;
  SELECT id INTO latest FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id=p_tutor ORDER BY qualified_at DESC,id DESC LIMIT 1;
  SELECT coalesce(jsonb_agg(jsonb_build_object('cycleId',c.id,'status',c.status,'qualifiedAt',c.qualified_at,'closedAt',c.closed_at)
      ORDER BY c.qualified_at DESC,c.id DESC),'[]'::jsonb) INTO recent
  FROM (SELECT id,status,qualified_at,closed_at FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id=p_tutor
    ORDER BY qualified_at DESC,id DESC LIMIT 20) c;
  RETURN jsonb_build_object('tutorAccountId',p_tutor,'pool',weeks,'cycle',tnm_private.tutor_rewards_cycle_projection(p_tutor,latest,finances),
    'recentCycles',recent,'policy',jsonb_build_object('policyId',pool,'policyVersion','V2.0','consumptionPoolId',pool,
      'programStatus','unpublished','sandboxEnabled',enabled,'livePayoutEnabled',false,'currency','VND','moneyScale',100,
      'requiredQualifiedWeeks',48,'firstCycleRank','tutor_of_the_year','effectiveAt',CASE WHEN enabled THEN configuration.effective_at END,
      'feeBasis','posted_platform_fee_of_selected_qualified_periods','wholeCoursesOnly',true,'rewardCapVnd','40000000',
      'donationReferenceBps',5000,'timezone','Asia/Ho_Chi_Minh','reviewSchedule',ARRAY['01/01','01/03','01/06','01/09'],
      'distribution','{"standardProbabilityBps":9500,"highProbabilityBps":500,"minimumRateBps":3000,"splitRateBps":5000,"maximumRateBps":8000,"stepBps":1}'::jsonb));
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_cycle_read(p_actor uuid,p_session uuid,p_cycle uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.tutor_rewards_actor(p_actor,p_session,'tutor');
  RETURN tnm_private.tutor_rewards_cycle_projection(p_actor,p_cycle,false);
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_finance_queue(p_actor uuid,p_session uuid,p_limit integer,p_offset integer)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.tutor_rewards_actor(p_actor,p_session,'admin');
  RETURN QUERY SELECT jsonb_build_object('cycleId',c.id,'tutorAccountId',c.tutor_account_id,'status',c.status,
      'statusReason',c.status_reason,'qualifiedAt',c.qualified_at,'nextReviewAt',c.next_review_at)
    FROM tnm_private.tutor_rewards_cycles c WHERE c.closed_at IS NULL
    ORDER BY c.next_review_at,c.id LIMIT greatest(1,least(coalesce(p_limit,20),101)) OFFSET greatest(0,coalesce(p_offset,0));
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_finance_decide_course(p_actor uuid,p_session uuid,p_tutor uuid,p_course uuid,
  p_operation uuid,p_state text,p_reason text,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.tutor_rewards_actor(p_actor,p_session,'admin');
  IF p_state IS NULL OR p_state NOT IN ('hold','cleared','ineligible') OR p_reason IS NULL OR p_evidence IS NULL
    OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 OR length(btrim(p_evidence)) NOT BETWEEN 1 AND 250
    OR p_operation IS NULL THEN RAISE EXCEPTION 'Invalid Tutor Rewards evidence decision' USING ERRCODE='22023'; END IF;
  RETURN tnm_private.tutor_rewards_decide_course(p_actor,p_tutor,p_course,p_operation,p_state,p_reason,p_evidence);
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_actor(uuid,uuid,text),tnm_private.tutor_rewards_cycle_projection(uuid,uuid,boolean),
  tnm_private.tutor_rewards_status(uuid,uuid,uuid),tnm_private.tutor_rewards_cycle_read(uuid,uuid,uuid),
  tnm_private.tutor_rewards_finance_queue(uuid,uuid,integer,integer),
  tnm_private.tutor_rewards_finance_decide_course(uuid,uuid,uuid,uuid,uuid,text,text,text)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_rewards_status(uuid,uuid,uuid),tnm_private.tutor_rewards_cycle_read(uuid,uuid,uuid),
  tnm_private.tutor_rewards_finance_queue(uuid,uuid,integer,integer),
  tnm_private.tutor_rewards_finance_decide_course(uuid,uuid,uuid,uuid,uuid,text,text,text) TO tnm_backend;

COMMIT;
