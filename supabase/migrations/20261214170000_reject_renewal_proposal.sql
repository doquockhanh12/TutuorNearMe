BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE tnm_private.class_renewal_proposals
  ADD COLUMN rejected_at timestamptz,
  ADD COLUMN reject_operation_id uuid,
  ADD CONSTRAINT class_renewal_proposals_reject_pair_ck
    CHECK ((rejected_at IS NULL) = (reject_operation_id IS NULL)),
  ADD CONSTRAINT class_renewal_proposals_single_decision_ck
    CHECK (NOT (accepted_at IS NOT NULL AND rejected_at IS NOT NULL)),
  ADD CONSTRAINT class_renewal_proposals_rejected_before_deadline_ck
    CHECK (rejected_at IS NULL OR rejected_at < consent_deadline),
  ADD CONSTRAINT class_renewal_proposals_responder_reject_op_key
    UNIQUE (responder_id, reject_operation_id);

CREATE OR REPLACE FUNCTION tnm_private.guard_renewal_proposal_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  is_accept boolean;
  is_reject boolean;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Renewal proposals retain their history' USING ERRCODE='23514'; END IF;
  is_accept := NEW.accepted_at IS NOT NULL
    AND NEW.accept_operation_id IS NOT NULL
    AND NEW.address_confirmed IS NOT NULL
    AND NEW.accepted_at < OLD.consent_deadline
    AND NEW.rejected_at IS NULL
    AND NEW.reject_operation_id IS NULL;
  is_reject := NEW.rejected_at IS NOT NULL
    AND NEW.reject_operation_id IS NOT NULL
    AND NEW.rejected_at < OLD.consent_deadline
    AND NEW.accepted_at IS NULL
    AND NEW.accept_operation_id IS NULL
    AND NEW.address_confirmed IS NULL;
  IF ROW(NEW.id,NEW.original_request_id,NEW.learner_id,NEW.tutor_user_id,NEW.tutor_id,NEW.proposer_id,NEW.responder_id,NEW.proposer_role,NEW.responder_role,NEW.operation_id,NEW.proposed_terms,NEW.original_terms,NEW.notification_id,NEW.notified_at,NEW.consent_deadline)
    IS DISTINCT FROM ROW(OLD.id,OLD.original_request_id,OLD.learner_id,OLD.tutor_user_id,OLD.tutor_id,OLD.proposer_id,OLD.responder_id,OLD.proposer_role,OLD.responder_role,OLD.operation_id,OLD.proposed_terms,OLD.original_terms,OLD.notification_id,OLD.notified_at,OLD.consent_deadline)
    OR OLD.accepted_at IS NOT NULL
    OR OLD.rejected_at IS NOT NULL
    OR NOT (is_accept OR is_reject) THEN
    RAISE EXCEPTION 'Renewal proposal terms and decisions are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.renewal_proposal_present(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('proposalId',p.id,'originalRequestId',p.original_request_id,
    'terms',p.proposed_terms,'originalTerms',p.original_terms,'notifiedAt',p.notified_at,
    'consentDeadline',p.consent_deadline,'acceptedAt',p.accepted_at,'addressConfirmed',p.address_confirmed,
    'proposerRole',p.proposer_role,'responderRole',p.responder_role,
    'status',CASE WHEN p.accepted_at IS NOT NULL THEN 'counterparty_consented'
      WHEN p.rejected_at IS NOT NULL THEN 'rejected'
      WHEN clock_timestamp()>=p.consent_deadline THEN 'expired' ELSE 'pending' END,
    'requestId',r.id,'fundingDeadline',tnm_private.renewal_request_match_deadline(r.id),
    'fundingStatus',CASE WHEN r.id IS NULL THEN 'unavailable'
      WHEN r.status IN ('cancelled','rejected','expired','schedule_conflict') THEN r.status
      WHEN reservation.status IS NOT NULL THEN reservation.status
      WHEN tnm_private.renewal_request_match_deadline(r.id)<=clock_timestamp() THEN 'expired' ELSE 'unfunded' END,
    'classCreated',coalesce(r.status='accepted',false))
  FROM tnm_private.class_renewal_proposals p
  LEFT JOIN public.tutoring_requests r ON r.renewal_proposal_id=p.id
  LEFT JOIN tnm_private.request_tuition_reservations reservation ON reservation.request_id=r.id
  WHERE p.id=p_id;
$$;

CREATE FUNCTION pg_temp.patch_renewal_accept(p_fn regprocedure, p_old text, p_new text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text := replace(pg_get_functiondef(p_fn), chr(13), '');
BEGIN
  IF length(definition) - length(replace(definition, p_old, '')) <> length(p_old) THEN
    RAISE EXCEPTION 'Unexpected renewal acceptance gate %', p_fn;
  END IF;
  EXECUTE replace(definition, p_old, p_new);
END $$;

SELECT pg_temp.patch_renewal_accept(
  'tnm_private.accept_renewal_proposal(uuid,uuid,uuid,uuid,boolean)',
  $old$IF p.accepted_at IS NOT NULL THEN$old$,
  $new$IF p.rejected_at IS NOT NULL THEN
  RAISE EXCEPTION 'Renewal already decided' USING ERRCODE='RN010';
 END IF;
 IF p.accepted_at IS NOT NULL THEN$new$
);

DROP FUNCTION pg_temp.patch_renewal_accept(regprocedure, text, text);

CREATE FUNCTION tnm_private.reject_renewal_proposal(p_actor uuid,p_session uuid,p_id uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p tnm_private.class_renewal_proposals; stamp timestamptz;
BEGIN
  IF p_id IS NULL OR p_operation IS NULL THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='RN001'; END IF;
  SELECT * INTO p FROM tnm_private.class_renewal_proposals WHERE id=p_id AND responder_id=p_actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'Renewal proposal not found' USING ERRCODE='RN003'; END IF;
  PERFORM tnm_private.renewal_proposal_session(p_actor,p_session,p.responder_role);
  PERFORM 1 FROM public.users WHERE id IN(p.learner_id,p.tutor_user_id) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.tutor_profiles WHERE id=p.tutor_id AND user_id=p.tutor_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Renewal proposal not found' USING ERRCODE='RN003'; END IF;
  PERFORM 1 FROM public.tutoring_requests WHERE id=p.original_request_id AND learner_id=p.learner_id
    AND tutor_id=p.tutor_id AND status='accepted' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Renewal proposal not found' USING ERRCODE='RN003'; END IF;
  SELECT * INTO p FROM tnm_private.class_renewal_proposals WHERE id=p_id AND responder_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Renewal proposal not found' USING ERRCODE='RN003'; END IF;
  PERFORM tnm_private.renewal_proposal_session(p_actor,p_session,p.responder_role);
  IF p.rejected_at IS NOT NULL THEN
    IF p.reject_operation_id IS DISTINCT FROM p_operation THEN
      RAISE EXCEPTION 'Renewal already decided' USING ERRCODE='RN010';
    END IF;
    RETURN tnm_private.renewal_proposal_present(p.id);
  END IF;
  IF p.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Renewal already decided' USING ERRCODE='RN010';
  END IF;
  IF EXISTS (
    SELECT 1 FROM tnm_private.class_renewal_proposals other
    WHERE other.responder_id=p_actor
      AND (other.reject_operation_id=p_operation OR other.accept_operation_id=p_operation)
      AND other.id<>p.id
  ) THEN
    RAISE EXCEPTION 'Renewal operation reused' USING ERRCODE='RN010';
  END IF;
  stamp:=clock_timestamp();
  IF stamp>=p.consent_deadline THEN RAISE EXCEPTION 'Renewal proposal expired' USING ERRCODE='RN009'; END IF;
  UPDATE tnm_private.class_renewal_proposals SET rejected_at=stamp,reject_operation_id=p_operation WHERE id=p.id;
  INSERT INTO public.notifications(recipient_id,type,title,body,created_at)
  VALUES(p.proposer_id,'class_renewal_rejected','Đề xuất gia hạn đã bị từ chối','Đối phương đã từ chối đề xuất gia hạn lớp học. Bạn có thể gửi đề xuất mới nếu muốn điều chỉnh điều kiện.',stamp);
  RETURN tnm_private.renewal_proposal_present(p.id);
END $$;

REVOKE ALL ON FUNCTION tnm_private.reject_renewal_proposal(uuid,uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.reject_renewal_proposal(uuid,uuid,uuid,uuid)
  TO tnm_backend;

COMMIT;
