BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.tutoring_requests ADD COLUMN renewal_proposal_id uuid UNIQUE
  REFERENCES tnm_private.class_renewal_proposals(id) ON DELETE RESTRICT;
ALTER TABLE public.tutoring_requests
  DROP CONSTRAINT tutoring_requests_check,
  DROP CONSTRAINT tutoring_requests_source_type_check,
  DROP CONSTRAINT tutoring_requests_source_exact_ck,
  ADD CONSTRAINT tutoring_requests_source_type_check
    CHECK(source_type IN ('direct','class_application','chat_offer','renewal')),
  ADD CONSTRAINT tutoring_requests_source_exact_ck CHECK (
    (source_type='direct' AND num_nonnulls(class_application_id,commercial_offer_id,renewal_proposal_id)=0)
    OR (source_type='class_application' AND class_application_id IS NOT NULL AND class_post_id IS NOT NULL
        AND num_nonnulls(commercial_offer_id,renewal_proposal_id)=0)
    OR (source_type='chat_offer' AND commercial_offer_id IS NOT NULL
        AND num_nonnulls(class_application_id,renewal_proposal_id)=0)
    OR (source_type='renewal' AND renewal_proposal_id IS NOT NULL
        AND num_nonnulls(class_post_id,offering_id,class_application_id,commercial_offer_id)=0)
  );
ALTER TABLE public.confirmed_schedule_slots
  DROP CONSTRAINT confirmed_schedule_slots_source_type_check,
  ADD CONSTRAINT confirmed_schedule_slots_source_type_check
    CHECK(source_type IN ('direct','class_application','chat_offer','renewal'));
ALTER TABLE tnm_private.class_fee_snapshots DROP CONSTRAINT class_fee_snapshots_source_check,
  ADD CONSTRAINT class_fee_snapshots_source_check
    CHECK(source IN ('direct_consent','class_application','chat_offer_acceptance','renewal_consent'));

CREATE FUNCTION tnm_private.renewal_request_terms_match(r public.tutoring_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM tnm_private.class_renewal_proposals p
    WHERE p.id=r.renewal_proposal_id AND p.accepted_at IS NOT NULL AND p.accepted_at<p.consent_deadline
      AND r.source_type='renewal' AND r.learner_id=p.learner_id AND r.tutor_id=p.tutor_id
      AND r.created_at=p.accepted_at AND r.currency='VND'
      AND r.fee_per_session_minor::text=p.proposed_terms->>'feePerSessionMinor'
      AND r.discipline_id=(p.original_terms->>'disciplineId')::uuid
      AND r.goal IS NOT DISTINCT FROM p.original_terms->>'goal'
      AND r.address_id IS NOT DISTINCT FROM (p.proposed_terms->>'addressId')::uuid
      AND (p.proposer_role<>'tutor' OR p.proposed_terms->>'format'<>'in_person' OR p.address_confirmed)
  );
$$;

CREATE FUNCTION tnm_private.renewal_request_slots_match(p_request uuid,p_proposal uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH proposed AS (
    SELECT (s->>'startsAt')::timestamptz AS starts_at,(s->>'endsAt')::timestamptz AS ends_at
    FROM tnm_private.class_renewal_proposals p
    CROSS JOIN LATERAL jsonb_array_elements(p.proposed_terms->'sessions') s
    WHERE p.id=p_proposal AND p.accepted_at IS NOT NULL
  ), actual AS (
    SELECT starts_at,ends_at FROM public.request_schedule_slots WHERE request_id=p_request
  )
  SELECT EXISTS(SELECT 1 FROM proposed) AND NOT EXISTS (
    (SELECT * FROM proposed EXCEPT ALL SELECT * FROM actual)
    UNION ALL (SELECT * FROM actual EXCEPT ALL SELECT * FROM proposed)
  );
$$;

CREATE FUNCTION tnm_private.renewal_request_match_deadline(p_request uuid)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT least(p.accepted_at+interval '24 hours',
    (SELECT min((s->>'startsAt')::timestamptz) FROM jsonb_array_elements(p.proposed_terms->'sessions') s))
  FROM public.tutoring_requests r JOIN tnm_private.class_renewal_proposals p ON p.id=r.renewal_proposal_id
  WHERE r.id=p_request AND tnm_private.renewal_request_terms_match(r);
$$;

CREATE FUNCTION tnm_private.renewal_request_snapshot_matches(r public.tutoring_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT tnm_private.renewal_request_terms_match(r)
    AND tnm_private.renewal_request_slots_match(r.id,r.renewal_proposal_id)
    AND EXISTS (
      SELECT 1 FROM tnm_private.class_renewal_proposals p
      JOIN tnm_private.class_fee_snapshots fee ON fee.request_id=r.id
        AND fee.source='renewal_consent' AND fee.source_id=p.id
      WHERE p.id=r.renewal_proposal_id
        AND (SELECT jsonb_agg(f.format ORDER BY f.format) FROM public.request_formats f WHERE f.request_id=r.id)
          =jsonb_build_array(p.proposed_terms->>'format')
        AND coalesce((SELECT jsonb_agg(l.education_level_id ORDER BY l.education_level_id)
          FROM public.request_levels l WHERE l.request_id=r.id),'[]'::jsonb)=p.original_terms->'educationLevelIds'
        AND coalesce((SELECT jsonb_agg(l.skill_level_id ORDER BY l.skill_level_id)
          FROM public.request_skill_levels l WHERE l.request_id=r.id),'[]'::jsonb)=p.original_terms->'skillLevelIds'
    );
$$;

CREATE FUNCTION tnm_private.materialize_accepted_renewal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE new_request uuid;
BEGIN
  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,renewal_proposal_id,
    discipline_id,goal,address_id,fee_per_session_minor,currency,status,created_at)
  VALUES(NEW.learner_id,NEW.tutor_id,'renewal',NEW.id,(NEW.original_terms->>'disciplineId')::uuid,
    NEW.original_terms->>'goal',(NEW.proposed_terms->>'addressId')::uuid,
    (NEW.proposed_terms->>'feePerSessionMinor')::bigint,'VND','pending',NEW.accepted_at)
  RETURNING id INTO new_request;
  INSERT INTO public.request_formats(request_id,format) VALUES(new_request,NEW.proposed_terms->>'format');
  INSERT INTO public.request_levels(request_id,education_level_id)
  SELECT new_request,level::uuid FROM jsonb_array_elements_text(NEW.original_terms->'educationLevelIds') level;
  INSERT INTO public.request_skill_levels(request_id,skill_level_id)
  SELECT new_request,level::uuid FROM jsonb_array_elements_text(NEW.original_terms->'skillLevelIds') level;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at)
  SELECT new_request,(s->>'startsAt')::timestamptz,(s->>'endsAt')::timestamptz
  FROM jsonb_array_elements(NEW.proposed_terms->'sessions') s;
  INSERT INTO tnm_private.class_fee_snapshots(request_id,platform_fee_bps,source,source_id)
  VALUES(new_request,tnm_private.current_platform_fee_bps_locked(),'renewal_consent',NEW.id);
  RETURN NEW;
END;
$$;

-- Extend the existing gates in place. Assert every anchor to prevent schema
-- drift from silently installing only some of the renewal path.
CREATE FUNCTION pg_temp.extend_renewal_gate(target regprocedure, old_sql text, new_sql text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(target),E'\r\n',E'\n');
BEGIN
  IF length(definition)-length(replace(definition,old_sql,''))<>length(old_sql) THEN
    RAISE EXCEPTION 'Unexpected renewal gate source for %',target;
  END IF;
  EXECUTE replace(definition,old_sql,new_sql);
END;
$$;

-- Source integrity is ultimately enforced by the security-definer fee trigger.
SELECT pg_temp.extend_renewal_gate('public.validate_tutoring_request_source()',
 $old$if new.source_type = 'direct' then$old$,
 $new$if new.source_type IN ('direct','renewal') then$new$);
SELECT pg_temp.extend_renewal_gate('public.enforce_fixed_request_fee()',
 $old$IF NEW.class_post_id IS NOT NULL THEN$old$,
 $new$IF NEW.source_type='renewal' THEN
    IF NOT tnm_private.renewal_request_terms_match(NEW) THEN
      RAISE EXCEPTION 'Renewal request does not match its accepted terms' USING ERRCODE='TF004';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.class_post_id IS NOT NULL THEN$new$);
SELECT pg_temp.extend_renewal_gate('public.guard_class_price_snapshots()',
 $old$IF ROW(NEW.fee_per_session_minor, NEW.currency, NEW.learner_id, NEW.tutor_id, NEW.source_type,$old$,
 $new$IF NEW.renewal_proposal_id IS DISTINCT FROM OLD.renewal_proposal_id
      OR (NEW.source_type='renewal' AND ROW(NEW.created_at,NEW.address_id,NEW.discipline_id,NEW.goal)
        IS DISTINCT FROM ROW(OLD.created_at,OLD.address_id,OLD.discipline_id,OLD.goal))
      OR ROW(NEW.fee_per_session_minor, NEW.currency, NEW.learner_id, NEW.tutor_id, NEW.source_type,$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.capture_selected_class_fee_snapshot()',
 $old$IF NEW.source_type='direct' THEN RETURN NEW; END IF;$old$,
 $new$IF NEW.source_type IN ('direct','renewal') THEN RETURN NEW; END IF;$new$);
SELECT pg_temp.extend_renewal_gate('public.validate_request_schedule_source_v3()',
 $old$IF r.source_type='direct' THEN$old$,
 $new$IF r.source_type='renewal' THEN
  IF NEW.source_class_post_schedule_slot_id IS NOT NULL OR NEW.source_offer_session_slot_id IS NOT NULL
    OR NOT EXISTS (SELECT 1 FROM tnm_private.class_renewal_proposals p
      CROSS JOIN LATERAL jsonb_array_elements(p.proposed_terms->'sessions') s
      WHERE p.id=r.renewal_proposal_id AND p.accepted_at IS NOT NULL
        AND (s->>'startsAt')::timestamptz=NEW.starts_at AND (s->>'endsAt')::timestamptz=NEW.ends_at)
  THEN RAISE EXCEPTION 'Renewal slot is outside the accepted snapshot' USING ERRCODE='23514'; END IF;
 ELSIF r.source_type='direct' THEN$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.validate_request_four_week_set()',
 $old$IF r.source_type='chat_offer' THEN$old$,
 $new$IF r.source_type='renewal' THEN
  IF NOT tnm_private.renewal_request_slots_match(r.id,r.renewal_proposal_id) THEN
    RAISE EXCEPTION 'Renewal must preserve every accepted session' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
 END IF;
 IF r.source_type='chat_offer' THEN$new$);

SELECT pg_temp.extend_renewal_gate('tnm_private.request_tuition_valid(uuid)',
 $old$JOIN public.class_listing_prices p ON CASE WHEN r.class_post_id IS NOT NULL THEN p.class_post_id=r.class_post_id
   ELSE p.tutor_offering_id=r.offering_id END$old$,
 $new$JOIN LATERAL (
   SELECT p.fee_per_session_minor,p.currency FROM public.class_listing_prices p
   WHERE CASE WHEN r.class_post_id IS NOT NULL THEN p.class_post_id=r.class_post_id
   ELSE p.tutor_offering_id=r.offering_id END
   UNION ALL
   SELECT r.fee_per_session_minor,r.currency WHERE r.source_type='renewal'
     AND tnm_private.renewal_request_snapshot_matches(r)
 ) p ON true$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.request_tuition_valid(uuid)',
 $old$OR (f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)$old$,
 $new$OR (r.source_type='renewal' AND f.expires_at=tnm_private.renewal_request_match_deadline(r.id))
   OR (r.source_type<>'renewal' AND f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.reserve_request_tuition(uuid)',
 $old$SELECT * INTO v_price FROM public.class_listing_prices p WHERE CASE WHEN r.class_post_id IS NOT NULL
  THEN p.class_post_id=r.class_post_id ELSE p.tutor_offering_id=r.offering_id END;$old$,
 $new$IF r.source_type='renewal' THEN
  SELECT r.currency AS currency,r.fee_per_session_minor AS fee_per_session_minor INTO v_price
  WHERE tnm_private.renewal_request_snapshot_matches(r);
 ELSE
  SELECT * INTO v_price FROM public.class_listing_prices p WHERE CASE WHEN r.class_post_id IS NOT NULL
  THEN p.class_post_id=r.class_post_id ELSE p.tutor_offering_id=r.offering_id END;
 END IF;$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.reserve_request_tuition(uuid)',
 $old$v_expires:=least(v_expires,consent.funding_deadline);$old$,
 $new$v_expires:=least(v_expires,consent.funding_deadline);
 IF r.source_type='renewal' THEN v_expires:=tnm_private.renewal_request_match_deadline(r.id); END IF;$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.request_tuition_summary(uuid)',
 $old$RETURN jsonb_build_object('requestId',p_request,'fundingStatus',COALESCE(f.status,'unfunded'),$old$,
 $new$IF r.source_type='renewal' THEN
  v_expires:=tnm_private.renewal_request_match_deadline(p_request);
  RETURN jsonb_build_object('requestId',p_request,
    'fundingStatus',CASE WHEN r.status IN ('cancelled','rejected','expired','schedule_conflict') THEN r.status
      WHEN f.status IS NOT NULL THEN f.status WHEN v_expires<=clock_timestamp() THEN 'expired' ELSE 'unfunded' END,
    'consentStatus','approved','fundingRequestedAt',r.created_at,'fundingDeadline',v_expires,
    'amountMinor',COALESCE(f.amount_minor::text,(r.fee_per_session_minor::numeric*v_count)::text),
    'currency',r.currency,'sessionCount',COALESCE(f.session_count,v_count),'expiresAt',v_expires);
 END IF;
 RETURN jsonb_build_object('requestId',p_request,'fundingStatus',COALESCE(f.status,'unfunded'),$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.enqueue_scheduling_candidate(uuid,uuid,uuid)',
 $old$OR (r.source_type IN ('class_application','chat_offer') AND p_actor IS DISTINCT FROM r.learner_id)
  OR r.source_type NOT IN ('direct','class_application','chat_offer')$old$,
 $new$OR (r.source_type IN ('class_application','chat_offer','renewal') AND p_actor IS DISTINCT FROM r.learner_id)
  OR r.source_type NOT IN ('direct','class_application','chat_offer','renewal')$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.pending_request_match_deadline(uuid)',
 $old$SELECT CASE
   WHEN r.source_type='direct'$old$,
 $new$SELECT CASE
   WHEN r.source_type='renewal' THEN least(f.expires_at,tnm_private.renewal_request_match_deadline(r.id))
   WHEN r.source_type='direct'$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.scheduling_batch_snapshot_v2(uuid,uuid)',
 $old$'contractValid', EXISTS (SELECT 1 FROM public.class_listing_prices p
          WHERE (p.class_post_id = r.class_post_id OR (r.class_post_id IS NULL AND p.tutor_offering_id = r.offering_id))
          AND p.fee_per_session_minor = r.fee_per_session_minor AND p.currency = r.currency)$old$,
 $new$'contractValid', (EXISTS (SELECT 1 FROM public.class_listing_prices p
          WHERE (p.class_post_id = r.class_post_id OR (r.class_post_id IS NULL AND p.tutor_offering_id = r.offering_id))
          AND p.fee_per_session_minor = r.fee_per_session_minor AND p.currency = r.currency)
          OR (r.source_type='renewal' AND tnm_private.renewal_request_snapshot_matches(r)))$new$);
SELECT pg_temp.extend_renewal_gate('tnm_private.canonical_bound_funding_valid(uuid)',
 $old$OR (r.source_type='chat_offer' AND f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)))$old$,
 $new$OR (r.source_type='chat_offer' AND f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id))
      OR (r.source_type='renewal' AND f.expires_at=tnm_private.renewal_request_match_deadline(r.id)
        AND tnm_private.renewal_request_snapshot_matches(r)))$new$);

CREATE OR REPLACE FUNCTION tnm_private.renewal_proposal_present(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('proposalId',p.id,'originalRequestId',p.original_request_id,
    'terms',p.proposed_terms,'originalTerms',p.original_terms,'notifiedAt',p.notified_at,
    'consentDeadline',p.consent_deadline,'acceptedAt',p.accepted_at,'addressConfirmed',p.address_confirmed,
    'proposerRole',p.proposer_role,'responderRole',p.responder_role,
    'status',CASE WHEN p.accepted_at IS NOT NULL THEN 'counterparty_consented'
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

CREATE TRIGGER materialize_accepted_renewal
AFTER UPDATE OF accepted_at ON tnm_private.class_renewal_proposals FOR EACH ROW
WHEN (OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL)
EXECUTE FUNCTION tnm_private.materialize_accepted_renewal();

REVOKE ALL ON FUNCTION tnm_private.renewal_request_terms_match(public.tutoring_requests),
  tnm_private.renewal_request_slots_match(uuid,uuid),tnm_private.renewal_request_match_deadline(uuid),
  tnm_private.renewal_request_snapshot_matches(public.tutoring_requests),
  tnm_private.materialize_accepted_renewal()
FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

DROP FUNCTION pg_temp.extend_renewal_gate(regprocedure,text,text);
COMMIT;
