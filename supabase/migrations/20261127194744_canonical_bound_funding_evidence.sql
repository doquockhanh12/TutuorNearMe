BEGIN;
SET LOCAL lock_timeout = '5s';

-- Reconcile the immutable commercial and funding evidence retained at BIND.
-- Current catalog prices are intentionally irrelevant after agreement. This is
-- only for canonical bound classes; legacy funding predicates are unchanged.
CREATE FUNCTION tnm_private.canonical_bound_funding_valid(p_request uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
SELECT EXISTS (
  SELECT 1 FROM tnm_private.request_tuition_reservations f
  JOIN public.tutoring_requests r ON r.id=f.request_id AND r.status='accepted'
  JOIN public.tutor_profiles t ON t.id=r.tutor_id AND t.user_id=f.tutor_user_id
  JOIN public.ledger_transactions x ON x.id=f.initial_transaction_id AND x.status='posted'
    AND x.transaction_type='escrow_hold' AND x.currency='VND'
    AND x.reference_type='wallet_staging_sandbox' AND x.reference_id=r.id
    AND x.idempotency_key='request-tuition-v1:hold:' || r.id::text
    AND x.metadata @> '{"namespace":"wallet-staging-v1","sandbox":true}'::jsonb
  WHERE f.request_id=p_request AND f.status='bound' AND f.bound_at IS NOT NULL AND f.final_transaction_id IS NULL
    AND f.learner_id=r.learner_id AND f.fee_per_session_minor=r.fee_per_session_minor
    AND f.currency='VND' AND r.currency=f.currency AND f.session_count>0
    AND f.amount_minor::numeric=f.fee_per_session_minor::numeric*f.session_count
    AND f.session_count=(SELECT count(*) FROM public.request_schedule_slots WHERE request_id=r.id)
    AND f.slots_snapshot=tnm_private.request_tuition_slots(r.id)
    AND ((r.source_type='direct' AND f.expires_at=tnm_private.direct_request_funding_deadline(r.id)
        AND EXISTS(SELECT 1 FROM tnm_private.direct_request_consents c WHERE c.request_id=r.id AND f.created_at>=c.funding_requested_at))
      OR (r.source_type='class_application' AND f.expires_at=least(r.created_at+interval '24 hours',
        (SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)))
      OR (r.source_type='chat_offer' AND f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)))
    AND NOT EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=r.id AND status NOT IN ('proposed','confirmed'))
    AND (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)=2
    AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
      WHERE e.transaction_id=x.id AND a.owner_user_id=f.learner_id AND a.account_type='user_available'
        AND a.currency='VND' AND e.amount_exact=-f.amount_minor::numeric AND e.fraction_hundredths=0)
    AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
      WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability'
        AND a.currency='VND' AND e.amount_exact=f.amount_minor::numeric AND e.fraction_hundredths=0)
    AND (SELECT count(*) FROM public.lessons WHERE request_id=r.id)=f.session_count
    AND (SELECT count(DISTINCT request_schedule_slot_id) FROM public.lessons WHERE request_id=r.id)=f.session_count
    AND (SELECT count(*) FROM tnm_private.request_tuition_allocations WHERE request_id=r.id)=f.session_count
    AND NOT EXISTS (
      SELECT 1 FROM public.lessons l
      LEFT JOIN public.request_schedule_slots s ON s.id=l.request_schedule_slot_id
      LEFT JOIN public.confirmed_schedule_slots c ON c.id=l.confirmed_schedule_slot_id
      LEFT JOIN tnm_private.request_tuition_allocations a ON a.lesson_id=l.id AND a.request_id=r.id
      LEFT JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE l.request_id=r.id AND (
        s.request_id IS DISTINCT FROM r.id OR c.request_id IS DISTINCT FROM r.id
        OR c.source_request_schedule_slot_id IS DISTINCT FROM s.id
        OR c.status IS NULL OR c.status NOT IN ('confirmed','cancelled')
        OR c.learner_id IS DISTINCT FROM f.learner_id OR c.tutor_id IS DISTINCT FROM r.tutor_id
        OR c.starts_at IS DISTINCT FROM s.starts_at OR c.ends_at IS DISTINCT FROM s.ends_at
        OR (c.status='cancelled' AND NOT EXISTS (
          SELECT 1 FROM public.lesson_cancellations k
          WHERE k.lesson_id=l.id AND l.status='cancelled' AND k.cancelled_at=c.cancelled_at
            AND k.cancelled_at<l.starts_at
            AND (
              EXISTS (SELECT 1 FROM tnm_private.lesson_absence_notices n
                WHERE n.id=k.absence_notice_id AND n.lesson_id=l.id)
              OR EXISTS (SELECT 1 FROM tnm_private.class_terminations term
                WHERE term.id=k.class_termination_id AND term.request_id=r.id AND term.effective_at=k.cancelled_at)
            )
        ))
        OR l.starts_at IS DISTINCT FROM s.starts_at OR l.ends_at IS DISTINCT FROM s.ends_at
        OR l.learner_id IS DISTINCT FROM f.learner_id OR l.tutor_id IS DISTINCT FROM r.tutor_id
        OR l.fee_per_session_minor IS DISTINCT FROM f.fee_per_session_minor OR l.currency IS DISTINCT FROM f.currency
        OR a.lesson_id IS NULL OR a.amount_minor IS DISTINCT FROM f.fee_per_session_minor
        OR o.id IS NULL OR o.lesson_id IS DISTINCT FROM l.id OR o.operation_id IS DISTINCT FROM l.id
        OR o.kind IS DISTINCT FROM 'escrow' OR o.owner_user_id IS DISTINCT FROM f.learner_id
        OR o.beneficiary_user_id IS DISTINCT FROM f.tutor_user_id OR o.amount_minor IS DISTINCT FROM a.amount_minor
        OR o.currency IS DISTINCT FROM f.currency OR o.status NOT IN ('held','disputed')
        OR o.initial_transaction_id IS DISTINCT FROM f.initial_transaction_id OR o.final_transaction_id IS NOT NULL
      )
    )
);
$$;
REVOKE ALL ON FUNCTION tnm_private.canonical_bound_funding_valid(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.class_agreed_termination_cancelled_lesson(p_request uuid, p_lesson uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM tnm_private.class_terminations term
    JOIN public.lessons l ON l.request_id=term.request_id AND l.id=p_lesson
    JOIN public.lesson_cancellations k ON k.lesson_id=l.id AND k.class_termination_id=term.id
    JOIN public.confirmed_schedule_slots s ON s.id=l.confirmed_schedule_slot_id AND s.request_id=l.request_id
    WHERE term.request_id=p_request AND term.agreed IS TRUE AND term.responded_at<=term.effective_at
      AND term.effective_at<term.voluntary_cutoff AND term.responded_at<=term.response_deadline
      AND l.status='cancelled' AND k.absence_notice_id IS NULL AND k.cancelled_at=term.effective_at
      AND k.cancelled_at<l.starts_at AND s.status='cancelled' AND s.cancelled_at=k.cancelled_at
  );
$$;
REVOKE ALL ON FUNCTION tnm_private.class_agreed_termination_cancelled_lesson(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.class_material_obligations_ready(p_request uuid,p_as_of timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce((
    SELECT p_as_of IS NOT NULL AND reservation.session_count>0
      AND count(o.lesson_id)=reservation.session_count
      AND min(o.original_ordinal)=1 AND max(o.original_ordinal)=reservation.session_count
      AND bool_and(o.obligation_state IN ('cancelled_before_teaching','deadline_elapsed_with_resolved_materials'))
    FROM tnm_private.request_tuition_reservations reservation
    CROSS JOIN LATERAL tnm_private.class_material_obligation_state(p_request,p_as_of) o
    WHERE reservation.request_id=p_request AND reservation.status='bound'
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_terminations k WHERE k.request_id=p_request AND k.effective_at IS NOT NULL)
    GROUP BY reservation.session_count
  ),false) OR EXISTS (
    SELECT 1 FROM tnm_private.class_terminations term
    WHERE term.request_id=p_request AND term.effective_at<=p_as_of
      AND EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=p_request
        AND tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id))
      -- Audit retained material at the termination instant, without introducing
      -- submission deadlines for the cancelled lessons.
      AND NOT EXISTS (
        SELECT 1 FROM public.lesson_materials m
        JOIN public.lessons l ON l.id=m.lesson_id AND l.request_id=p_request
        JOIN public.tutor_profiles t ON t.id=l.tutor_id AND t.user_id=m.uploaded_by
        LEFT JOIN tnm_private.lesson_material_uploads u ON u.id=m.id AND u.ready_at=m.created_at
          AND (u.lesson_id,u.uploaded_by,u.kind,u.size_bytes,u.sha256)=(m.lesson_id,m.uploaded_by,m.kind,m.size_bytes,m.sha256::text)
        WHERE m.created_at<=term.effective_at AND u.id IS NULL
          AND NOT tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id)
      )
  );
$$;
COMMIT;
