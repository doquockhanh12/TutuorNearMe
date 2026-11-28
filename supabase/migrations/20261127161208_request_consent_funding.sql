-- Return a decision only. Identity and document fields stay inside the database.
CREATE FUNCTION tnm_private.new_class_identity_failure(p_learner uuid,p_tutor uuid) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE
   WHEN learner.auth_user_id=tutor.auth_user_id THEN 'TE002'
   WHEN learner.auth_user_id IS NULL OR tutor.auth_user_id IS NULL
     OR learner.role IS DISTINCT FROM 'learner' OR tutor.role IS DISTINCT FROM 'tutor'
     OR learner.status IS DISTINCT FROM 'active' OR tutor.status IS DISTINCT FROM 'active'
     OR learner.identity_verification_status IS DISTINCT FROM 'verified'
     OR tutor.identity_verification_status IS DISTINCT FROM 'verified'
     OR learner.date_of_birth IS NULL OR tutor.date_of_birth IS NULL
     OR extract(year FROM age((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,learner.date_of_birth))<18
     OR extract(year FROM age((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,tutor.date_of_birth))<18
     OR NOT (
       SELECT count(*)=2 AND count(DISTINCT d.user_id)=2 AND count(DISTINCT d.document_number_hash)=2
       FROM public.user_identity_documents d
       JOIN public.users u ON u.id=d.user_id AND u.date_of_birth=d.extracted_date_of_birth
       JOIN public.user_identity_fingerprints f ON f.document_number_hash=d.document_number_hash AND f.auth_user_id=u.auth_user_id
       WHERE d.user_id IN (p_learner,p_tutor) AND d.verification_status='verified'
     ) THEN 'TE003'
 END
 FROM (SELECT 1) anchor
 LEFT JOIN public.users learner ON learner.id=p_learner
 LEFT JOIN public.users tutor ON tutor.id=p_tutor
$$;
REVOKE ALL ON FUNCTION tnm_private.new_class_identity_failure(uuid,uuid)
 FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.assert_new_class_identity(p_learner uuid,p_tutor uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE failure text;
BEGIN
 failure:=tnm_private.new_class_identity_failure(p_learner,p_tutor);
 IF failure IS NOT NULL THEN
  RAISE EXCEPTION 'Class identity eligibility requirements were not met' USING ERRCODE=failure;
 END IF;
END $$;
REVOKE ALL ON FUNCTION tnm_private.assert_new_class_identity(uuid,uuid)
 FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.guard_tutor_new_obligation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE tutor_user uuid; learner_user uuid;
BEGIN
 IF TG_TABLE_NAME='commercial_offers' THEN
  tutor_user:=NEW.tutor_user_id; learner_user:=NEW.learner_user_id;
 ELSE
  SELECT user_id INTO STRICT tutor_user FROM public.tutor_profiles WHERE id=NEW.tutor_id;
  IF TG_TABLE_NAME='class_applications' THEN
   SELECT learner_id INTO STRICT learner_user FROM public.class_posts WHERE id=NEW.class_post_id;
  ELSE learner_user:=NEW.learner_id; END IF;
 END IF;
 -- Identity verification updates these same accounts. Keep the existing global lock order.
 PERFORM 1 FROM public.users WHERE id IN(tutor_user,learner_user) ORDER BY id FOR UPDATE;
 PERFORM tnm_private.assert_new_class_identity(learner_user,tutor_user);
 IF NOT tnm_private.tutor_new_class_allowed(tutor_user) THEN
  RAISE EXCEPTION 'Tutor cannot take new teaching obligations' USING ERRCODE='TE001';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.guard_tutor_new_obligation() FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

-- Preliminary consent is distinct from accepting the funded, bound class.
CREATE TABLE tnm_private.direct_request_consents (
  request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  tutor_user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  consent_deadline timestamptz NOT NULL,
  funding_requested_at timestamptz NOT NULL,
  funding_deadline timestamptz NOT NULL,
  contract_snapshot jsonb NOT NULL,
  UNIQUE (tutor_user_id, operation_id),
  CHECK (funding_requested_at < consent_deadline),
  CHECK (funding_deadline > funding_requested_at AND funding_deadline <= funding_requested_at + interval '24 hours')
);
ALTER TABLE tnm_private.direct_request_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.direct_request_consents FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.direct_request_consent_snapshot(p_request uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
   'learnerId', r.learner_id, 'tutorId', r.tutor_id, 'offeringId', r.offering_id, 'disciplineId', r.discipline_id,
   'goal', r.goal, 'addressId', r.address_id, 'feePerSessionMinor', r.fee_per_session_minor::text, 'currency', r.currency,
   'slots', tnm_private.request_tuition_slots(r.id),
   'formats', (SELECT jsonb_agg(f.format ORDER BY f.format) FROM public.request_formats f WHERE f.request_id=r.id),
   'levels', (SELECT jsonb_agg(l.education_level_id ORDER BY l.education_level_id) FROM public.request_levels l WHERE l.request_id=r.id),
   'skillLevels', (SELECT jsonb_agg(s.skill_level_id ORDER BY s.skill_level_id) FROM public.request_skill_levels s WHERE s.request_id=r.id))
 FROM public.tutoring_requests r WHERE r.id=p_request AND r.source_type='direct'
$$;
REVOKE ALL ON FUNCTION tnm_private.direct_request_consent_snapshot(uuid) FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.accept_direct_request_consent(p_request uuid, p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 r public.tutoring_requests;
 consent tnm_private.direct_request_consents;
 candidate tnm_private.scheduling_candidates;
 tutor_actor uuid;
 first_start timestamptz;
 consent_cutoff timestamptz;
 recorded_at timestamptz;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 SELECT user_id INTO tutor_actor FROM public.tutor_profiles WHERE id=r.tutor_id;
 IF r.source_type<>'direct' OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM tutor_actor::text THEN
  RAISE EXCEPTION 'Direct request not found' USING ERRCODE='TF003';
 END IF;
 IF p_operation IS NULL THEN RAISE EXCEPTION 'Consent operation is required' USING ERRCODE='TF001'; END IF;
 SELECT * INTO consent FROM tnm_private.direct_request_consents WHERE request_id=r.id;
 IF FOUND THEN
  IF consent.operation_id IS DISTINCT FROM p_operation THEN
   RAISE EXCEPTION 'Preliminary consent already recorded' USING ERRCODE='TS002';
  END IF;
 ELSE
  IF r.status='accepted' THEN
   PERFORM tnm_private.assert_request_tuition_reserved(r.id);
   RETURN jsonb_build_object('id',r.id,'status',r.status,'feePerSessionMinor',r.fee_per_session_minor::text,'currency',r.currency);
  END IF;
  -- Former deployments created a Tutor-owned admission as the consent receipt.
  SELECT * INTO candidate FROM tnm_private.scheduling_candidates WHERE request_id=r.id;
  IF FOUND AND candidate.actor_id=tutor_actor THEN
   IF candidate.operation_id IS DISTINCT FROM p_operation THEN
    RAISE EXCEPTION 'Scheduling operation reused' USING ERRCODE='TS002';
   END IF;
   RETURN tnm_private.scheduling_receipt(r.id);
  END IF;
  IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.direct_request_consents WHERE tutor_user_id=tutor_actor AND operation_id=p_operation)
     OR EXISTS(SELECT 1 FROM tnm_private.scheduling_candidates WHERE actor_id=tutor_actor AND operation_id=p_operation) THEN
   RAISE EXCEPTION 'Consent operation reused' USING ERRCODE='TS002';
  END IF;
  PERFORM tnm_private.assert_new_class_identity(r.learner_id,tutor_actor);
  IF NOT tnm_private.tutor_new_class_allowed(tutor_actor) THEN
   RAISE EXCEPTION 'Tutor cannot take on new obligations' USING ERRCODE='TE001';
  END IF;
  SELECT min(starts_at) INTO first_start FROM public.request_schedule_slots WHERE request_id=r.id;
  IF first_start IS NULL OR EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=r.id AND status<>'proposed') THEN
   RAISE EXCEPTION 'Future proposed schedule required' USING ERRCODE='TS003';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE o.id=r.offering_id AND o.tutor_id=r.tutor_id AND o.status='active'
      AND p.fee_per_session_minor=r.fee_per_session_minor AND p.currency=r.currency)
    OR (SELECT count(*) FROM public.request_formats WHERE request_id=r.id)<>1 THEN
   RAISE EXCEPTION 'Request terms no longer available' USING ERRCODE='TF010';
  END IF;
  consent_cutoff:=least(first_start,r.created_at+interval '24 hours');
  recorded_at:=clock_timestamp();
  IF recorded_at>=consent_cutoff THEN RAISE EXCEPTION 'Preliminary consent window closed' USING ERRCODE='TS006'; END IF;
  INSERT INTO tnm_private.direct_request_consents(request_id,tutor_user_id,operation_id,consent_deadline,
    funding_requested_at,funding_deadline,contract_snapshot)
  VALUES(r.id,tutor_actor,p_operation,consent_cutoff,recorded_at,
    least(first_start,recorded_at+interval '24 hours'),tnm_private.direct_request_consent_snapshot(r.id))
  RETURNING * INTO consent;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(tutor_actor,'request.preliminary_consent','tutoring_requests',r.id,
    jsonb_build_object('operationId',p_operation,'fundingRequestedAt',recorded_at,'fundingDeadline',consent.funding_deadline));
 END IF;
 RETURN jsonb_build_object('id',consent.request_id,'status','pending','consentStatus','approved',
   'consentDeadline',consent.consent_deadline,'fundingRequestedAt',consent.funding_requested_at,
   'fundingDeadline',consent.funding_deadline);
END $$;
REVOKE ALL ON FUNCTION tnm_private.accept_direct_request_consent(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.accept_direct_request_consent(uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.direct_request_funding_deadline(p_request uuid) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT funding_deadline FROM tnm_private.direct_request_consents WHERE request_id=p_request
$$;
REVOKE ALL ON FUNCTION tnm_private.direct_request_funding_deadline(uuid) FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.request_tuition_valid(p_request uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations f
 JOIN public.tutoring_requests r ON r.id=f.request_id
 JOIN public.tutor_profiles t ON t.id=r.tutor_id AND t.user_id=f.tutor_user_id
 JOIN public.class_listing_prices p ON CASE WHEN r.class_post_id IS NOT NULL THEN p.class_post_id=r.class_post_id
   ELSE p.tutor_offering_id=r.offering_id END
 JOIN public.ledger_transactions x ON x.id=f.initial_transaction_id AND x.status='posted' AND x.transaction_type='escrow_hold'
 WHERE f.request_id=p_request AND f.learner_id=r.learner_id AND f.fee_per_session_minor=r.fee_per_session_minor
 AND f.currency=r.currency AND p.fee_per_session_minor=f.fee_per_session_minor AND p.currency=f.currency
 AND f.session_count=(SELECT count(*) FROM public.request_schedule_slots WHERE request_id=r.id)
 AND f.slots_snapshot=tnm_private.request_tuition_slots(r.id)
 AND (f.expires_at=tnm_private.direct_request_funding_deadline(r.id)
   OR (r.source_type='class_application' AND f.expires_at=least(r.created_at+interval '24 hours',
       (SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)))
   OR (f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)
       AND NOT EXISTS(SELECT 1 FROM tnm_private.direct_request_consents c WHERE c.request_id=r.id AND f.created_at>=c.funding_requested_at)))
 AND NOT EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=r.id AND status NOT IN ('proposed','confirmed'))
 AND (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)=2
 AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
   WHERE e.transaction_id=x.id AND a.owner_user_id=f.learner_id AND a.account_type='user_available' AND a.currency=f.currency AND e.amount_minor=-f.amount_minor)
 AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
   WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=f.currency AND e.amount_minor=f.amount_minor))
$$;

CREATE OR REPLACE FUNCTION tnm_private.request_tuition_summary(p_request uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record;f tnm_private.request_tuition_reservations%ROWTYPE;v_actor uuid;v_count integer;v_expires timestamptz; consent tnm_private.direct_request_consents;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 v_actor:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid;
 SELECT x.*,t.user_id AS tutor_user INTO r FROM public.tutoring_requests x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_request;
 IF NOT FOUND OR v_actor IS NULL OR v_actor NOT IN(r.learner_id,r.tutor_user) OR NOT EXISTS(
   SELECT 1 FROM public.users WHERE id=v_actor AND role IN ('learner','tutor'))
  THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='TF003'; END IF;
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request;
 SELECT count(*)::integer,min(starts_at) INTO v_count,v_expires FROM public.request_schedule_slots WHERE request_id=p_request;
 SELECT * INTO consent FROM tnm_private.direct_request_consents WHERE request_id=p_request;
 RETURN jsonb_build_object('requestId',p_request,'fundingStatus',COALESCE(f.status,'unfunded'),
  'consentStatus',CASE WHEN consent.request_id IS NOT NULL THEN 'approved' WHEN r.source_type='direct' AND r.status='pending'
      AND NOT EXISTS(SELECT 1 FROM tnm_private.scheduling_candidates WHERE request_id=p_request) THEN 'awaiting_tutor' END,
  'consentDeadline',CASE WHEN r.source_type='direct' THEN COALESCE(consent.consent_deadline,least(v_expires,r.created_at+interval '24 hours')) END,
  'fundingRequestedAt',COALESCE(consent.funding_requested_at,CASE WHEN r.source_type='class_application' THEN r.created_at END),
  'fundingDeadline',COALESCE(consent.funding_deadline,CASE WHEN r.source_type='class_application' THEN f.expires_at END),
  'amountMinor',COALESCE(f.amount_minor::text,(r.fee_per_session_minor::numeric*v_count)::text),
  'currency',r.currency,'sessionCount',COALESCE(f.session_count,v_count),'expiresAt',COALESCE(least(f.expires_at,consent.funding_deadline),v_expires));
END $$;

CREATE OR REPLACE FUNCTION tnm_private.reserve_request_tuition(p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;f tnm_private.request_tuition_reservations%ROWTYPE;
 v_count integer;v_total numeric;v_expires timestamptz;v_from uuid;v_to uuid;v_tx uuid;v_price record;
 consent tnm_private.direct_request_consents;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM r.learner_id::text
  THEN RAISE EXCEPTION 'Only Learner can authorize tuition' USING ERRCODE='TF002'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
 PERFORM tnm_private.assert_new_class_identity(r.learner_id,(SELECT user_id FROM public.tutor_profiles WHERE id=r.tutor_id));
 IF r.source_type='direct' THEN
  SELECT * INTO consent FROM tnm_private.direct_request_consents WHERE request_id=p_request;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tutor consent required' USING ERRCODE='TS007'; END IF;
  IF consent.funding_deadline<=clock_timestamp() THEN RAISE EXCEPTION 'Request tuition expired' USING ERRCODE='TF009'; END IF;
  IF consent.contract_snapshot IS DISTINCT FROM tnm_private.direct_request_consent_snapshot(p_request) THEN
   RAISE EXCEPTION 'Consented request terms changed' USING ERRCODE='TF010';
  END IF;
 END IF;
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF FOUND THEN
  IF f.status='expired' THEN RAISE EXCEPTION 'Request tuition expired' USING ERRCODE='TF009'; END IF;
  IF f.status='refunded' THEN RAISE EXCEPTION 'Reservation is terminal' USING ERRCODE='TF010'; END IF;
  PERFORM tnm_private.assert_request_tuition_reserved(p_request);
  RETURN tnm_private.request_tuition_summary(p_request);
 END IF;
 SELECT * INTO v_price FROM public.class_listing_prices p WHERE CASE WHEN r.class_post_id IS NOT NULL
  THEN p.class_post_id=r.class_post_id ELSE p.tutor_offering_id=r.offering_id END;
 IF NOT FOUND OR r.currency<>'VND' OR v_price.currency IS DISTINCT FROM r.currency
  OR v_price.fee_per_session_minor IS DISTINCT FROM r.fee_per_session_minor OR r.fee_per_session_minor NOT BETWEEN 1 AND 50000000
  THEN RAISE EXCEPTION 'Authoritative tuition unavailable' USING ERRCODE='TF004'; END IF;
 SELECT count(*)::integer,min(starts_at) INTO v_count,v_expires FROM public.request_schedule_slots WHERE request_id=p_request;
 IF v_count=0 OR EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=p_request AND status<>'proposed')
  THEN RAISE EXCEPTION 'Every request session must be proposed' USING ERRCODE='TF004'; END IF;
 v_expires:=least(v_expires,consent.funding_deadline);
 IF r.source_type='class_application' THEN v_expires:=least(v_expires,r.created_at+interval '24 hours'); END IF;
 IF v_expires<=clock_timestamp() THEN RAISE EXCEPTION 'Request tuition expired' USING ERRCODE='TF009'; END IF;
 v_total:=r.fee_per_session_minor::numeric*v_count;
 IF v_total<=0 OR v_total>9223372036854775807 THEN RAISE EXCEPTION 'Tuition total outside ledger range' USING ERRCODE='TF001'; END IF;
 IF EXISTS(SELECT 1 FROM public.lessons WHERE request_id=p_request) OR EXISTS(SELECT 1 FROM public.confirmed_schedule_slots WHERE request_id=p_request)
  THEN RAISE EXCEPTION 'Cannot fund an already booked request' USING ERRCODE='TF008'; END IF;
 SELECT id INTO v_from FROM public.financial_accounts WHERE owner_user_id=r.learner_id AND account_type='user_available' AND currency='VND';
 SELECT id INTO v_to FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='escrow_liability' AND currency='VND';
 v_tx:=tnm_private.wallet_sandbox_post('escrow_hold',p_request,v_from,v_to,v_total::bigint,'request-tuition-v1:hold:'||p_request);
 INSERT INTO tnm_private.request_tuition_reservations(request_id,learner_id,tutor_user_id,fee_per_session_minor,amount_minor,currency,
   session_count,slots_snapshot,status,initial_transaction_id,expires_at)
 SELECT p_request,r.learner_id,t.user_id,r.fee_per_session_minor,v_total::bigint,r.currency,v_count,tnm_private.request_tuition_slots(p_request),'reserved',v_tx,v_expires
 FROM public.tutor_profiles t WHERE t.id=r.tutor_id;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(r.learner_id,'request.tuition.reserved','tutoring_requests',p_request,jsonb_build_object('amountMinor',v_total::text,'sessionCount',v_count,'ledgerTransactionId',v_tx,'sandbox',true));
 RETURN tnm_private.request_tuition_summary(p_request);
END $$;

CREATE OR REPLACE FUNCTION tnm_private.assert_request_tuition_reserved(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;f tnm_private.request_tuition_reservations%ROWTYPE; consent tnm_private.direct_request_consents;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF r.status NOT IN ('pending','accepted') THEN RAISE EXCEPTION 'Request cannot be matched' USING ERRCODE='TF010'; END IF;
 IF r.status='pending' THEN
  PERFORM tnm_private.assert_new_class_identity(r.learner_id,(SELECT user_id FROM public.tutor_profiles WHERE id=r.tutor_id));
 END IF;
 SELECT * INTO consent FROM tnm_private.direct_request_consents WHERE request_id=p_request;
 IF f.status='expired' OR (r.status='pending' AND least(f.expires_at,consent.funding_deadline)<=clock_timestamp())
  THEN RAISE EXCEPTION 'Request tuition expired' USING ERRCODE='TF009'; END IF;
 IF f.request_id IS NULL OR f.status NOT IN ('reserved','bound') OR (r.status='accepted' AND f.status<>'bound')
  OR NOT tnm_private.request_tuition_valid(p_request)
  OR (r.status='pending' AND consent.request_id IS NOT NULL AND
      consent.contract_snapshot IS DISTINCT FROM tnm_private.direct_request_consent_snapshot(p_request))
  THEN RAISE EXCEPTION 'Full request tuition reservation required' USING ERRCODE='TF004'; END IF;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.enqueue_scheduling_candidate(p_actor uuid,p_request uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;v_tutor_user uuid;v_now timestamptz;b tnm_private.scheduling_batches%ROWTYPE;c tnm_private.scheduling_candidates%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_operation IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
  THEN RAISE EXCEPTION 'Scheduling actor binding required' USING ERRCODE='TS001'; END IF;
 r:=tnm_private.request_tuition_lock(p_request,true);
 SELECT user_id INTO v_tutor_user FROM public.tutor_profiles WHERE id=r.tutor_id;
 IF (r.source_type='direct' AND p_actor NOT IN (v_tutor_user,r.learner_id))
  OR (r.source_type IN ('class_application','chat_offer') AND p_actor IS DISTINCT FROM r.learner_id)
  OR r.source_type NOT IN ('direct','class_application','chat_offer')
  THEN RAISE EXCEPTION 'Scheduling acceptance owner required' USING ERRCODE='TS001'; END IF;
 SELECT * INTO c FROM tnm_private.scheduling_candidates WHERE actor_id=p_actor AND operation_id=p_operation;
 IF FOUND AND c.request_id<>p_request THEN RAISE EXCEPTION 'Scheduling operation reused' USING ERRCODE='TS002'; END IF;
 SELECT * INTO c FROM tnm_private.scheduling_candidates WHERE request_id=p_request;
 IF FOUND THEN
  IF c.actor_id<>p_actor OR c.operation_id<>p_operation THEN RAISE EXCEPTION 'Scheduling request already enqueued with another operation' USING ERRCODE='TS002'; END IF;
  RETURN tnm_private.scheduling_receipt(p_request);
 END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Only pending requests enter scheduling' USING ERRCODE='TS003'; END IF;
 PERFORM tnm_private.assert_new_class_identity(r.learner_id,v_tutor_user);
 IF r.source_type='direct' AND (p_actor IS DISTINCT FROM r.learner_id
   OR NOT EXISTS(SELECT 1 FROM tnm_private.direct_request_consents WHERE request_id=p_request)) THEN
  RAISE EXCEPTION 'Tutor consent and Learner funding required' USING ERRCODE='TS007';
 END IF;
 PERFORM tnm_private.assert_request_tuition_reserved(p_request);
 IF NOT EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=p_request)
  OR EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=p_request AND (status<>'proposed' OR starts_at<=clock_timestamp()))
  THEN RAISE EXCEPTION 'Future proposed schedule required' USING ERRCODE='TS003'; END IF;
 -- The tuition lock above holds the tutor row, serializing admissions across processes.
 v_now:=clock_timestamp();
 SELECT * INTO b FROM tnm_private.scheduling_batches WHERE tutor_id=r.tutor_id AND status='queued'
  AND opened_at<=v_now AND v_now<closes_at ORDER BY opened_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO tnm_private.scheduling_batches(tutor_id,opened_at,closes_at)
   VALUES(r.tutor_id,v_now,v_now+interval '1 second') RETURNING * INTO b;
 END IF;
 INSERT INTO tnm_private.scheduling_candidates(request_id,batch_id,actor_id,operation_id,arrived_at)
  VALUES(p_request,b.id,p_actor,p_operation,v_now);
 RETURN tnm_private.scheduling_receipt(p_request);
END $$;
