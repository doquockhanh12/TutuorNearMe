BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION tnm_private.auth_v5_legacy_escrow_posted(
  p_transaction uuid,p_operation uuid,p_type text,p_key text,p_not_before timestamptz,
  p_source_type text,p_source_owner uuid,p_target_type text,p_target_owner uuid,p_amount bigint
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ledger_transactions t
    JOIN public.ledger_entries e ON e.transaction_id=t.id
    JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE t.id=p_transaction AND t.status='posted' AND t.posted_at>=p_not_before
      AND t.transaction_type=p_type AND t.currency='VND'
      AND t.reference_type='wallet_staging_sandbox' AND t.reference_id=p_operation
      AND t.idempotency_key=p_key||p_operation
    GROUP BY t.id
    HAVING count(*)=2
      AND count(*) FILTER (WHERE a.account_type=p_source_type AND a.owner_user_id IS NOT DISTINCT FROM p_source_owner
        AND a.currency='VND' AND e.amount_exact=-p_amount::numeric AND e.fraction_hundredths=0)=1
      AND count(*) FILTER (WHERE a.account_type=p_target_type AND a.owner_user_id IS NOT DISTINCT FROM p_target_owner
        AND a.currency='VND' AND e.amount_exact=p_amount::numeric AND e.fraction_hundredths=0)=1
  )
$$;

-- Only legacy finalizations with the full original confirmed schedule and the
-- actual lesson-workflow postings can satisfy an account's obligation gate.
CREATE FUNCTION tnm_private.auth_v5_legacy_class_posted(p_request uuid,p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tutoring_requests r
    JOIN public.tutor_profiles t ON t.id=r.tutor_id
    JOIN tnm_private.class_teaching_closeouts x ON x.request_id=r.id
    WHERE r.id=p_request AND r.status='accepted' AND r.accepted_at IS NOT NULL AND r.currency='VND'
      AND x.teaching_ended_at>=r.accepted_at AND x.dispute_deadline_at=x.teaching_ended_at+interval '24 hours'
      AND x.dispute_deadline_at<=p_now
      AND NOT EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations f WHERE f.request_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM tnm_private.request_tuition_allocations a WHERE a.request_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM public.escrows e WHERE e.request_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM tnm_private.class_settlement_worker_retries y WHERE y.request_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.finalized_at IS NULL)
      AND NOT EXISTS(
        SELECT 1 FROM public.issues i LEFT JOIN public.lessons l ON l.id=i.lesson_id
        WHERE (i.request_id=r.id OR l.request_id=r.id) AND (i.status IN ('new','in_progress')
          OR EXISTS(SELECT 1 FROM public.appeals a WHERE a.issue_id=i.id AND a.status IN ('pending','in_review')))
      )
      AND EXISTS(SELECT 1 FROM public.request_schedule_slots s WHERE s.request_id=r.id)
      AND (SELECT count(*) FROM public.request_schedule_slots s WHERE s.request_id=r.id)
        =(SELECT count(*) FROM public.confirmed_schedule_slots s WHERE s.request_id=r.id)
      AND (SELECT count(*) FROM public.request_schedule_slots s WHERE s.request_id=r.id)
        =(SELECT count(*) FROM public.lessons l WHERE l.request_id=r.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.request_schedule_slots s
        LEFT JOIN public.confirmed_schedule_slots k ON k.source_request_schedule_slot_id=s.id
        LEFT JOIN public.lessons l ON l.request_schedule_slot_id=s.id AND l.confirmed_schedule_slot_id=k.id
        LEFT JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id
        LEFT JOIN public.ledger_transactions held ON held.id=o.initial_transaction_id
        LEFT JOIN public.ledger_transactions posted ON posted.id=o.final_transaction_id
        LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
        LEFT JOIN tnm_private.lesson_disputes d ON d.lesson_id=l.id
        LEFT JOIN tnm_private.lesson_dispute_decisions dd ON dd.dispute_id=d.id
        LEFT JOIN public.lesson_cancellations cancelled ON cancelled.lesson_id=l.id
        WHERE s.request_id=r.id AND (
          k.request_id IS DISTINCT FROM r.id OR l.request_id IS DISTINCT FROM r.id
          OR k.learner_id IS DISTINCT FROM r.learner_id OR l.learner_id IS DISTINCT FROM r.learner_id
          OR k.tutor_id IS DISTINCT FROM r.tutor_id OR l.tutor_id IS DISTINCT FROM r.tutor_id
          OR k.starts_at IS DISTINCT FROM s.starts_at OR k.ends_at IS DISTINCT FROM s.ends_at
          OR l.starts_at IS DISTINCT FROM s.starts_at OR l.ends_at IS DISTINCT FROM s.ends_at
          OR l.currency IS DISTINCT FROM 'VND' OR l.fee_per_session_minor IS DISTINCT FROM r.fee_per_session_minor
          OR k.status NOT IN ('confirmed','cancelled') OR d.status='open'
          OR (k.status='cancelled' AND (l.status IS DISTINCT FROM 'cancelled' OR k.cancelled_at IS DISTINCT FROM cancelled.cancelled_at))
          OR EXISTS(SELECT 1 FROM public.escrow_allocations a WHERE a.lesson_id=l.id)
          OR o.kind IS DISTINCT FROM 'escrow' OR o.currency IS DISTINCT FROM 'VND'
          OR o.owner_user_id IS DISTINCT FROM r.learner_id OR o.beneficiary_user_id IS DISTINCT FROM t.user_id
          OR o.amount_minor IS DISTINCT FROM l.fee_per_session_minor OR o.amount_minor<=0
          OR posted.posted_at IS NULL OR posted.posted_at>p_now
          OR (SELECT count(*) FROM public.ledger_transactions tx
            WHERE tx.reference_type='wallet_staging_sandbox' AND tx.reference_id=o.id)<>2
          OR NOT tnm_private.auth_v5_legacy_escrow_posted(o.initial_transaction_id,o.id,'escrow_hold','wallet-stage-v1:hold:',
            r.accepted_at,'user_available',r.learner_id,'escrow_liability',NULL,o.amount_minor)
          OR NOT coalesce(CASE o.status
            WHEN 'settled' THEN
              l.status='completed' AND l.completed_at IS NOT NULL AND c.tutor_user_id=t.user_id
              AND (c.status='completion_confirmed' AND EXISTS(
                SELECT 1 FROM tnm_private.lesson_completion_assessments ca
                WHERE ca.lesson_id=l.id AND ca.learner_user_id=r.learner_id AND ca.decision='approve')
                OR c.status='resolved_release' AND d.status='release' AND dd.outcome='release')
              AND tnm_private.auth_v5_legacy_escrow_posted(o.final_transaction_id,o.id,'lesson_settlement','lesson-evidence-v1:final:',
                greatest(x.dispute_deadline_at,held.posted_at,l.ends_at),'escrow_liability',NULL,'user_available',t.user_id,o.amount_minor)
            WHEN 'refunded' THEN
              (l.status='completed' AND l.completed_at IS NOT NULL AND c.tutor_user_id=t.user_id
                AND c.status='resolved_refund' AND d.status='refund' AND dd.outcome='refund'
               OR l.status='cancelled' AND cancelled.policy_version_id IS NOT NULL AND cancelled.cancelled_at<=x.teaching_ended_at
                AND cancelled.refund_amount_minor=o.amount_minor AND cancelled.tutor_compensation_minor=0)
              AND tnm_private.auth_v5_legacy_escrow_posted(o.final_transaction_id,o.id,'refund','lesson-evidence-v1:final:',
                greatest(x.dispute_deadline_at,held.posted_at),'escrow_liability',NULL,'user_available',r.learner_id,o.amount_minor)
            ELSE false END,false)
        )
      )
  )
$$;

DO $migration$
DECLARE definition text:=pg_get_functiondef('tnm_private.auth_v5_current_access_scope(uuid,timestamptz)'::regprocedure);
  marker constant text:=$old$      ) OR EXISTS (
        SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.finalized_at IS NULL$old$;
BEGIN
  IF length(definition)-length(replace(definition,marker,''))<>length(marker) THEN
    RAISE EXCEPTION 'Unexpected current account access scope';
  END IF;
  EXECUTE replace(definition,marker,$new$      ) AND NOT tnm_private.auth_v5_legacy_class_posted(r.id,p_now) OR EXISTS (
        SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.finalized_at IS NULL$new$);
END $migration$;

CREATE FUNCTION tnm_private.auth_v5_sync_legacy_class_scope() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE request uuid; party uuid;
BEGIN
  IF TG_TABLE_NAME='wallet_sandbox_operations' THEN
    -- Only the lifecycle finalizer has the participant locks at this boundary.
    IF NOT EXISTS(SELECT 1 FROM public.ledger_transactions p WHERE p.id=NEW.final_transaction_id
      AND p.reference_id=NEW.id AND p.reference_type='wallet_staging_sandbox'
      AND p.idempotency_key='lesson-evidence-v1:final:'||NEW.id) THEN RETURN NEW; END IF;
    SELECT l.request_id INTO request FROM public.lessons l WHERE l.id=NEW.lesson_id;
  ELSIF TG_TABLE_NAME='lesson_disputes' THEN
    SELECT l.request_id INTO request FROM public.lessons l WHERE l.id=NEW.lesson_id;
  ELSIF TG_TABLE_NAME='issues' THEN
    SELECT coalesce(NEW.request_id,l.request_id) INTO request
    FROM (SELECT 1) origin LEFT JOIN public.lessons l ON l.id=NEW.lesson_id;
  ELSE
    SELECT coalesce(i.request_id,l.request_id) INTO request
    FROM public.issues i LEFT JOIN public.lessons l ON l.id=i.lesson_id WHERE i.id=NEW.issue_id;
  END IF;
  IF request IS NULL OR NOT tnm_private.auth_v5_legacy_class_posted(request,clock_timestamp()) THEN RETURN NEW; END IF;
  FOR party IN
    SELECT u.id FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
    JOIN public.users u ON u.id IN(r.learner_id,t.user_id)
    WHERE r.id=request ORDER BY u.id
  LOOP
    PERFORM tnm_private.auth_v5_revoke_mismatched_scope(party);
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_discipline_legacy_posted_scope
  AFTER UPDATE OF final_transaction_id ON tnm_private.wallet_sandbox_operations FOR EACH ROW
  WHEN (NEW.kind='escrow' AND NEW.status IN ('settled','refunded') AND NEW.final_transaction_id IS DISTINCT FROM OLD.final_transaction_id)
  EXECUTE FUNCTION tnm_private.auth_v5_sync_legacy_class_scope();
CREATE TRIGGER auth_v5_discipline_legacy_dispute_scope AFTER UPDATE OF status ON tnm_private.lesson_disputes FOR EACH ROW
  WHEN (OLD.status='open' AND NEW.status<>'open') EXECUTE FUNCTION tnm_private.auth_v5_sync_legacy_class_scope();
CREATE TRIGGER auth_v5_discipline_legacy_issue_scope AFTER UPDATE OF status ON public.issues FOR EACH ROW
  WHEN (OLD.status IN ('new','in_progress') AND NEW.status NOT IN ('new','in_progress'))
  EXECUTE FUNCTION tnm_private.auth_v5_sync_legacy_class_scope();
CREATE TRIGGER auth_v5_discipline_legacy_appeal_scope AFTER UPDATE OF status ON public.appeals FOR EACH ROW
  WHEN (OLD.status IN ('pending','in_review') AND NEW.status NOT IN ('pending','in_review'))
  EXECUTE FUNCTION tnm_private.auth_v5_sync_legacy_class_scope();

REVOKE ALL ON FUNCTION tnm_private.auth_v5_legacy_escrow_posted(uuid,uuid,text,text,timestamptz,text,uuid,text,uuid,bigint),
  tnm_private.auth_v5_legacy_class_posted(uuid,timestamptz),tnm_private.auth_v5_sync_legacy_class_scope()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

DO $migration$
DECLARE actor uuid;
BEGIN
  FOR actor IN SELECT DISTINCT s.account_id
    FROM tnm_private.account_session_contexts s JOIN public.app_session_bindings b ON b.session_id=s.session_id
    WHERE b.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.access_scope='business'
      AND tnm_private.auth_v5_current_access_scope(s.account_id,clock_timestamp())='limited'
    ORDER BY s.account_id
  LOOP
    PERFORM 1 FROM public.users WHERE id=actor FOR UPDATE;
    PERFORM tnm_private.auth_v5_revoke_mismatched_scope(actor);
  END LOOP;
END $migration$;

COMMIT;
