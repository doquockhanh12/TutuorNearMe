BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Only a claimed worker lease may read cross-participant commitments.
CREATE FUNCTION tnm_private.scheduling_batch_snapshot(p_batch uuid,p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b tnm_private.scheduling_batches%ROWTYPE; result jsonb;
BEGIN
 PERFORM tnm_private.assert_scheduling_lease(p_batch,p_lease);
 SELECT * INTO STRICT b FROM tnm_private.scheduling_batches WHERE id=p_batch;
 WITH candidate_window AS (
  SELECT min(s.starts_at) AS starts_at,max(s.ends_at) AS ends_at
  FROM public.request_schedule_slots s JOIN public.tutoring_requests r ON r.id=s.request_id
   JOIN tnm_private.scheduling_candidates c ON c.request_id=r.id
  WHERE c.batch_id=p_batch AND r.tutor_id=b.tutor_id AND r.status='pending' AND s.status='proposed' AND s.starts_at>clock_timestamp()
 ), tutor_neighbors AS (
  (SELECT s.id FROM public.confirmed_schedule_slots s CROSS JOIN candidate_window w
   WHERE s.tutor_id=b.tutor_id AND s.status='confirmed' AND s.ends_at<=w.starts_at
   ORDER BY s.starts_at DESC,s.id DESC LIMIT 1)
  UNION ALL
  (SELECT s.id FROM public.confirmed_schedule_slots s CROSS JOIN candidate_window w
   WHERE s.tutor_id=b.tutor_id AND s.status='confirmed' AND s.starts_at>=w.ends_at
   ORDER BY s.starts_at,s.id LIMIT 1)
 ), relevant_commitments AS (
  SELECT s.* FROM public.confirmed_schedule_slots s CROSS JOIN candidate_window w
  WHERE s.status='confirmed' AND (
   (s.tutor_id=b.tutor_id AND s.starts_at<w.ends_at AND s.ends_at>w.starts_at)
   OR s.id IN(SELECT id FROM tutor_neighbors)
   OR (s.starts_at<w.ends_at AND s.ends_at>w.starts_at AND s.learner_id IN(
    SELECT r.learner_id FROM public.tutoring_requests r JOIN tnm_private.scheduling_candidates c ON c.request_id=r.id WHERE c.batch_id=p_batch)))
 )
 SELECT jsonb_build_object(
  'requests',COALESCE((SELECT jsonb_agg(jsonb_build_object(
   'id',r.id,'learner_id',r.learner_id,'tutor_id',r.tutor_id,'source_type',r.source_type,'status',r.status,
   'class_post_id',r.class_post_id,'class_application_id',r.class_application_id,'commercial_offer_id',r.commercial_offer_id,
   'fee_per_session_minor',r.fee_per_session_minor::text,'currency',r.currency,'address_id',r.address_id,
   'contractValid',EXISTS(SELECT 1 FROM public.class_listing_prices p WHERE (p.class_post_id=r.class_post_id OR (r.class_post_id IS NULL AND p.tutor_offering_id=r.offering_id)) AND p.fee_per_session_minor=r.fee_per_session_minor AND p.currency=r.currency)
    AND (r.offering_id IS NULL OR EXISTS(SELECT 1 FROM public.tutor_offerings o WHERE o.id=r.offering_id AND o.tutor_id=r.tutor_id AND o.status='active'))
    AND EXISTS(SELECT 1 FROM public.users l JOIN public.users u ON u.id=t.user_id WHERE l.id=r.learner_id AND l.role='learner' AND u.role='tutor' AND l.status='active' AND u.status='active' AND l.identity_verification_status='verified' AND u.identity_verification_status='verified' AND t.moderation_status='approved'),
   'fundingValid',EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations f WHERE f.request_id=r.id AND f.status='reserved' AND f.expires_at>clock_timestamp()) AND tnm_private.request_tuition_valid(r.id),
   'request_formats',(SELECT COALESCE(jsonb_agg(jsonb_build_object('format',f.format) ORDER BY f.format),'[]') FROM public.request_formats f WHERE f.request_id=r.id),
   'request_schedule_slots',(SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.starts_at,s.id),'[]') FROM public.request_schedule_slots s WHERE s.request_id=r.id),
   'class_applications',(SELECT jsonb_build_object('platform_fee_bps_snapshot',a.platform_fee_bps_snapshot) FROM public.class_applications a WHERE a.id=r.class_application_id),
   'tutor_profiles',jsonb_build_object('user_id',t.user_id,'base_address_id',t.base_address_id)
  ) ORDER BY r.id) FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
   JOIN tnm_private.scheduling_candidates c ON c.request_id=r.id WHERE c.batch_id=p_batch AND r.tutor_id=b.tutor_id),'[]'),
  'commitments',COALESCE((SELECT jsonb_agg(jsonb_build_object(
   'id',s.id,'tutor_id',s.tutor_id,'learner_id',s.learner_id,'starts_at',s.starts_at,'ends_at',s.ends_at,
   'tutoring_requests',jsonb_build_object('address_id',r.address_id,
    'request_formats',(SELECT COALESCE(jsonb_agg(jsonb_build_object('format',f.format) ORDER BY f.format),'[]') FROM public.request_formats f WHERE f.request_id=r.id),
    'tutor_profiles',jsonb_build_object('base_address_id',t.base_address_id))
  ) ORDER BY s.starts_at,s.id) FROM relevant_commitments s JOIN public.tutoring_requests r ON r.id=s.request_id JOIN public.tutor_profiles t ON t.id=s.tutor_id),'[]'),
  'feeBps',(SELECT value FROM public.platform_settings WHERE key='platform_fee_bps')
 ) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION tnm_private.scheduling_batch_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.scheduling_batch_snapshot(uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.lock_scheduling_participants(p_batch uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE tutor uuid;
BEGIN
 PERFORM tnm_private.assert_scheduling_lease(p_batch,p_lease);
 SELECT tutor_id INTO STRICT tutor FROM tnm_private.scheduling_batches WHERE id=p_batch;
 PERFORM 1 FROM public.users u WHERE u.id IN(
  SELECT t.user_id FROM public.tutor_profiles t WHERE t.id=tutor UNION
  SELECT r.learner_id FROM public.tutoring_requests r JOIN tnm_private.scheduling_candidates c ON c.request_id=r.id WHERE c.batch_id=p_batch)
 ORDER BY u.id FOR UPDATE;
 -- Eligibility is recomputed per candidate in the snapshot and checked again by the official-slot guard.
 -- A canceled or ineligible sibling must not prevent valid funded candidates from finalizing.
 PERFORM 1 FROM public.tutor_profiles WHERE id=tutor FOR UPDATE;
 PERFORM 1 FROM public.tutoring_requests r JOIN tnm_private.scheduling_candidates c ON c.request_id=r.id WHERE c.batch_id=p_batch ORDER BY r.id FOR UPDATE OF r;
END $$;
REVOKE ALL ON FUNCTION tnm_private.lock_scheduling_participants(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lock_scheduling_participants(uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.weekly_proposal_matches(p_offering uuid,p_class uuid,p_start timestamptz,p_end timestamptz) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_class IS NOT NULL THEN EXISTS(
  SELECT 1 FROM tnm_private.class_post_schedule_proposals s JOIN public.class_posts c ON c.id=s.class_post_id
  WHERE c.id=p_class AND s.retired_at IS NULL AND extract(isodow FROM p_start AT TIME ZONE s.timezone)=s.weekday
   AND (p_start AT TIME ZONE s.timezone)::time=s.starts_local AND p_end=p_start+make_interval(mins=>c.session_minutes))
 ELSE EXISTS(SELECT 1 FROM tnm_private.offering_schedule_proposals s JOIN public.tutor_offerings o ON o.id=s.offering_id
  WHERE o.id=p_offering AND o.status='active' AND s.retired_at IS NULL AND extract(isodow FROM p_start AT TIME ZONE s.timezone)=s.weekday
   AND (p_start AT TIME ZONE s.timezone)::time=s.starts_local AND p_end=p_start+make_interval(mins=>o.session_minutes)) END
$$;
REVOKE ALL ON FUNCTION tnm_private.weekly_proposal_matches(uuid,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.weekly_proposal_matches(uuid,uuid,timestamptz,timestamptz) TO tnm_backend;

CREATE OR REPLACE FUNCTION public.validate_request_schedule_source_v3() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.request_id,NEW.starts_at,NEW.ends_at,NEW.source_tutor_availability_slot_id,NEW.source_class_post_schedule_slot_id,NEW.source_offer_session_slot_id)
  IS NOT DISTINCT FROM (OLD.request_id,OLD.starts_at,OLD.ends_at,OLD.source_tutor_availability_slot_id,OLD.source_class_post_schedule_slot_id,OLD.source_offer_session_slot_id) THEN RETURN NEW; END IF;
 SELECT * INTO STRICT r FROM public.tutoring_requests WHERE id=NEW.request_id;
 IF r.status<>'pending' OR NEW.starts_at<=clock_timestamp() OR NEW.source_tutor_availability_slot_id IS NOT NULL
 THEN RAISE EXCEPTION 'Future independent proposal required' USING ERRCODE='23514'; END IF;
 IF r.source_type='direct' THEN
  IF NEW.source_class_post_schedule_slot_id IS NOT NULL OR NEW.source_offer_session_slot_id IS NOT NULL
   OR NOT EXISTS(SELECT 1 FROM public.tutor_offerings o WHERE o.id=r.offering_id AND o.tutor_id=r.tutor_id)
   OR NOT tnm_private.weekly_proposal_matches(r.offering_id,NULL,NEW.starts_at,NEW.ends_at)
  THEN RAISE EXCEPTION 'Direct request must match its offering weekly proposal' USING ERRCODE='23514'; END IF;
 ELSIF r.source_type='class_application' THEN
  IF NEW.source_offer_session_slot_id IS NOT NULL OR NOT tnm_private.weekly_proposal_matches(NULL,r.class_post_id,NEW.starts_at,NEW.ends_at)
   OR (NEW.source_class_post_schedule_slot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.class_post_schedule_slots s WHERE s.id=NEW.source_class_post_schedule_slot_id AND s.class_post_id=r.class_post_id))
  THEN RAISE EXCEPTION 'Application must match its Learner weekly proposal' USING ERRCODE='23514'; END IF;
 ELSIF r.source_type='chat_offer' THEN
  IF NEW.source_class_post_schedule_slot_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.offer_session_slots s WHERE s.id=NEW.source_offer_session_slot_id AND s.offer_id=r.commercial_offer_id AND s.starts_at=NEW.starts_at AND s.ends_at=NEW.ends_at)
  THEN RAISE EXCEPTION 'Request must preserve its accepted invitation snapshot' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'Unknown request source' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.d07_offer_slot_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE o public.commercial_offers%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.offer_id,NEW.starts_at,NEW.ends_at,NEW.source_tutor_availability_slot_id) IS NOT DISTINCT FROM (OLD.offer_id,OLD.starts_at,OLD.ends_at,OLD.source_tutor_availability_slot_id) THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Invitation schedule snapshot is immutable' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM public.commercial_offers WHERE id=NEW.offer_id;
 IF o.status<>'pending' OR NEW.starts_at<=clock_timestamp() OR NEW.source_tutor_availability_slot_id IS NOT NULL
  OR NOT tnm_private.weekly_proposal_matches(o.offering_id,o.class_post_id,NEW.starts_at,NEW.ends_at)
  OR (o.class_post_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.tutor_offerings f JOIN public.tutor_profiles t ON t.id=f.tutor_id WHERE f.id=o.offering_id AND t.user_id=o.tutor_user_id))
 THEN RAISE EXCEPTION 'Invitation must match its independent weekly proposal' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.validate_confirmed_schedule_slot_v3() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE; s public.request_schedule_slots%ROWTYPE; v_batch_id uuid; v_lease_id uuid;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (NEW.request_id,NEW.learner_id,NEW.tutor_id,NEW.source_type,NEW.starts_at,NEW.ends_at,NEW.session_minutes_snapshot,NEW.source_request_schedule_slot_id,NEW.source_tutor_availability_slot_id,NEW.source_class_post_schedule_slot_id)
   IS DISTINCT FROM (OLD.request_id,OLD.learner_id,OLD.tutor_id,OLD.source_type,OLD.starts_at,OLD.ends_at,OLD.session_minutes_snapshot,OLD.source_request_schedule_slot_id,OLD.source_tutor_availability_slot_id,OLD.source_class_post_schedule_slot_id)
  THEN RAISE EXCEPTION 'Confirmed schedule snapshot is immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 v_batch_id:=nullif(current_setting('tnm.scheduling_batch_id',true),'')::uuid;
 v_lease_id:=nullif(current_setting('tnm.scheduling_lease_token',true),'')::uuid;
 PERFORM tnm_private.assert_scheduling_lease(v_batch_id,v_lease_id);
 SELECT * INTO STRICT r FROM public.tutoring_requests WHERE id=NEW.request_id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM tnm_private.scheduling_candidates c WHERE c.batch_id=v_batch_id AND c.request_id=r.id AND c.actor_id::text=current_setting('tnm.actor_user_id',true))
 THEN RAISE EXCEPTION 'Claimed candidate actor required' USING ERRCODE='23514'; END IF;
 IF r.status<>'pending' OR NEW.status<>'confirmed' OR NEW.starts_at<=clock_timestamp()
  OR (NEW.learner_id,NEW.tutor_id,NEW.source_type) IS DISTINCT FROM (r.learner_id,r.tutor_id,r.source_type)
 THEN RAISE EXCEPTION 'Pending candidate participant contract required' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id JOIN public.users l ON l.id=r.learner_id
  WHERE t.id=r.tutor_id AND t.moderation_status='approved' AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
  AND l.role='learner' AND l.status='active' AND l.identity_verification_status='verified')
 THEN RAISE EXCEPTION 'Booking participants are not commercially eligible' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT s FROM public.request_schedule_slots WHERE id=NEW.source_request_schedule_slot_id;
 IF s.request_id<>r.id OR s.status NOT IN ('proposed','confirmed') OR (NEW.starts_at,NEW.ends_at,NEW.source_tutor_availability_slot_id,NEW.source_class_post_schedule_slot_id)
  IS DISTINCT FROM (s.starts_at,s.ends_at,s.source_tutor_availability_slot_id,s.source_class_post_schedule_slot_id)
  OR NEW.ends_at<>NEW.starts_at+make_interval(mins=>NEW.session_minutes_snapshot)
 THEN RAISE EXCEPTION 'Confirmed interval must preserve its authoritative request snapshot' USING ERRCODE='23514'; END IF;
 -- The existing funding and full-set deferred triggers plus Tutor/Learner EXCLUDE constraints stay active.
 PERFORM tnm_private.assert_request_tuition_reserved(r.id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_request_schedule_source_v3(),public.validate_confirmed_schedule_slot_v3(),tnm_private.d07_offer_slot_source() FROM PUBLIC,anon,authenticated,tnm_backend;
-- Validate the complete set after all nested inserts, before any reservation/booking can commit.
CREATE FUNCTION tnm_private.validate_request_four_week_set() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE; proposal record; first_local date; first_at timestamptz; count_used integer; expected_count integer:=0; actual_count integer;
BEGIN
 SELECT * INTO r FROM public.tutoring_requests WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.request_id ELSE NEW.request_id END;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF r.source_type='chat_offer' THEN
  IF (SELECT count(*) FROM public.request_schedule_slots WHERE request_id=r.id)<>(SELECT count(*) FROM public.offer_session_slots WHERE offer_id=r.commercial_offer_id)
  THEN RAISE EXCEPTION 'Invitation request must preserve every offered session' USING ERRCODE='23514'; END IF;
 END IF;
 FOR proposal IN
  SELECT s.weekday,s.starts_local,s.timezone,c.session_minutes FROM tnm_private.class_post_schedule_proposals s JOIN public.class_posts c ON c.id=s.class_post_id
   WHERE s.class_post_id=r.class_post_id AND s.retired_at IS NULL
  UNION ALL
  SELECT s.weekday,s.starts_local,s.timezone,o.session_minutes FROM tnm_private.offering_schedule_proposals s JOIN public.tutor_offerings o ON o.id=s.offering_id
   WHERE r.class_post_id IS NULL AND s.offering_id=r.offering_id AND s.retired_at IS NULL
 LOOP
  SELECT count(*) INTO count_used FROM public.request_schedule_slots x WHERE x.request_id=r.id
   AND extract(isodow FROM x.starts_at AT TIME ZONE proposal.timezone)=proposal.weekday
   AND (x.starts_at AT TIME ZONE proposal.timezone)::time=proposal.starts_local;
  IF count_used=0 AND r.class_post_id IS NULL THEN CONTINUE; END IF;
  IF count_used<>4 THEN RAISE EXCEPTION 'Every selected weekly proposal requires four sessions' USING ERRCODE='23514'; END IF;
  first_local:=(r.created_at AT TIME ZONE proposal.timezone)::date+((proposal.weekday-extract(isodow FROM r.created_at AT TIME ZONE proposal.timezone)::integer+7)%7);
  first_at:=(first_local+proposal.starts_local) AT TIME ZONE proposal.timezone;
  IF first_at<=r.created_at THEN first_local:=first_local+7; END IF;
  IF EXISTS(SELECT 1 FROM generate_series(0,3) week WHERE NOT EXISTS(
   SELECT 1 FROM public.request_schedule_slots x WHERE x.request_id=r.id
   AND x.starts_at=(((first_local+week*7)+proposal.starts_local) AT TIME ZONE proposal.timezone)
   AND x.ends_at=x.starts_at+make_interval(mins=>proposal.session_minutes)))
  THEN RAISE EXCEPTION 'Request requires the nearest future four-week recurrence' USING ERRCODE='23514'; END IF;
  expected_count:=expected_count+4;
 END LOOP;
 SELECT count(*) INTO actual_count FROM public.request_schedule_slots WHERE request_id=r.id;
 IF expected_count=0 OR actual_count<>expected_count THEN RAISE EXCEPTION 'Request weekly set is incomplete or contains extra sessions' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER request_four_week_set AFTER INSERT OR UPDATE OR DELETE ON public.request_schedule_slots DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION tnm_private.validate_request_four_week_set();
REVOKE ALL ON FUNCTION tnm_private.validate_request_four_week_set() FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE OR REPLACE FUNCTION public.validate_class_application_schedule_v3() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.status IN ('submitted','selected') AND (
  NOT EXISTS(SELECT 1 FROM tnm_private.class_post_schedule_proposals s WHERE s.class_post_id=NEW.class_post_id AND s.retired_at IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
   WHERE t.id=NEW.tutor_id AND t.moderation_status='approved' AND u.status='active' AND u.role='tutor' AND u.identity_verification_status='verified'))
 THEN RAISE EXCEPTION 'Current Learner proposal and eligible Tutor required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- These historical shared-pool side effects no longer participate in booking authority.
CREATE OR REPLACE FUNCTION public.invalidate_overlapping_tutor_availability_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.reconcile_pending_schedule_after_availability_change_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.reconcile_class_applications_after_class_schedule_change_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.validate_class_application_schedule_v3(),public.invalidate_overlapping_tutor_availability_v3(),
 public.reconcile_pending_schedule_after_availability_change_v3(),public.reconcile_class_applications_after_class_schedule_change_v3() FROM PUBLIC,anon,authenticated,tnm_backend;
-- Pending candidates are judged only in their own FCFS batch, never by insert side effects from another one.
CREATE OR REPLACE FUNCTION public.mark_overlapping_pending_schedule_conflicts_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.mark_overlapping_pending_schedule_conflicts_v3() FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.scheduling_candidate_status(p_actor uuid,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR NOT EXISTS(
  SELECT 1 FROM tnm_private.scheduling_candidates c JOIN public.tutoring_requests r ON r.id=c.request_id
   JOIN public.tutor_profiles t ON t.id=r.tutor_id JOIN public.users u ON u.id=p_actor
  WHERE c.request_id=p_request AND p_actor IN (r.learner_id,t.user_id) AND u.status='active' AND u.identity_verification_status='verified')
 THEN RAISE EXCEPTION 'Scheduling candidate not found' USING ERRCODE='TS001'; END IF;
 RETURN tnm_private.scheduling_receipt(p_request);
END $$;
REVOKE ALL ON FUNCTION tnm_private.scheduling_candidate_status(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.scheduling_candidate_status(uuid,uuid) TO tnm_backend;
COMMIT;



