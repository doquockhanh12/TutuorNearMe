-- READ ONLY. Run only against designated Staging axluynjbepziayabjlnv.
-- Replace parameters with this run's namespace and/or exact request/learner IDs.
-- Namespace matching is a literal request.goal prefix '<namespace>:' (no LIKE wildcards).
-- Empty/sentinel parameters deliberately select no data; scope_guard must be true.
-- A successful run has violations=[], with expected request counts checked by the caller.
WITH parameters AS (
 SELECT 'REPLACE_WITH_RUN_NAMESPACE'::text AS run_namespace,
  ARRAY[]::uuid[] AS request_ids,ARRAY[]::uuid[] AS learner_ids
), scoped_requests AS (
 SELECT r.* FROM public.tutoring_requests r CROSS JOIN parameters p
 WHERE r.id=ANY(p.request_ids) OR (p.run_namespace<>'REPLACE_WITH_RUN_NAMESPACE'
  AND length(p.run_namespace)>0 AND left(r.goal,length(p.run_namespace)+1)=p.run_namespace||':')
), reservations AS (
 SELECT f.* FROM tnm_private.request_tuition_reservations f JOIN scoped_requests r ON r.id=f.request_id
), allocations AS (
 SELECT a.* FROM tnm_private.request_tuition_allocations a JOIN scoped_requests r ON r.id=a.request_id
), operations AS (
 SELECT o.* FROM tnm_private.wallet_sandbox_operations o JOIN public.lessons l ON l.id=o.lesson_id
 JOIN scoped_requests r ON r.id=l.request_id
), slot_counts AS (
 SELECT r.id,count(s.id) AS count,min(s.starts_at) AS first_start FROM scoped_requests r
 LEFT JOIN public.request_schedule_slots s ON s.request_id=r.id GROUP BY r.id
), scoped_transactions AS (
 SELECT x.* FROM public.ledger_transactions x WHERE x.id IN (
  SELECT initial_transaction_id FROM reservations UNION SELECT final_transaction_id FROM reservations
  UNION SELECT initial_transaction_id FROM operations UNION SELECT final_transaction_id FROM operations
 ) OR (x.reference_id IN (SELECT id FROM scoped_requests)
  AND (left(x.idempotency_key,length('request-tuition-v1:hold:'))='request-tuition-v1:hold:'
   OR left(x.idempotency_key,length('request-tuition-v1:release:'))='request-tuition-v1:release:'))
), learner_accounts AS (
 SELECT a.* FROM public.financial_accounts a CROSS JOIN parameters p
 WHERE a.account_type='user_available' AND (a.owner_user_id=ANY(p.learner_ids)
  OR a.owner_user_id IN (SELECT learner_id FROM scoped_requests))
), violations AS (
 SELECT r.id AS request_id,'accepted_request_without_bound_reservation'::text AS check_name,
  jsonb_build_object('requestStatus',r.status,'fundingStatus',f.status) AS detail
 FROM scoped_requests r LEFT JOIN reservations f ON f.request_id=r.id
 WHERE r.status='accepted' AND f.status IS DISTINCT FROM 'bound'
 UNION ALL
 SELECT f.request_id,'reservation_snapshot_mismatch',jsonb_build_object('amountMinor',f.amount_minor::text,'slotCount',s.count)
 FROM reservations f JOIN scoped_requests r ON r.id=f.request_id JOIN slot_counts s ON s.id=r.id
 JOIN public.tutor_profiles t ON t.id=r.tutor_id
 LEFT JOIN public.class_listing_prices p ON CASE WHEN r.class_post_id IS NOT NULL THEN p.class_post_id=r.class_post_id
  ELSE p.tutor_offering_id=r.offering_id END
 WHERE ROW(f.learner_id,f.tutor_user_id,f.fee_per_session_minor,f.currency)
  IS DISTINCT FROM ROW(r.learner_id,t.user_id,r.fee_per_session_minor,r.currency)
 OR ROW(p.fee_per_session_minor,p.currency) IS DISTINCT FROM ROW(f.fee_per_session_minor,f.currency::char(3))
 OR f.amount_minor::numeric<>f.fee_per_session_minor::numeric*s.count OR f.session_count<>s.count OR f.expires_at IS DISTINCT FROM s.first_start
 OR f.slots_snapshot IS DISTINCT FROM (SELECT COALESCE(jsonb_agg(jsonb_build_array(x.id,extract(epoch FROM x.starts_at),extract(epoch FROM x.ends_at),
   x.source_tutor_availability_slot_id,x.source_class_post_schedule_slot_id,x.source_offer_session_slot_id) ORDER BY x.id),'[]'::jsonb)
  FROM public.request_schedule_slots x WHERE x.request_id=f.request_id)
 UNION ALL
 SELECT f.request_id,'reservation_request_state_mismatch',jsonb_build_object('requestStatus',r.status,'fundingStatus',f.status)
 FROM reservations f JOIN scoped_requests r ON r.id=f.request_id
 WHERE (f.status='reserved' AND r.status<>'pending') OR (f.status='bound' AND r.status<>'accepted')
  OR (f.status='refunded' AND r.status NOT IN ('cancelled','rejected','schedule_conflict'))
 UNION ALL
 SELECT f.request_id,'initial_hold_ledger_mismatch',jsonb_build_object('transactionId',f.initial_transaction_id)
 FROM reservations f LEFT JOIN public.ledger_transactions x ON x.id=f.initial_transaction_id
 WHERE x.status IS DISTINCT FROM 'posted' OR x.transaction_type IS DISTINCT FROM 'escrow_hold'
  OR x.idempotency_key IS DISTINCT FROM 'request-tuition-v1:hold:'||f.request_id
  OR (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)<>2
  OR NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=x.id AND a.owner_user_id=f.learner_id AND a.account_type='user_available' AND a.currency=f.currency AND e.amount_minor=-f.amount_minor)
  OR NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=f.currency AND e.amount_minor=f.amount_minor)
 UNION ALL
 SELECT f.request_id,'request_release_ledger_mismatch',jsonb_build_object('transactionId',f.final_transaction_id)
 FROM reservations f LEFT JOIN public.ledger_transactions x ON x.id=f.final_transaction_id WHERE f.status IN ('refunded','expired') AND (
  x.status IS DISTINCT FROM 'posted' OR x.transaction_type IS DISTINCT FROM 'refund'
  OR x.idempotency_key IS DISTINCT FROM 'request-tuition-v1:release:'||f.request_id
  OR (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)<>2
  OR NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=x.id AND a.owner_user_id=f.learner_id AND a.account_type='user_available' AND a.currency=f.currency AND e.amount_minor=f.amount_minor)
  OR NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=f.currency AND e.amount_minor=-f.amount_minor))
 UNION ALL
 SELECT f.request_id,'bound_set_or_sum_mismatch',jsonb_build_object('amountMinor',f.amount_minor::text,'sessionCount',f.session_count)
 FROM reservations f WHERE f.status='bound' AND (
  (SELECT count(*) FROM allocations a WHERE a.request_id=f.request_id)<>f.session_count
  OR (SELECT COALESCE(sum(a.amount_minor),0) FROM allocations a WHERE a.request_id=f.request_id)<>f.amount_minor
  OR (SELECT count(*) FROM public.lessons l WHERE l.request_id=f.request_id)<>f.session_count
  OR (SELECT count(DISTINCT l.request_schedule_slot_id) FROM public.lessons l WHERE l.request_id=f.request_id)<>f.session_count
  OR (SELECT count(*) FROM public.confirmed_schedule_slots c WHERE c.request_id=f.request_id AND c.status='confirmed')<>f.session_count)
 UNION ALL
 SELECT f.request_id,'unbound_request_has_booking_or_allocation',jsonb_build_object('fundingStatus',f.status)
 FROM reservations f WHERE f.status<>'bound' AND (
  EXISTS(SELECT 1 FROM allocations a WHERE a.request_id=f.request_id)
  OR EXISTS(SELECT 1 FROM public.lessons l WHERE l.request_id=f.request_id)
  OR EXISTS(SELECT 1 FROM public.confirmed_schedule_slots c WHERE c.request_id=f.request_id))
 UNION ALL
 SELECT a.request_id,'allocation_or_escrow_snapshot_mismatch',jsonb_build_object('lessonId',a.lesson_id,'escrowId',a.escrow_id)
 FROM allocations a LEFT JOIN reservations f ON f.request_id=a.request_id
 LEFT JOIN public.lessons l ON l.id=a.lesson_id LEFT JOIN operations o ON o.id=a.escrow_id
 LEFT JOIN public.request_schedule_slots s ON s.id=l.request_schedule_slot_id
 LEFT JOIN public.confirmed_schedule_slots c ON c.id=l.confirmed_schedule_slot_id
 WHERE f.status IS DISTINCT FROM 'bound' OR l.request_id IS DISTINCT FROM a.request_id OR o.lesson_id IS DISTINCT FROM l.id
  OR ROW(o.owner_user_id,o.beneficiary_user_id,o.amount_minor,o.currency,o.initial_transaction_id)
    IS DISTINCT FROM ROW(f.learner_id,f.tutor_user_id,a.amount_minor,f.currency,f.initial_transaction_id)
  OR o.kind IS DISTINCT FROM 'escrow' OR o.status NOT IN ('held','disputed','settled','refunded')
  OR a.amount_minor IS DISTINCT FROM f.fee_per_session_minor OR l.fee_per_session_minor IS DISTINCT FROM a.amount_minor
  OR l.currency IS DISTINCT FROM f.currency::char(3) OR l.learner_id IS DISTINCT FROM f.learner_id
  OR ROW(s.request_id,s.starts_at,s.ends_at) IS DISTINCT FROM ROW(l.request_id,l.starts_at,l.ends_at)
  OR ROW(c.request_id,c.source_request_schedule_slot_id,c.starts_at,c.ends_at,c.status)
    IS DISTINCT FROM ROW(l.request_id,s.id,l.starts_at,l.ends_at,'confirmed'::varchar)
 UNION ALL
 SELECT l.request_id,'lesson_without_allocation',jsonb_build_object('lessonId',l.id)
 FROM public.lessons l JOIN scoped_requests r ON r.id=l.request_id
 LEFT JOIN allocations a ON a.lesson_id=l.id WHERE a.lesson_id IS NULL
 UNION ALL
 SELECT l.request_id,'lesson_final_ledger_mismatch',jsonb_build_object('lessonId',l.id,'escrowId',o.id,'escrowStatus',o.status)
 FROM operations o JOIN public.lessons l ON l.id=o.lesson_id LEFT JOIN public.ledger_transactions x ON x.id=o.final_transaction_id
 WHERE (o.status IN ('held','disputed') AND o.final_transaction_id IS NOT NULL)
  OR (o.status IN ('settled','refunded') AND (x.status IS DISTINCT FROM 'posted'
   OR x.transaction_type IS DISTINCT FROM CASE WHEN o.status='settled' THEN 'lesson_settlement' ELSE 'refund' END
   OR (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)<>2
   OR NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=x.id AND a.owner_user_id=CASE WHEN o.status='settled' THEN o.beneficiary_user_id ELSE o.owner_user_id END
     AND a.account_type='user_available' AND a.currency=o.currency AND e.amount_minor=o.amount_minor)
   OR NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=o.currency AND e.amount_minor=-o.amount_minor)))
 UNION ALL
 SELECT x.reference_id,'unbalanced_or_nonposted_transaction',jsonb_build_object('transactionId',x.id,'status',x.status)
 FROM scoped_transactions x LEFT JOIN public.ledger_entries e ON e.transaction_id=x.id GROUP BY x.id,x.reference_id,x.status
 HAVING x.status<>'posted' OR count(e.id)<>2 OR COALESCE(sum(e.amount_minor),0)<>0
 UNION ALL
 SELECT x.reference_id,'duplicate_request_posting',jsonb_build_object('key',x.idempotency_key,'count',count(*))
 FROM scoped_transactions x WHERE x.reference_id IN (SELECT id FROM scoped_requests)
  AND (left(x.idempotency_key,length('request-tuition-v1:hold:'))='request-tuition-v1:hold:'
   OR left(x.idempotency_key,length('request-tuition-v1:release:'))='request-tuition-v1:release:')
 GROUP BY x.reference_id,x.idempotency_key HAVING count(*)<>1
 UNION ALL
 SELECT x.reference_id,'request_posting_without_reservation',jsonb_build_object('transactionId',x.id)
 FROM scoped_transactions x LEFT JOIN reservations f ON f.request_id=x.reference_id
 WHERE x.reference_id IN (SELECT id FROM scoped_requests) AND f.request_id IS NULL
 UNION ALL
 SELECT NULL::uuid,'negative_available_wallet_balance',jsonb_build_object('ownerId',a.owner_user_id,'balanceMinor',sum(e.amount_minor)::text)
 FROM learner_accounts a JOIN public.ledger_entries e ON e.financial_account_id=a.id
 JOIN public.ledger_transactions x ON x.id=e.transaction_id AND x.status='posted'
 GROUP BY a.id,a.owner_user_id HAVING sum(e.amount_minor)<0
)
SELECT jsonb_build_object(
 'scope_guard',(SELECT cardinality(request_ids)>0 OR cardinality(learner_ids)>0
   OR (run_namespace<>'REPLACE_WITH_RUN_NAMESPACE' AND length(run_namespace)>0) FROM parameters),
 'run_namespace',(SELECT run_namespace FROM parameters),
 'request_count',(SELECT count(*) FROM scoped_requests),
 'reservation_count',(SELECT count(*) FROM reservations),
 'allocation_count',(SELECT count(*) FROM allocations),
 'request_status_counts',(SELECT COALESCE(jsonb_object_agg(status,n),'{}'::jsonb) FROM (SELECT status,count(*) AS n FROM scoped_requests GROUP BY status) x),
 'funding_status_counts',(SELECT COALESCE(jsonb_object_agg(status,n),'{}'::jsonb) FROM (SELECT status,count(*) AS n FROM reservations GROUP BY status) x),
 'missing_explicit_request_ids',(SELECT COALESCE(jsonb_agg(id),'[]'::jsonb) FROM parameters p CROSS JOIN LATERAL unnest(p.request_ids) id WHERE NOT EXISTS(SELECT 1 FROM scoped_requests r WHERE r.id=id)),
 'violations',(SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.check_name,v.request_id),'[]'::jsonb) FROM violations v)
) AS reconciliation;
