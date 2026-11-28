BEGIN;
SET LOCAL lock_timeout='5s';

-- A proposal is not a new accepted Request, reservation, or class. It retains
-- its own terms and ancestry until an independently guarded funding/BIND path
-- exists for a renewal source without an Offering.
CREATE TABLE tnm_private.class_renewal_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 original_request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
 learner_id uuid NOT NULL REFERENCES public.users(id), tutor_user_id uuid NOT NULL REFERENCES public.users(id),
 tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id), proposer_id uuid NOT NULL REFERENCES public.users(id),
 responder_id uuid NOT NULL REFERENCES public.users(id), proposer_role text NOT NULL CHECK(proposer_role IN ('learner','tutor')),
 responder_role text NOT NULL CHECK(responder_role IN ('learner','tutor')), operation_id uuid NOT NULL,
 proposed_terms jsonb NOT NULL, original_terms jsonb NOT NULL,
 notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE RESTRICT,
 notified_at timestamptz NOT NULL, consent_deadline timestamptz NOT NULL,
 accepted_at timestamptz, accept_operation_id uuid, address_confirmed boolean,
 CHECK(consent_deadline=notified_at+interval '24 hours'),
 CHECK((accepted_at IS NULL)=(accept_operation_id IS NULL)), CHECK((accepted_at IS NULL)=(address_confirmed IS NULL)),
 CHECK((proposer_role='learner' AND proposer_id=learner_id AND responder_role='tutor' AND responder_id=tutor_user_id)
    OR (proposer_role='tutor' AND proposer_id=tutor_user_id AND responder_role='learner' AND responder_id=learner_id)),
 UNIQUE(proposer_id,operation_id), UNIQUE(responder_id,accept_operation_id)
);
ALTER TABLE tnm_private.class_renewal_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_renewal_proposals FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE FUNCTION tnm_private.guard_renewal_proposal_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Renewal proposals retain their history' USING ERRCODE='23514'; END IF;
 IF ROW(NEW.id,NEW.original_request_id,NEW.learner_id,NEW.tutor_user_id,NEW.tutor_id,NEW.proposer_id,NEW.responder_id,NEW.proposer_role,NEW.responder_role,NEW.operation_id,NEW.proposed_terms,NEW.original_terms,NEW.notification_id,NEW.notified_at,NEW.consent_deadline)
   IS DISTINCT FROM ROW(OLD.id,OLD.original_request_id,OLD.learner_id,OLD.tutor_user_id,OLD.tutor_id,OLD.proposer_id,OLD.responder_id,OLD.proposer_role,OLD.responder_role,OLD.operation_id,OLD.proposed_terms,OLD.original_terms,OLD.notification_id,OLD.notified_at,OLD.consent_deadline)
   OR OLD.accepted_at IS NOT NULL OR NEW.accepted_at IS NULL OR NEW.accept_operation_id IS NULL OR NEW.address_confirmed IS NULL
   OR NEW.accepted_at>=OLD.consent_deadline THEN
  RAISE EXCEPTION 'Renewal proposal terms and decisions are immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER renewal_proposal_immutable BEFORE UPDATE OR DELETE ON tnm_private.class_renewal_proposals
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_renewal_proposal_immutable();

CREATE FUNCTION tnm_private.renewal_proposal_present(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('proposalId',p.id,'originalRequestId',p.original_request_id,
  'terms',p.proposed_terms,'originalTerms',p.original_terms,'notifiedAt',p.notified_at,
  'consentDeadline',p.consent_deadline,'acceptedAt',p.accepted_at,'addressConfirmed',p.address_confirmed,'proposerRole',p.proposer_role,'responderRole',p.responder_role,
  'status',CASE WHEN p.accepted_at IS NOT NULL THEN 'counterparty_consented' WHEN clock_timestamp()>=p.consent_deadline THEN 'expired' ELSE 'pending' END,
  'fundingStatus','unavailable','classCreated',false)
 FROM tnm_private.class_renewal_proposals p WHERE p.id=p_id
$$;

CREATE FUNCTION tnm_private.renewal_proposal_session(p_actor uuid,p_session uuid,p_role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_actor IS NULL OR p_session IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
   OR NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) s JOIN public.users u ON u.id=s.account_id
     WHERE s.account_id=p_actor AND s.role=p_role AND s.expires_at>clock_timestamp() AND u.role=p_role AND u.status='active') THEN
  RAISE EXCEPTION 'Renewal participant session required' USING ERRCODE='RN002';
 END IF;
END $$;

CREATE FUNCTION tnm_private.create_renewal_proposal(p_actor uuid,p_session uuid,p_original uuid,p_operation uuid,p_terms jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests; tutor_user uuid; proposer_role text; responder_role text; responder uuid; prior tnm_private.class_renewal_proposals; cycle_end timestamptz;
 n integer; valid boolean; first_start timestamptz; stamp timestamptz; notice uuid; proposal uuid; original jsonb;
BEGIN
 IF p_original IS NULL OR p_operation IS NULL OR jsonb_typeof(p_terms) IS DISTINCT FROM 'object'
   OR p_terms-ARRAY['format','addressId','sessions','feePerSessionMinor']<>'{}'::jsonb OR coalesce(p_terms->>'format','') NOT IN ('online','in_person')
   OR jsonb_typeof(p_terms->'feePerSessionMinor') IS DISTINCT FROM 'string'
   OR coalesce(p_terms->>'feePerSessionMinor','') !~ '^[1-9][0-9]{0,7}$'
   OR jsonb_typeof(p_terms->'sessions') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'Invalid renewal proposal' USING ERRCODE='RN001'; END IF;
 IF (p_terms->>'feePerSessionMinor')::numeric>50000000 THEN
  RAISE EXCEPTION 'Invalid renewal proposal tuition' USING ERRCODE='RN001'; END IF;
 SELECT * INTO r FROM public.tutoring_requests WHERE id=p_original;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original class not found' USING ERRCODE='RN003'; END IF;
 SELECT user_id INTO tutor_user FROM public.tutor_profiles WHERE id=r.tutor_id;
 IF p_actor IS DISTINCT FROM r.learner_id AND p_actor IS DISTINCT FROM tutor_user THEN
  RAISE EXCEPTION 'Original class not found' USING ERRCODE='RN003'; END IF;
 proposer_role:=CASE WHEN p_actor=r.learner_id THEN 'learner' ELSE 'tutor' END;
 responder_role:=CASE WHEN proposer_role='learner' THEN 'tutor' ELSE 'learner' END;
 responder:=CASE WHEN proposer_role='learner' THEN tutor_user ELSE r.learner_id END;
 PERFORM tnm_private.renewal_proposal_session(p_actor,p_session,proposer_role);
 PERFORM 1 FROM public.users WHERE id IN(r.learner_id,tutor_user) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE;
 SELECT * INTO r FROM public.tutoring_requests WHERE id=p_original FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tutor_profiles WHERE id=r.tutor_id AND user_id=tutor_user)
  OR (proposer_role='learner' AND r.learner_id IS DISTINCT FROM p_actor)
  OR (proposer_role='tutor' AND r.learner_id IS DISTINCT FROM responder) THEN
  RAISE EXCEPTION 'Original class not found' USING ERRCODE='RN003'; END IF;
 PERFORM tnm_private.renewal_proposal_session(p_actor,p_session,proposer_role);
 SELECT * INTO prior FROM tnm_private.class_renewal_proposals WHERE proposer_id=p_actor AND operation_id=p_operation;
 IF FOUND THEN
  IF prior.original_request_id<>p_original OR prior.proposed_terms IS DISTINCT FROM p_terms THEN
   RAISE EXCEPTION 'Renewal operation reused' USING ERRCODE='RN010'; END IF;
  RETURN tnm_private.renewal_proposal_present(prior.id);
 END IF;
 cycle_end:=tnm_private.class_renewal_cycle_end(p_original);
 IF cycle_end IS NULL OR r.currency<>'VND' OR r.fee_per_session_minor NOT BETWEEN 1 AND 50000000 THEN
  RAISE EXCEPTION 'Original class is unavailable for renewal' USING ERRCODE='RN004'; END IF;
 PERFORM tnm_private.assert_new_class_identity(r.learner_id,tutor_user);
 IF NOT tnm_private.tutor_new_class_allowed(tutor_user) OR tnm_private.class_restriction_active(r.learner_id,false) THEN
  RAISE EXCEPTION 'Participants cannot create new obligations' USING ERRCODE='RN002'; END IF;
 IF p_terms->>'format'='online' THEN
  IF p_terms ? 'addressId' THEN RAISE EXCEPTION 'Online proposals have no address' USING ERRCODE='RN001'; END IF;
 ELSE
  IF coalesce(p_terms->>'addressId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN
   RAISE EXCEPTION 'An owned in-person address is required' USING ERRCODE='RN001'; END IF;
  PERFORM 1 FROM public.user_addresses a WHERE a.id=(p_terms->>'addressId')::uuid AND a.user_id=r.learner_id FOR SHARE;
  IF NOT FOUND OR (proposer_role='tutor' AND (p_terms->>'addressId')::uuid IS DISTINCT FROM r.address_id) THEN
   RAISE EXCEPTION 'An owned in-person address is required' USING ERRCODE='RN001'; END IF;
 END IF;
 n:=jsonb_array_length(p_terms->'sessions');
 IF n NOT BETWEEN 4 AND 84 OR n%4<>0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_terms->'sessions') s
   WHERE jsonb_typeof(s)<>'object' OR s-ARRAY['startsAt','endsAt']<>'{}'::jsonb
    OR coalesce(s->>'startsAt','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$'
    OR coalesce(s->>'endsAt','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$') THEN
  RAISE EXCEPTION 'Invalid renewal sessions' USING ERRCODE='RN001'; END IF;
 WITH sessions AS (SELECT (s->>'startsAt')::timestamptz AS starts_at,(s->>'endsAt')::timestamptz AS ends_at,
   (s->>'startsAt')::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh' AS local_start FROM jsonb_array_elements(p_terms->'sessions') s),
 weeks AS (SELECT extract(isodow FROM local_start),local_start::time,count(*)=4 AND count(DISTINCT local_start)=4
   AND max(local_start)-min(local_start)=interval '21 days' AS good FROM sessions GROUP BY 1,2)
 SELECT min(starts_at),count(DISTINCT starts_at)=n AND bool_and(ends_at>starts_at)
   AND bool_and(ends_at-starts_at BETWEEN interval '15 minutes' AND interval '8 hours')
   AND bool_and(extract(second FROM local_start)=0)
   AND bool_and(mod(extract(epoch FROM (ends_at-starts_at))::numeric,60)=0)
   AND NOT EXISTS(SELECT 1 FROM sessions a JOIN sessions b ON a.starts_at<b.starts_at AND a.ends_at>b.starts_at)
   AND count(DISTINCT (ends_at-starts_at))=1 AND coalesce((SELECT bool_and(good) FROM weeks),false)
   AND max(local_start)<min(local_start)+interval '28 days' INTO first_start,valid FROM sessions;
 stamp:=clock_timestamp();
 IF NOT coalesce(valid,false) OR first_start<cycle_end OR first_start<stamp+interval '24 hours' THEN
  RAISE EXCEPTION 'A future four-week renewal schedule is required' USING ERRCODE='RN001'; END IF;
 original:=jsonb_build_object('sourceType',r.source_type,'classPostId',r.class_post_id,'classApplicationId',r.class_application_id,
   'commercialOfferId',r.commercial_offer_id,'offeringId',r.offering_id,
   'disciplineId',r.discipline_id,'goal',r.goal,'feePerSessionMinor',r.fee_per_session_minor::text,
   'currency',r.currency,'originalCycleEnd',cycle_end,
   'educationLevelIds',coalesce((SELECT jsonb_agg(x.education_level_id ORDER BY x.education_level_id)
     FROM public.request_levels x WHERE x.request_id=r.id),'[]'::jsonb),
   'skillLevelIds',coalesce((SELECT jsonb_agg(x.skill_level_id ORDER BY x.skill_level_id)
     FROM public.request_skill_levels x WHERE x.request_id=r.id),'[]'::jsonb));
 INSERT INTO public.notifications(recipient_id,type,title,body,created_at)
 VALUES(responder,'class_renewal_proposal','Đề xuất gia hạn lớp học','Bạn có một đề xuất chu kỳ học mới để xem xét.',stamp) RETURNING id INTO notice;
 INSERT INTO tnm_private.class_renewal_proposals(original_request_id,learner_id,tutor_user_id,tutor_id,proposer_id,responder_id,proposer_role,responder_role,operation_id,
   proposed_terms,original_terms,notification_id,notified_at,consent_deadline)
 VALUES(p_original,r.learner_id,tutor_user,r.tutor_id,p_actor,responder,proposer_role,responder_role,p_operation,p_terms,original,notice,stamp,stamp+interval '24 hours') RETURNING id INTO proposal;
 RETURN tnm_private.renewal_proposal_present(proposal);
END $$;

CREATE FUNCTION tnm_private.list_renewal_proposals(p_actor uuid,p_session uuid,p_role text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 IF p_role NOT IN ('learner','tutor') THEN RAISE EXCEPTION 'Renewal participant required' USING ERRCODE='RN002'; END IF;
 PERFORM tnm_private.renewal_proposal_session(p_actor,p_session,p_role);
 SELECT coalesce(jsonb_agg(tnm_private.renewal_proposal_present(q.id) ORDER BY q.notified_at DESC,q.id),'[]'::jsonb) INTO result
 FROM (SELECT * FROM tnm_private.class_renewal_proposals p WHERE
   (p_role='learner' AND p.learner_id=p_actor) OR (p_role='tutor' AND p.tutor_user_id=p_actor)
   ORDER BY p.notified_at DESC,p.id LIMIT 50) q;
 RETURN result;
END $$;

CREATE FUNCTION tnm_private.read_renewal_proposal(p_actor uuid,p_session uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p tnm_private.class_renewal_proposals; role_name text;
BEGIN
 SELECT * INTO p FROM tnm_private.class_renewal_proposals WHERE id=p_id AND p_actor IN(learner_id,tutor_user_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'Renewal proposal not found' USING ERRCODE='RN003'; END IF;
 role_name:=CASE WHEN p_actor=p.learner_id THEN 'learner' ELSE 'tutor' END;
 PERFORM tnm_private.renewal_proposal_session(p_actor,p_session,role_name);
 RETURN tnm_private.renewal_proposal_present(p.id);
END $$;

CREATE FUNCTION tnm_private.accept_renewal_proposal(p_actor uuid,p_session uuid,p_id uuid,p_operation uuid,p_address_confirmed boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p tnm_private.class_renewal_proposals; stamp timestamptz;
BEGIN
 IF p_operation IS NULL THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='RN001'; END IF;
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
 IF p.accepted_at IS NOT NULL THEN
  IF p.accept_operation_id IS DISTINCT FROM p_operation OR p.address_confirmed IS DISTINCT FROM coalesce(p_address_confirmed,false) THEN
   RAISE EXCEPTION 'Renewal already decided' USING ERRCODE='RN010'; END IF;
  RETURN tnm_private.renewal_proposal_present(p.id);
 END IF;
 stamp:=clock_timestamp();
 IF stamp>=p.consent_deadline THEN RAISE EXCEPTION 'Renewal proposal expired' USING ERRCODE='RN009'; END IF;
 PERFORM tnm_private.assert_new_class_identity(p.learner_id,p.tutor_user_id);
 IF NOT tnm_private.tutor_new_class_allowed(p.tutor_user_id) OR tnm_private.class_restriction_active(p.learner_id,false)
  OR tnm_private.class_renewal_cycle_end(p.original_request_id) IS NULL THEN
  RAISE EXCEPTION 'Renewal eligibility changed' USING ERRCODE='RN004'; END IF;
 IF p.proposed_terms->>'format'='in_person' THEN
  PERFORM 1 FROM public.user_addresses a WHERE a.id=(p.proposed_terms->>'addressId')::uuid AND a.user_id=p.learner_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Renewal address is unavailable' USING ERRCODE='RN004'; END IF;
 END IF;
 IF p.proposer_role='tutor' AND p.proposed_terms->>'format'='in_person' AND (
   p_address_confirmed IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.tutoring_requests r
     WHERE r.id=p.original_request_id AND r.address_id=(p.proposed_terms->>'addressId')::uuid)) THEN
  RAISE EXCEPTION 'Learner address confirmation required' USING ERRCODE='RN001'; END IF;
 UPDATE tnm_private.class_renewal_proposals SET accepted_at=stamp,accept_operation_id=p_operation,address_confirmed=coalesce(p_address_confirmed,false) WHERE id=p.id;
 INSERT INTO public.notifications(recipient_id,type,title,body,created_at)
 VALUES(p.proposer_id,'class_renewal_consent','Đề xuất gia hạn đã được phản hồi','Đối phương đã đồng ý đề xuất. Việc thanh toán và chốt lớp cần bước xử lý tiếp theo.',stamp);
 RETURN tnm_private.renewal_proposal_present(p.id);
END $$;
REVOKE ALL ON FUNCTION tnm_private.guard_renewal_proposal_immutable(),tnm_private.renewal_proposal_present(uuid),tnm_private.renewal_proposal_session(uuid,uuid,text),
 tnm_private.create_renewal_proposal(uuid,uuid,uuid,uuid,jsonb),tnm_private.read_renewal_proposal(uuid,uuid,uuid),
 tnm_private.list_renewal_proposals(uuid,uuid,text),tnm_private.accept_renewal_proposal(uuid,uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.create_renewal_proposal(uuid,uuid,uuid,uuid,jsonb),
 tnm_private.read_renewal_proposal(uuid,uuid,uuid),tnm_private.list_renewal_proposals(uuid,uuid,text),
 tnm_private.accept_renewal_proposal(uuid,uuid,uuid,uuid,boolean) TO tnm_backend;
COMMIT;
