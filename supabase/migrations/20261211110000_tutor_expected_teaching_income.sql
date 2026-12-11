BEGIN;
SET LOCAL lock_timeout = '5s';

-- Facts only: amounts and allocation policy are calculated by the caller.
CREATE FUNCTION tnm_private.tutor_class_closeout_facts(p_actor uuid, p_request uuid)
RETURNS TABLE (
  request_id uuid,
  expected_count integer,
  reserved_hundredths text,
  platform_fee_bps integer,
  chargeable_termination_role text,
  lessons jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id', true)
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=p_actor AND u.role='tutor' AND u.status='active') THEN
    RAISE EXCEPTION 'Tutor account required' USING ERRCODE='42501';
  END IF;

  RETURN QUERY
  SELECT r.id, f.session_count, (f.amount_minor::numeric * 100)::text, fee.platform_fee_bps,
    tnm_private.class_unilateral_termination_liable_role(r.id),
    (SELECT jsonb_agg(jsonb_build_object(
      'id', l.id, 'requestId', r.id, 'feeHundredths', (a.amount_minor::numeric * 100)::text,
      'outcome', CASE WHEN tnm_private.class_termination_cancelled_lesson(r.id,l.id) THEN 'terminated'
        WHEN tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed'
          AND NOT tnm_private.class_absence_cancelled_lesson(l.id) THEN 'taught'
        ELSE 'refundable' END,
      'tutorAbsence', tutor_absence.weight_half_units,
      'learnerAbsence', learner_absence.weight_half_units
    ) ORDER BY l.starts_at,l.id)
      FROM public.lessons l
      JOIN tnm_private.request_tuition_allocations a ON a.request_id=r.id AND a.lesson_id=l.id
      JOIN tnm_private.class_absence_liability_rows(r.id) tutor_absence
        ON tutor_absence.lesson_id=l.id AND tutor_absence.actor_role='tutor'
      JOIN tnm_private.class_absence_liability_rows(r.id) learner_absence
        ON learner_absence.lesson_id=l.id AND learner_absence.actor_role='learner'
      WHERE l.request_id=r.id)
  FROM public.tutoring_requests r
  JOIN public.tutor_profiles tutor ON tutor.id=r.tutor_id AND tutor.user_id=p_actor
  JOIN tnm_private.class_financial_closeouts closeout ON closeout.request_id=r.id
  JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id AND f.tutor_user_id=p_actor
  JOIN tnm_private.class_fee_snapshots fee ON fee.request_id=r.id
  WHERE (p_request IS NULL OR r.id=p_request)
    AND r.status='accepted' AND f.status='bound' AND f.session_count>0
    AND fee.platform_fee_bps BETWEEN 0 AND 10000
    AND coalesce(tnm_private.canonical_bound_funding_valid(r.id),false)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s WHERE s.request_id=r.id)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_settlement_worker_retries retry
      WHERE retry.request_id=r.id AND retry.reconciliation_required)
    AND NOT coalesce(tnm_private.lesson_settlement_has_appeal_hold(r.id,NULL),true)
    AND coalesce(tnm_private.class_material_obligations_ready(r.id,greatest(closeout.closed_at,statement_timestamp())),false)
    AND cardinality(tnm_private.class_verified_absence_conflicts(r.id))=0
    AND NOT EXISTS (
      SELECT 1 FROM tnm_private.class_appeal_cases c
      LEFT JOIN public.lessons l ON l.id=c.lesson_id AND l.request_id=c.request_id
      WHERE c.request_id=r.id AND NOT coalesce(
        (c.issue_kind='teaching_outcome' AND c.finalized_at IS NOT NULL)
        OR (c.issue_kind='absence' AND c.finalized_at IS NOT NULL AND l.id IS NOT NULL
          AND c.subject_id=l.id AND c.responsible_role IN ('learner','tutor')
          AND c.responsible_account_id=CASE WHEN c.responsible_role='learner' THEN r.learner_id ELSE f.tutor_user_id END
          AND (SELECT count(*) FROM tnm_private.class_absence_appeal_verdict(l.id,c.responsible_role,c.responsible_account_id) v
            WHERE v.finalized_at=c.finalized_at AND v.outcome IN ('verified_absence','not_verified','force_majeure'))=1)
        OR (c.issue_kind='attendance' AND c.finalized_at IS NOT NULL AND l.id IS NOT NULL
          AND c.responsible_role='tutor' AND c.responsible_account_id=f.tutor_user_id
          AND (SELECT count(*) FROM tnm_private.class_attendance_appeal_verdict(c.subject_id,c.id) v
            WHERE v.finalized_at=c.finalized_at AND v.outcome IN ('verified','rejected'))=1)
        OR tnm_private.class_termination_appeal_verdict(c) IS NOT NULL
        OR tnm_private.class_independent_appeal_verdict(c) IN ('material_qualified','material_not_qualified','ledger_no_discrepancy'),false)
    )
    AND NOT EXISTS (
      SELECT 1 FROM tnm_private.class_terminations k WHERE k.request_id=r.id AND (
        (k.effective_at IS NULL AND statement_timestamp()<k.voluntary_cutoff)
        OR (k.effective_at IS NOT NULL AND k.legal_decision_id IS NULL AND (
          (k.agreed IS DISTINCT FROM true AND NOT EXISTS (SELECT 1 FROM tnm_private.class_termination_appeal_subject(r.id)))
          OR NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=r.id
            AND tnm_private.class_termination_cancelled_lesson(r.id,l.id))))
      )
    )
    AND (SELECT count(*) FROM public.lessons l WHERE l.request_id=r.id)=f.session_count
    AND (SELECT count(*) FROM tnm_private.request_tuition_allocations a WHERE a.request_id=r.id)=f.session_count
    AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(r.id))=2*f.session_count
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_absence_liability_rows(r.id) a
      WHERE NOT coalesce((a.state='clear' AND a.weight_half_units=0)
        OR (a.state='verified' AND a.weight_half_units IN (1,2)),false))
    AND NOT EXISTS (SELECT 1 FROM public.lessons l CROSS JOIN (VALUES ('learner'),('tutor')) party(actor_role)
      WHERE l.request_id=r.id AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(r.id) a
        WHERE a.lesson_id=l.id AND a.actor_role=party.actor_role
          AND ((a.state='clear' AND a.weight_half_units=0) OR (a.state='verified' AND a.weight_half_units IN (1,2))))<>1)
    AND NOT EXISTS (SELECT 1 FROM public.lessons l JOIN tnm_private.class_absence_liability_rows(r.id) a ON a.lesson_id=l.id
      WHERE l.request_id=r.id AND a.state='verified'
        AND ((tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed' AND NOT tnm_private.class_absence_cancelled_lesson(l.id))
          OR tnm_private.class_termination_cancelled_lesson(r.id,l.id)))
    AND NOT EXISTS (SELECT 1 FROM public.lessons l
      LEFT JOIN tnm_private.request_tuition_allocations a ON a.lesson_id=l.id AND a.request_id=r.id
      LEFT JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE l.request_id=r.id AND (a.lesson_id IS NULL OR a.amount_minor IS DISTINCT FROM f.fee_per_session_minor
        OR o.status IS DISTINCT FROM 'held' OR o.final_transaction_id IS NOT NULL
        OR (coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id),'') NOT IN ('completed','not_completed')
          AND NOT tnm_private.class_absence_cancelled_lesson(l.id) AND NOT tnm_private.class_termination_cancelled_lesson(r.id,l.id))
        OR (tnm_private.class_termination_cancelled_lesson(r.id,l.id) AND tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed')));
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_class_closeout_facts(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_class_closeout_facts(uuid,uuid) TO tnm_backend;
COMMIT;
