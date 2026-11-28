ALTER TABLE public.tutoring_requests DROP CONSTRAINT tutoring_requests_status_v3_ck;
ALTER TABLE public.tutoring_requests ADD CONSTRAINT tutoring_requests_status_v3_ck
 CHECK (status IN ('pending','accepted','rejected','cancelled','schedule_conflict','expired'));

CREATE FUNCTION tnm_private.assert_class_application_consent_open(p_class uuid,p_application uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cutoff timestamptz;
BEGIN
 SELECT least(a.created_at+interval '24 hours',c.expires_at) INTO cutoff
 FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
 WHERE a.id=p_application AND c.id=p_class AND c.learner_id::text=current_setting('tnm.actor_user_id',true)
   AND a.status='submitted' AND c.status='open' AND c.selected_application_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Application not selectable' USING ERRCODE='TF003'; END IF;
 IF cutoff<=clock_timestamp() THEN RAISE EXCEPTION 'Application consent window closed' USING ERRCODE='TS006'; END IF;
END $$;
REVOKE ALL ON FUNCTION tnm_private.assert_class_application_consent_open(uuid,uuid)
 FROM PUBLIC, anon, authenticated, service_role, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.assert_class_application_consent_open(uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.pending_request_match_deadline(p_request uuid) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE
   WHEN r.source_type='direct' AND c.request_id IS NULL AND q.request_id IS NULL
     THEN least(f.expires_at,r.created_at+interval '24 hours',
       (SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id))
   ELSE least(f.expires_at,c.funding_deadline)
 END
 FROM public.tutoring_requests r
 LEFT JOIN tnm_private.direct_request_consents c ON c.request_id=r.id
 LEFT JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id
 LEFT JOIN tnm_private.scheduling_candidates q ON q.request_id=r.id
 WHERE r.id=p_request
$$;
REVOKE ALL ON FUNCTION tnm_private.pending_request_match_deadline(uuid)
 FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v3(p_batch uuid,p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE snapshot jsonb;
BEGIN
 snapshot:=tnm_private.scheduling_batch_snapshot_v2(p_batch,p_lease);
 RETURN jsonb_set(snapshot,'{requests}',(
  SELECT coalesce(jsonb_agg(x.request || jsonb_build_object(
    'contractValid', COALESCE((x.request->>'contractValid')::boolean,false)
      AND tnm_private.new_class_identity_failure((x.request->>'learner_id')::uuid,
        (x.request->'tutor_profiles'->>'user_id')::uuid) IS NULL
      AND (consent.request_id IS NULL OR consent.contract_snapshot=tnm_private.direct_request_consent_snapshot(consent.request_id)),
    'fundingValid', COALESCE((x.request->>'fundingValid')::boolean,false)
      AND (consent.request_id IS NULL OR consent.funding_deadline>clock_timestamp())
  ) ORDER BY x.position),'[]'::jsonb)
  FROM jsonb_array_elements(snapshot->'requests') WITH ORDINALITY AS x(request,position)
  LEFT JOIN tnm_private.direct_request_consents consent ON consent.request_id=(x.request->>'id')::uuid
 ));
END $$;
REVOKE ALL ON FUNCTION tnm_private.scheduling_batch_snapshot_v3(uuid,uuid)
 FROM PUBLIC, anon, authenticated, service_role, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.scheduling_batch_snapshot_v3(uuid,uuid) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.release_request_tuition(p_request uuid,p_expired boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.request_tuition_reservations%ROWTYPE;v_status text;v_from uuid;v_to uuid;v_tx uuid;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 SELECT status INTO v_status FROM public.tutoring_requests WHERE id=p_request;
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF NOT FOUND OR f.status<>'reserved' THEN RETURN false; END IF;
 IF p_expired THEN
  IF v_status NOT IN ('pending','expired')
     OR tnm_private.pending_request_match_deadline(p_request) IS NULL
     OR tnm_private.pending_request_match_deadline(p_request)>clock_timestamp() THEN RETURN false; END IF;
 ELSE
  IF v_status NOT IN ('cancelled','rejected','schedule_conflict') THEN RAISE EXCEPTION 'Pending terminal request required' USING ERRCODE='TF010'; END IF;
 END IF;
 IF NOT tnm_private.request_tuition_valid(p_request) OR EXISTS(SELECT 1 FROM public.lessons WHERE request_id=p_request)
  OR EXISTS(SELECT 1 FROM public.confirmed_schedule_slots WHERE request_id=p_request)
  OR EXISTS(SELECT 1 FROM tnm_private.request_tuition_allocations WHERE request_id=p_request)
  THEN RAISE EXCEPTION 'Bound or mismatched tuition cannot be released' USING ERRCODE='TF004'; END IF;
 SELECT id INTO v_from FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='escrow_liability' AND currency=f.currency;
 SELECT id INTO v_to FROM public.financial_accounts WHERE owner_user_id=f.learner_id AND account_type='user_available' AND currency=f.currency;
 v_tx:=tnm_private.wallet_sandbox_post('refund',p_request,v_from,v_to,f.amount_minor,'request-tuition-v1:release:'||p_request);
 UPDATE tnm_private.request_tuition_reservations SET status=CASE WHEN p_expired THEN 'expired' ELSE 'refunded' END,
  final_transaction_id=v_tx,released_at=clock_timestamp() WHERE request_id=p_request;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,CASE WHEN p_expired THEN 'request.tuition.expired' ELSE 'request.tuition.refunded' END,
  'tutoring_requests',p_request,jsonb_build_object('amountMinor',f.amount_minor::text,'ledgerTransactionId',v_tx,'reason',v_status,'sandbox',true));
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.release_terminal_request_tuition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.status='pending' AND NEW.status IN ('cancelled','rejected','schedule_conflict','expired') THEN
  PERFORM tnm_private.release_request_tuition(NEW.id,NEW.status='expired');
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_selected_application_source()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 referenced boolean;
 consistent_terminal boolean;
BEGIN
 IF TG_OP='DELETE' THEN
  IF EXISTS(SELECT 1 FROM public.tutoring_requests WHERE class_application_id=OLD.id) THEN
   RAISE EXCEPTION 'Referenced class application cannot be deleted' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
 END IF;
 SELECT count(*)>0,bool_and(r.status=NEW.status) INTO referenced,consistent_terminal
 FROM public.tutoring_requests r WHERE r.class_application_id=OLD.id;
 IF NOT referenced THEN RETURN NEW; END IF;
 IF (NEW.class_post_id,NEW.tutor_id,NEW.proposed_fee_minor,NEW.currency)
   IS DISTINCT FROM (OLD.class_post_id,OLD.tutor_id,OLD.proposed_fee_minor,OLD.currency) THEN
  RAISE EXCEPTION 'Referenced application terms are immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  IF OLD.status='selected' AND NEW.status IN ('schedule_conflict','expired') AND consistent_terminal
    AND (to_jsonb(NEW)-'status'-'updated_at')=(to_jsonb(OLD)-'status'-'updated_at') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Application transition conflicts with the linked request' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.close_due_pending_request(p_request uuid,p_authorize boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 r public.tutoring_requests;
 terminal_status text;
 due_at timestamptz;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,p_authorize);
 IF r.status<>'pending' THEN RETURN false; END IF;
 due_at:=tnm_private.pending_request_match_deadline(p_request);
 IF due_at<=clock_timestamp() THEN
  terminal_status:='expired';
 ELSIF NOT p_authorize AND EXISTS(
    SELECT 1 FROM tnm_private.scheduling_candidates q JOIN tnm_private.scheduling_batches b ON b.id=q.batch_id
    WHERE q.request_id=p_request AND b.status='failed') THEN
  terminal_status:='schedule_conflict';
 ELSE
  RETURN false;
 END IF;
 UPDATE public.tutoring_requests SET status=terminal_status WHERE id=p_request;
 IF EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations WHERE request_id=p_request AND status='reserved') THEN
  RAISE EXCEPTION 'Terminal request still has an unbound reservation' USING ERRCODE='TF004';
 END IF;
 IF r.class_application_id IS NOT NULL THEN
  UPDATE public.class_applications SET status=terminal_status WHERE id=r.class_application_id AND status='selected';
  UPDATE public.class_posts SET selected_application_id=NULL
  WHERE id=r.class_post_id AND selected_application_id=r.class_application_id AND status='open';
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION tnm_private.close_due_pending_request(uuid,boolean)
 FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.expire_request_tuition(p_request uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT tnm_private.close_due_pending_request(p_request,true)
$$;

CREATE OR REPLACE FUNCTION tnm_private.expire_request_tuitions(p_limit integer DEFAULT 100) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='50ms' AS $$
DECLARE
 work record;
 handled integer:=0;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid expiry batch limit' USING ERRCODE='TF001'; END IF;
 FOR work IN
   SELECT r.id
   FROM public.tutoring_requests r
   LEFT JOIN tnm_private.scheduling_candidates q ON q.request_id=r.id
   LEFT JOIN tnm_private.scheduling_batches b ON b.id=q.batch_id
   WHERE r.status='pending' AND (b.status='failed' OR tnm_private.pending_request_match_deadline(r.id)<=clock_timestamp())
   ORDER BY r.created_at,r.id LIMIT p_limit
 LOOP
  BEGIN
   IF tnm_private.close_due_pending_request(work.id,false) THEN handled:=handled+1; END IF;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
   CONTINUE;
  END;
 END LOOP;
 FOR work IN
   SELECT a.id,a.tutor_id,c.id AS class_id,c.learner_id,t.user_id AS tutor_user_id
   FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
   JOIN public.tutor_profiles t ON t.id=a.tutor_id
   WHERE a.status='submitted' AND least(a.created_at+interval '24 hours',c.expires_at)<=clock_timestamp()
   ORDER BY a.created_at,a.id LIMIT greatest(0,p_limit-handled)
 LOOP
  BEGIN
   PERFORM 1 FROM public.users WHERE id IN(work.learner_id,work.tutor_user_id) ORDER BY id FOR UPDATE;
   PERFORM 1 FROM public.tutor_profiles WHERE id=work.tutor_id FOR UPDATE;
   PERFORM 1 FROM public.class_posts WHERE id=work.class_id FOR UPDATE;
   UPDATE public.class_applications a SET status='expired'
   FROM public.class_posts c WHERE a.id=work.id AND c.id=a.class_post_id AND a.status='submitted'
     AND c.selected_application_id IS DISTINCT FROM a.id
     AND least(a.created_at+interval '24 hours',c.expires_at)<=clock_timestamp();
   IF FOUND THEN handled:=handled+1; END IF;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
   CONTINUE;
  END;
 END LOOP;
 RETURN handled;
END $$;
