BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX class_terminations_discipline_window
  ON tnm_private.class_terminations(requested_by, requested_role, effective_at, request_id)
  WHERE effective_at IS NOT NULL AND agreed IS DISTINCT FROM true;

CREATE TABLE tnm_private.class_termination_discipline_refs (
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  account_role text NOT NULL CHECK (account_role IN ('learner', 'tutor')),
  anchor_request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  window_opened_at timestamptz NOT NULL,
  window_ends_at timestamptz NOT NULL CHECK (window_ends_at > window_opened_at),
  request_ids uuid[] NOT NULL,
  warning_id uuid UNIQUE REFERENCES public.account_warnings(id) ON DELETE RESTRICT,
  accepting_id uuid UNIQUE REFERENCES public.account_restrictions(id) ON DELETE RESTRICT,
  posting_id uuid UNIQUE REFERENCES public.account_restrictions(id) ON DELETE RESTRICT,
  PRIMARY KEY (account_id, account_role, anchor_request_id),
  CHECK ((accepting_id IS NULL) = (posting_id IS NULL))
);
ALTER TABLE tnm_private.class_termination_discipline_refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_termination_discipline_refs
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.class_termination_discipline_windows(p_account uuid, p_role text)
RETURNS TABLE(anchor_request_id uuid, window_opened_at timestamptz, window_ends_at timestamptz, request_ids uuid[])
LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE incident record;
BEGIN
  FOR incident IN
    SELECT term.request_id, term.effective_at
    FROM tnm_private.class_terminations term
    CROSS JOIN LATERAL tnm_private.class_termination_appeal_subject(term.request_id) audited
    LEFT JOIN tnm_private.class_appeal_cases appeal
      ON appeal.request_id = term.request_id AND appeal.issue_kind = 'termination'
      AND appeal.subject_id = audited.termination_id AND appeal.lesson_id = audited.anchor_lesson_id
      AND appeal.responsible_account_id = p_account AND appeal.responsible_role = p_role
    WHERE term.requested_by = p_account AND term.requested_role = p_role
      AND term.effective_at IS NOT NULL AND term.agreed IS DISTINCT FROM true
      AND coalesce(tnm_private.class_termination_appeal_verdict(appeal) = 'termination_chargeable', NOT audited.exempt)
    ORDER BY term.effective_at, term.request_id
  LOOP
    IF anchor_request_id IS NULL OR incident.effective_at >= window_ends_at THEN
      IF anchor_request_id IS NOT NULL THEN RETURN NEXT; END IF;
      anchor_request_id := incident.request_id;
      window_opened_at := incident.effective_at;
      window_ends_at := ((incident.effective_at AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '1 month')
        AT TIME ZONE 'Asia/Ho_Chi_Minh';
      request_ids := ARRAY[incident.request_id];
    ELSE
      request_ids := array_append(request_ids, incident.request_id);
    END IF;
  END LOOP;
  IF anchor_request_id IS NOT NULL THEN RETURN NEXT; END IF;
END $$;

-- Audit and appeal commands take this participant lock before obtaining any
-- request lock. Read historical authority without locking those other classes.
CREATE FUNCTION tnm_private.reconcile_class_termination_discipline(p_account uuid, p_role text, p_request uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  stamp timestamptz;
  cycle record;
  violation_count integer;
  warning uuid;
  accepting uuid;
  posting uuid;
  details jsonb;
  source_cycle jsonb;
BEGIN
  PERFORM 1 FROM public.users u WHERE u.id = p_account AND u.role = p_role
    AND p_role IN ('learner', 'tutor') FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  stamp := clock_timestamp();

  FOR cycle IN
    SELECT coalesce(w.anchor_request_id, r.anchor_request_id) AS anchor_id,
      coalesce(w.window_opened_at, r.window_opened_at) AS opened_at,
      coalesce(w.window_ends_at, r.window_ends_at) AS ends_at,
      coalesce(w.request_ids, '{}'::uuid[]) AS request_ids,
      r.warning_id, r.accepting_id, r.posting_id, r.anchor_request_id AS recorded
    FROM tnm_private.class_termination_discipline_windows(p_account, p_role) w
    FULL JOIN (
      SELECT * FROM tnm_private.class_termination_discipline_refs ref
      WHERE ref.account_id = p_account AND ref.account_role = p_role
    ) r USING (anchor_request_id)
    ORDER BY opened_at, anchor_id
  LOOP
    violation_count := cardinality(cycle.request_ids);
    warning := cycle.warning_id;
    accepting := cycle.accepting_id;
    posting := cycle.posting_id;
    details := jsonb_build_object('accountId', p_account, 'role', p_role, 'anchorRequestId', cycle.anchor_id,
      'windowOpenedAt', cycle.opened_at, 'windowEndsAt', cycle.ends_at, 'windowTimezone', 'Asia/Ho_Chi_Minh',
      'requestIds', cycle.request_ids, 'violationCount', violation_count);
    IF p_request = ANY(cycle.request_ids) THEN source_cycle := details; END IF;

    IF violation_count >= 5 AND warning IS NULL THEN
      INSERT INTO public.account_warnings(user_id, reason, issued_at)
      VALUES(p_account, 'Đã xác minh đủ năm lớp chấm dứt trước hạn không được miễn trừ trong cùng cửa sổ tháng.', stamp)
      RETURNING id INTO warning;
      INSERT INTO public.audit_logs(action, entity_type, entity_id, metadata)
      VALUES('class.termination.warning.issued', 'account_warning', warning, details);
      INSERT INTO public.notifications(recipient_id, type, title, body)
      VALUES(p_account, 'class_termination_warning', 'Cảnh cáo chấm dứt lớp trước hạn',
        'Đã ghi nhận ít nhất năm lớp chấm dứt trước hạn không được miễn trừ trong cùng cửa sổ tháng.');
    ELSIF violation_count < 5 AND warning IS NOT NULL THEN
      UPDATE public.account_warnings SET revoked_at = stamp,
        revoke_reason = 'Đã tính lại căn cứ chấm dứt lớp trước hạn.'
      WHERE id = warning AND user_id = p_account AND revoked_at IS NULL;
      INSERT INTO public.audit_logs(action, entity_type, entity_id, metadata)
      VALUES('class.termination.warning.revoked', 'account_warning', warning, details);
      warning := NULL;
    END IF;

    IF violation_count >= 6 AND stamp >= cycle.opened_at AND stamp < cycle.ends_at AND accepting IS NULL THEN
      INSERT INTO public.account_restrictions(user_id, restriction_type, reason, starts_at, ends_at)
      VALUES(p_account, 'cannot_accept_classes', 'Đủ sáu lớp chấm dứt trước hạn không được miễn trừ.', stamp, cycle.ends_at)
      RETURNING id INTO accepting;
      INSERT INTO public.account_restrictions(user_id, restriction_type, reason, starts_at, ends_at)
      VALUES(p_account, 'cannot_post_classes', 'Đủ sáu lớp chấm dứt trước hạn không được miễn trừ.', stamp, cycle.ends_at)
      RETURNING id INTO posting;
      INSERT INTO public.audit_logs(action, entity_type, entity_id, metadata)
      VALUES('class.termination.restriction.issued', 'tutoring_requests', cycle.anchor_id,
        details || jsonb_build_object('restrictionIds', jsonb_build_array(accepting, posting)));
      INSERT INTO public.notifications(recipient_id, type, title, body)
      VALUES(p_account, 'class_termination_restriction', 'Tạm ngừng nhận và đăng lớp mới',
        'Bạn vẫn tiếp tục thực hiện các nghĩa vụ của lớp đang có. Hạn chế do chấm dứt lớp hết hiệu lực khi cửa sổ tháng kết thúc.');
    ELSIF violation_count < 6 AND accepting IS NOT NULL THEN
      UPDATE public.account_restrictions SET lifted_at = stamp
      WHERE id IN (accepting, posting) AND user_id = p_account AND lifted_at IS NULL;
      INSERT INTO public.audit_logs(action, entity_type, entity_id, metadata)
      VALUES('class.termination.restriction.lifted', 'tutoring_requests', cycle.anchor_id,
        details || jsonb_build_object('restrictionIds', jsonb_build_array(accepting, posting)));
      accepting := NULL;
      posting := NULL;
    END IF;

    IF warning IS NOT NULL OR accepting IS NOT NULL OR cycle.recorded IS NOT NULL THEN
      INSERT INTO tnm_private.class_termination_discipline_refs
        (account_id, account_role, anchor_request_id, window_opened_at, window_ends_at,
          request_ids, warning_id, accepting_id, posting_id)
      VALUES(p_account, p_role, cycle.anchor_id, cycle.opened_at, cycle.ends_at,
        cycle.request_ids, warning, accepting, posting)
      ON CONFLICT (account_id, account_role, anchor_request_id) DO UPDATE
      SET request_ids = EXCLUDED.request_ids, warning_id = EXCLUDED.warning_id,
        accepting_id = EXCLUDED.accepting_id, posting_id = EXCLUDED.posting_id;
    END IF;
  END LOOP;

  IF p_request IS NOT NULL THEN
    INSERT INTO public.audit_logs(action, entity_type, entity_id, metadata)
    VALUES('class.termination.discipline.reconciled', 'tutoring_requests', p_request,
      jsonb_build_object('accountId', p_account, 'role', p_role, 'counted', source_cycle IS NOT NULL, 'window', source_cycle));
  END IF;
END $$;

CREATE FUNCTION tnm_private.reconcile_discipline_from_termination_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE term tnm_private.class_terminations;
BEGIN
  SELECT * INTO STRICT term FROM tnm_private.class_terminations WHERE id = NEW.termination_id;
  PERFORM tnm_private.reconcile_class_termination_discipline(term.requested_by, term.requested_role, term.request_id);
  RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.reconcile_discipline_from_termination_appeal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF tnm_private.class_termination_appeal_verdict(NEW) IS NOT NULL THEN
    PERFORM tnm_private.reconcile_class_termination_discipline(NEW.responsible_account_id, NEW.responsible_role, NEW.request_id);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER class_termination_discipline_on_audit AFTER INSERT ON tnm_private.class_termination_financial_audits
  FOR EACH ROW EXECUTE FUNCTION tnm_private.reconcile_discipline_from_termination_audit();
CREATE TRIGGER class_termination_discipline_on_appeal AFTER UPDATE OF finalized_at ON tnm_private.class_appeal_cases
  FOR EACH ROW WHEN (OLD.finalized_at IS NULL AND NEW.finalized_at IS NOT NULL AND NEW.issue_kind = 'termination')
  EXECUTE FUNCTION tnm_private.reconcile_discipline_from_termination_appeal();

REVOKE ALL ON FUNCTION tnm_private.class_termination_discipline_windows(uuid, text),
  tnm_private.reconcile_class_termination_discipline(uuid, text, uuid),
  tnm_private.reconcile_discipline_from_termination_audit(),
  tnm_private.reconcile_discipline_from_termination_appeal()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

-- Existing verified windows already above a threshold use the same reconciliation.
DO $initialize$
DECLARE party record;
BEGIN
  FOR party IN
    SELECT term.requested_by, term.requested_role FROM tnm_private.class_terminations term
    JOIN tnm_private.class_termination_financial_audits audit ON audit.termination_id = term.id
    WHERE term.effective_at IS NOT NULL AND term.agreed IS DISTINCT FROM true
    GROUP BY term.requested_by, term.requested_role HAVING count(*) >= 5
    ORDER BY term.requested_by, term.requested_role
  LOOP
    PERFORM tnm_private.reconcile_class_termination_discipline(party.requested_by, party.requested_role, NULL);
  END LOOP;
END $initialize$;

COMMIT;
