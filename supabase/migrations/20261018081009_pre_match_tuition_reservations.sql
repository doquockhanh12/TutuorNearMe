-- STAGING SANDBOX ONLY. No legacy lesson funding is inferred or backfilled.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN PERFORM tnm_private.wallet_sandbox_ready(); END $$;

CREATE TABLE tnm_private.request_tuition_reservations (
 request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
 learner_id uuid NOT NULL REFERENCES public.users(id),tutor_user_id uuid NOT NULL REFERENCES public.users(id),
 fee_per_session_minor bigint NOT NULL CHECK(fee_per_session_minor BETWEEN 1 AND 50000000),
 amount_minor bigint NOT NULL CHECK(amount_minor>0),currency text NOT NULL CHECK(currency='VND'),
 session_count integer NOT NULL CHECK(session_count>0),slots_snapshot jsonb NOT NULL CHECK(jsonb_typeof(slots_snapshot)='array' AND jsonb_array_length(slots_snapshot)=session_count),
 status text NOT NULL CHECK(status IN ('reserved','bound','refunded','expired')),
 initial_transaction_id uuid NOT NULL UNIQUE REFERENCES public.ledger_transactions(id),
 final_transaction_id uuid UNIQUE REFERENCES public.ledger_transactions(id),
 expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 bound_at timestamptz,released_at timestamptz,
 CHECK(amount_minor::numeric=fee_per_session_minor::numeric*session_count),
 CHECK((status='bound')=(bound_at IS NOT NULL)),
 CHECK((status IN ('refunded','expired'))=(released_at IS NOT NULL)),
 CHECK((status IN ('refunded','expired'))=(final_transaction_id IS NOT NULL))
);
CREATE INDEX request_tuition_expiry_queue ON tnm_private.request_tuition_reservations(expires_at,request_id) WHERE status='reserved';
CREATE INDEX request_tuition_owner_held ON tnm_private.request_tuition_reservations(learner_id) WHERE status='reserved';
CREATE TABLE tnm_private.request_tuition_allocations (
 request_id uuid NOT NULL REFERENCES tnm_private.request_tuition_reservations(request_id),
 lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id),
 escrow_id uuid NOT NULL UNIQUE REFERENCES tnm_private.wallet_sandbox_operations(id),
 amount_minor bigint NOT NULL CHECK(amount_minor>0)
);
ALTER TABLE tnm_private.request_tuition_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.request_tuition_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.request_tuition_reservations,tnm_private.request_tuition_allocations FROM PUBLIC,anon,authenticated,tnm_backend;
-- Only the narrow functions below expose these records; runtime has no table privileges.

-- Preserve even unknown existing receipt kinds, adding only the new commands.
DO $migration$
DECLARE previous_check text;
BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO STRICT previous_check FROM pg_constraint
 WHERE conrelid='public.core_api_mutation_receipts'::regclass AND conname='core_api_mutation_receipts_operation_kind_check';
 ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
 EXECUTE format('ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind IN (''request_tuition_funding'',''class_application_acceptance'',''class_offer_acceptance''))',previous_check);
END $migration$;

CREATE FUNCTION tnm_private.request_tuition_slots(p_request uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_array(s.id,extract(epoch FROM s.starts_at),extract(epoch FROM s.ends_at),
  s.source_tutor_availability_slot_id,s.source_class_post_schedule_slot_id,s.source_offer_session_slot_id) ORDER BY s.id),'[]'::jsonb)
 FROM public.request_schedule_slots s WHERE s.request_id=p_request
$$;

-- Shared mutation order: participant users, tutor, request, reservation, lessons, escrow, accounts.
CREATE FUNCTION tnm_private.request_tuition_lock(p_request uuid,p_authorize boolean) RETURNS public.tutoring_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;v_tutor uuid;v_actor uuid;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 SELECT * INTO r FROM public.tutoring_requests WHERE id=p_request;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='TF003'; END IF;
 SELECT user_id INTO v_tutor FROM public.tutor_profiles WHERE id=r.tutor_id;
 v_actor:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid;
 IF p_authorize AND (v_actor IS NULL OR v_actor NOT IN(r.learner_id,v_tutor))
  THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='TF003'; END IF;
 PERFORM 1 FROM public.users WHERE id IN(r.learner_id,v_tutor) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE;
 SELECT * INTO r FROM public.tutoring_requests WHERE id=p_request FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='TF003'; END IF;
 IF p_authorize THEN
  PERFORM tnm_private.wallet_sandbox_authorize(v_actor);
  IF (SELECT count(*) FROM public.users u JOIN tnm_private.wallet_sandbox_users a ON a.user_id=u.id
    WHERE u.id IN(r.learner_id,v_tutor) AND u.status='active' AND u.identity_verification_status='verified'
    AND ((u.id=r.learner_id AND u.role='learner') OR (u.id=v_tutor AND u.role='tutor'
      AND EXISTS(SELECT 1 FROM public.tutor_profiles t WHERE t.id=r.tutor_id AND t.user_id=u.id AND t.moderation_status='approved')))
    AND NOT EXISTS(SELECT 1 FROM public.account_restrictions x WHERE x.user_id=u.id AND x.lifted_at IS NULL
      AND x.starts_at<=now() AND (x.ends_at IS NULL OR x.ends_at>now()) AND x.restriction_type IN ('full_suspension','cannot_withdraw')))<>2
   THEN RAISE EXCEPTION 'Request participants not eligible' USING ERRCODE='TF002'; END IF;
 END IF;
 RETURN r;
END $$;

-- A posted full hold and immutable authoritative snapshots are required, not a status flag alone.
CREATE FUNCTION tnm_private.request_tuition_valid(p_request uuid) RETURNS boolean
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
 AND f.expires_at=(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id)
 AND NOT EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=r.id AND status NOT IN ('proposed','confirmed'))
 AND (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)=2
 AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
   WHERE e.transaction_id=x.id AND a.owner_user_id=f.learner_id AND a.account_type='user_available' AND a.currency=f.currency AND e.amount_minor=-f.amount_minor)
 AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
   WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=f.currency AND e.amount_minor=f.amount_minor))
$$;

CREATE FUNCTION tnm_private.request_tuition_summary(p_request uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record;f tnm_private.request_tuition_reservations%ROWTYPE;v_actor uuid;v_count integer;v_expires timestamptz;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 v_actor:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid;
 SELECT x.*,t.user_id AS tutor_user INTO r FROM public.tutoring_requests x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_request;
 IF NOT FOUND OR v_actor IS NULL OR v_actor NOT IN(r.learner_id,r.tutor_user) OR NOT EXISTS(
   SELECT 1 FROM public.users WHERE id=v_actor AND role IN ('learner','tutor'))
  THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='TF003'; END IF;
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request;
 SELECT count(*)::integer,min(starts_at) INTO v_count,v_expires FROM public.request_schedule_slots WHERE request_id=p_request;
 RETURN jsonb_build_object('requestId',p_request,'fundingStatus',COALESCE(f.status,'unfunded'),
  'amountMinor',COALESCE(f.amount_minor::text,(r.fee_per_session_minor::numeric*v_count)::text),
  'currency',r.currency,'sessionCount',COALESCE(f.session_count,v_count),'expiresAt',COALESCE(f.expires_at,v_expires));
END $$;

CREATE FUNCTION tnm_private.request_tuition_balance(p_actor uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR p_actor IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.users WHERE id=p_actor AND role IN ('learner','tutor'))
  THEN RAISE EXCEPTION 'Wallet owner required' USING ERRCODE='TF002'; END IF;
 RETURN (SELECT COALESCE(sum(amount_minor),0)::text FROM tnm_private.request_tuition_reservations WHERE learner_id=p_actor AND status='reserved');
END $$;

CREATE FUNCTION tnm_private.reserve_request_tuition(p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;f tnm_private.request_tuition_reservations%ROWTYPE;
 v_count integer;v_total numeric;v_expires timestamptz;v_from uuid;v_to uuid;v_tx uuid;v_price record;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM r.learner_id::text
  THEN RAISE EXCEPTION 'Only Learner can authorize tuition' USING ERRCODE='TF002'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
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

CREATE FUNCTION tnm_private.assert_request_tuition_reserved(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;f tnm_private.request_tuition_reservations%ROWTYPE;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF r.status NOT IN ('pending','accepted') THEN RAISE EXCEPTION 'Request cannot be matched' USING ERRCODE='TF010'; END IF;
 IF f.status='expired' OR (r.status='pending' AND f.expires_at<=clock_timestamp())
  THEN RAISE EXCEPTION 'Request tuition expired' USING ERRCODE='TF009'; END IF;
 IF f.request_id IS NULL OR f.status NOT IN ('reserved','bound') OR (r.status='accepted' AND f.status<>'bound')
  OR NOT tnm_private.request_tuition_valid(p_request)
  THEN RAISE EXCEPTION 'Full request tuition reservation required' USING ERRCODE='TF004'; END IF;
END $$;

CREATE FUNCTION tnm_private.request_tuition_held(p_request uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.request_tuition_summary(p_request);
 RETURN EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations f WHERE f.request_id=p_request
   AND f.status IN ('reserved','bound') AND (f.status='bound' OR f.expires_at>clock_timestamp()))
  AND tnm_private.request_tuition_valid(p_request);
END $$;

CREATE FUNCTION tnm_private.bind_request_tuition(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;f tnm_private.request_tuition_reservations%ROWTYPE;l record;v_escrow uuid;v_allocated numeric:=0;
BEGIN
 r:=tnm_private.request_tuition_lock(p_request,true);
 PERFORM tnm_private.assert_request_tuition_reserved(p_request);
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF f.status='bound' THEN RETURN; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
 PERFORM 1 FROM public.lessons WHERE request_id=p_request ORDER BY id FOR UPDATE;
 IF (SELECT count(*) FROM public.lessons WHERE request_id=p_request)<>f.session_count
  OR (SELECT count(DISTINCT request_schedule_slot_id) FROM public.lessons WHERE request_id=p_request)<>f.session_count
  OR EXISTS(SELECT 1 FROM public.lessons l LEFT JOIN public.request_schedule_slots s ON s.id=l.request_schedule_slot_id
    LEFT JOIN public.confirmed_schedule_slots c ON c.id=l.confirmed_schedule_slot_id
    WHERE l.request_id=p_request AND (s.request_id IS DISTINCT FROM p_request OR c.request_id IS DISTINCT FROM p_request
    OR c.source_request_schedule_slot_id IS DISTINCT FROM s.id OR c.status IS DISTINCT FROM 'confirmed'
    OR l.starts_at IS DISTINCT FROM s.starts_at OR l.ends_at IS DISTINCT FROM s.ends_at OR l.status<>'scheduled'
    OR l.learner_id<>r.learner_id OR l.tutor_id<>r.tutor_id OR l.fee_per_session_minor<>f.fee_per_session_minor OR l.currency<>f.currency))
  OR EXISTS(SELECT 1 FROM public.lessons l JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id WHERE l.request_id=p_request)
  OR EXISTS(SELECT 1 FROM public.lessons l JOIN public.escrow_allocations a ON a.lesson_id=l.id WHERE l.request_id=p_request)
  THEN RAISE EXCEPTION 'Exact full lesson set required for allocation' USING ERRCODE='TF004'; END IF;
 FOR l IN SELECT * FROM public.lessons WHERE request_id=p_request ORDER BY id LOOP
  INSERT INTO tnm_private.wallet_sandbox_operations(owner_user_id,beneficiary_user_id,operation_id,kind,amount_minor,status,lesson_id,initial_transaction_id)
  VALUES(f.learner_id,f.tutor_user_id,l.id,'escrow',f.fee_per_session_minor,'held',l.id,f.initial_transaction_id) RETURNING id INTO v_escrow;
  INSERT INTO tnm_private.request_tuition_allocations(request_id,lesson_id,escrow_id,amount_minor)
  VALUES(p_request,l.id,v_escrow,f.fee_per_session_minor);
  v_allocated:=v_allocated+f.fee_per_session_minor;
 END LOOP;
 IF v_allocated<>f.amount_minor THEN RAISE EXCEPTION 'Allocation total differs from original hold' USING ERRCODE='TF004'; END IF;
 UPDATE tnm_private.request_tuition_reservations SET status='bound',bound_at=clock_timestamp() WHERE request_id=p_request;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,'request.tuition.bound','tutoring_requests',p_request,
   jsonb_build_object('amountMinor',f.amount_minor::text,'sessionCount',f.session_count,'ledgerTransactionId',f.initial_transaction_id,'sandbox',true));
END $$;

-- Internal release only; caller holds the parent request lock. No post-confirmation refund policy is added.
CREATE FUNCTION tnm_private.release_request_tuition(p_request uuid,p_expired boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.request_tuition_reservations%ROWTYPE;v_status text;v_from uuid;v_to uuid;v_tx uuid;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 SELECT status INTO v_status FROM public.tutoring_requests WHERE id=p_request;
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=p_request FOR UPDATE;
 IF NOT FOUND OR f.status<>'reserved' THEN RETURN false; END IF;
 IF p_expired THEN
  IF v_status<>'pending' OR f.expires_at>clock_timestamp() THEN RETURN false; END IF;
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

CREATE FUNCTION tnm_private.expire_request_tuition(p_request uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.request_tuition_lock(p_request,true);
 RETURN tnm_private.release_request_tuition(p_request,true);
END $$;

CREATE FUNCTION tnm_private.expire_request_tuitions(p_limit integer DEFAULT 100) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='50ms' AS $$
DECLARE candidate record;v_count integer:=0;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid expiry batch limit' USING ERRCODE='TF001'; END IF;
 -- Worker authority permits only releasing expired pending holds; it cannot create or bind funding.
 FOR candidate IN SELECT request_id FROM tnm_private.request_tuition_reservations
  WHERE status='reserved' AND expires_at<=clock_timestamp() ORDER BY expires_at,request_id LIMIT p_limit LOOP
  BEGIN
   PERFORM tnm_private.request_tuition_lock(candidate.request_id,false);
   IF tnm_private.release_request_tuition(candidate.request_id,true) THEN v_count:=v_count+1; END IF;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
   CONTINUE;
  END;
 END LOOP;
 RETURN v_count;
END $$;

CREATE FUNCTION tnm_private.guard_reserved_request_slots() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid;
BEGIN
 target:=CASE WHEN TG_OP='DELETE' THEN OLD.request_id ELSE NEW.request_id END;
 PERFORM 1 FROM public.tutoring_requests WHERE id=target OR (TG_OP='UPDATE' AND id=OLD.request_id) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations WHERE request_id=target OR (TG_OP='UPDATE' AND request_id=OLD.request_id))
  THEN RAISE EXCEPTION 'Funded request session snapshots are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER request_tuition_slots_frozen BEFORE INSERT OR UPDATE OR DELETE ON public.request_schedule_slots
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_reserved_request_slots();

CREATE FUNCTION tnm_private.guard_request_funding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.request_tuition_reservations%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='tutoring_requests' THEN
  IF NEW.status='accepted' THEN
   PERFORM tnm_private.assert_request_tuition_reserved(NEW.id);
   SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=NEW.id;
   IF f.status IS DISTINCT FROM 'bound' THEN RAISE EXCEPTION 'Full lesson escrow binding required' USING ERRCODE='TF004'; END IF;
  END IF;
  IF TG_OP='UPDATE' AND OLD.status<>'pending' AND NEW.status IS DISTINCT FROM OLD.status
   THEN RAISE EXCEPTION 'Terminal request status cannot be reopened or changed' USING ERRCODE='TF010'; END IF;
 ELSE
  PERFORM tnm_private.assert_request_tuition_reserved(NEW.request_id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER request_tuition_before_accept BEFORE INSERT OR UPDATE OF status ON public.tutoring_requests
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_request_funding();
CREATE TRIGGER request_tuition_before_booking BEFORE INSERT ON public.confirmed_schedule_slots
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_request_funding();
CREATE TRIGGER request_tuition_before_lesson BEFORE INSERT ON public.lessons
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_request_funding();

CREATE FUNCTION tnm_private.release_terminal_request_tuition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.status='pending' AND NEW.status IN ('cancelled','rejected','schedule_conflict') THEN
  PERFORM tnm_private.release_request_tuition(NEW.id,false);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER request_tuition_terminal_release AFTER UPDATE OF status ON public.tutoring_requests
 FOR EACH ROW EXECUTE FUNCTION tnm_private.release_terminal_request_tuition();

-- Deferred checks prevent a caller committing a funded partial booking before acceptance/binding.
CREATE FUNCTION tnm_private.check_request_tuition_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid;f tnm_private.request_tuition_reservations%ROWTYPE;v_status text;
BEGIN
 target:=NEW.request_id;
 SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id=target;
 SELECT status INTO v_status FROM public.tutoring_requests WHERE id=target;
 IF f.status='bound' THEN
  IF v_status<>'accepted' OR NOT tnm_private.request_tuition_valid(target)
   OR (SELECT count(*) FROM tnm_private.request_tuition_allocations WHERE request_id=target)<>f.session_count
   OR (SELECT COALESCE(sum(amount_minor),0) FROM tnm_private.request_tuition_allocations WHERE request_id=target)<>f.amount_minor
   OR (SELECT count(*) FROM public.lessons WHERE request_id=target)<>f.session_count
   OR (SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id=target AND status='confirmed')<>f.session_count
   THEN RAISE EXCEPTION 'Atomic full request funding and acceptance required' USING ERRCODE='TF004'; END IF;
 ELSIF EXISTS(SELECT 1 FROM public.lessons WHERE request_id=target) OR EXISTS(SELECT 1 FROM public.confirmed_schedule_slots WHERE request_id=target) THEN
  RAISE EXCEPTION 'Unbound request cannot commit bookings' USING ERRCODE='TF004';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER request_tuition_commit AFTER INSERT OR UPDATE ON tnm_private.request_tuition_reservations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tnm_private.check_request_tuition_commit();
CREATE CONSTRAINT TRIGGER request_tuition_booking_commit AFTER INSERT ON public.confirmed_schedule_slots
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tnm_private.check_request_tuition_commit();
CREATE CONSTRAINT TRIGGER request_tuition_lesson_commit AFTER INSERT ON public.lessons
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tnm_private.check_request_tuition_commit();

CREATE FUNCTION tnm_private.lesson_workflow_funded(p_actor uuid,p_lesson uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false)
  THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 RETURN EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id AND o.kind='escrow' AND o.status IN ('held','disputed')
   AND o.owner_user_id=l.learner_id AND o.beneficiary_user_id=t.user_id AND o.amount_minor=l.fee_per_session_minor AND o.currency=l.currency AND o.final_transaction_id IS NULL
  JOIN public.ledger_transactions x ON x.id=o.initial_transaction_id AND x.status='posted' AND x.transaction_type='escrow_hold'
  WHERE l.id=p_lesson AND l.currency='VND' AND l.fee_per_session_minor>0
  AND ((EXISTS(SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.request_tuition_reservations f ON f.request_id=a.request_id
    WHERE a.lesson_id=l.id AND a.escrow_id=o.id AND a.request_id=l.request_id AND a.amount_minor=o.amount_minor
     AND f.status='bound' AND f.initial_transaction_id=x.id AND tnm_private.request_tuition_valid(f.request_id)))
   OR (NOT EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations WHERE request_id=l.request_id)
    AND (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)=2
    AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id WHERE e.transaction_id=x.id
     AND a.owner_user_id=l.learner_id AND a.account_type='user_available' AND a.currency=l.currency AND e.amount_minor=-o.amount_minor)
    AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id WHERE e.transaction_id=x.id
     AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=l.currency AND e.amount_minor=o.amount_minor))));
END $$;

ALTER FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RENAME TO lesson_workflow_before_tuition;
REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_before_tuition(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 SELECT x.*,t.user_id AS tutor_user INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user,p_actor) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.lessons WHERE id=p_lesson FOR UPDATE;
 PERFORM 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson FOR UPDATE;
 IF NOT tnm_private.lesson_workflow_funded(p_actor,p_lesson)
  THEN RAISE EXCEPTION 'A valid full fee held escrow is required' USING ERRCODE='TF011'; END IF;
 RETURN tnm_private.lesson_workflow_before_tuition(p_actor,p_lesson,p_action,p_body);
END $$;

ALTER FUNCTION tnm_private.wallet_sandbox_command(uuid,text,jsonb) RENAME TO wallet_sandbox_before_tuition_command;
REVOKE ALL ON FUNCTION tnm_private.wallet_sandbox_before_tuition_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.wallet_sandbox_command(p_actor uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE o tnm_private.wallet_sandbox_operations%ROWTYPE;
BEGIN
 PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
 IF p_action='hold' THEN RAISE EXCEPTION 'Fund the entire pending request before matching' USING ERRCODE='TF008'; END IF;
 IF p_action='refund' THEN
  SELECT * INTO o FROM tnm_private.wallet_sandbox_operations WHERE id=(p_body->>'id')::uuid;
  IF o.kind='escrow' THEN
   IF p_actor IS DISTINCT FROM o.owner_user_id THEN RAISE EXCEPTION 'Operation not found' USING ERRCODE='TF003'; END IF;
   PERFORM 1 FROM public.users WHERE id IN(o.owner_user_id,o.beneficiary_user_id) ORDER BY id FOR UPDATE;
   PERFORM 1 FROM public.lessons WHERE id=o.lesson_id FOR UPDATE;
   PERFORM 1 FROM tnm_private.wallet_sandbox_operations WHERE id=o.id FOR UPDATE;
   IF EXISTS(SELECT 1 FROM tnm_private.request_tuition_allocations WHERE escrow_id=o.id)
    THEN RAISE EXCEPTION 'Use pending request cancellation or completion adjudication' USING ERRCODE='TF008'; END IF;
  END IF;
 END IF;
 RETURN tnm_private.wallet_sandbox_before_tuition_command(p_actor,p_action,p_body);
END $$;

REVOKE ALL ON FUNCTION tnm_private.request_tuition_slots(uuid),tnm_private.request_tuition_lock(uuid,boolean),
 tnm_private.request_tuition_valid(uuid),tnm_private.release_request_tuition(uuid,boolean),
 tnm_private.guard_reserved_request_slots(),tnm_private.guard_request_funding(),tnm_private.release_terminal_request_tuition(),
 tnm_private.check_request_tuition_commit(),tnm_private.reserve_request_tuition(uuid),tnm_private.assert_request_tuition_reserved(uuid),
 tnm_private.bind_request_tuition(uuid),tnm_private.request_tuition_held(uuid),tnm_private.request_tuition_summary(uuid),
 tnm_private.request_tuition_balance(uuid),tnm_private.expire_request_tuition(uuid),tnm_private.expire_request_tuitions(integer),
 tnm_private.lesson_workflow_funded(uuid,uuid),tnm_private.lesson_workflow(uuid,uuid,text,jsonb),
 tnm_private.wallet_sandbox_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.reserve_request_tuition(uuid),tnm_private.assert_request_tuition_reserved(uuid),
 tnm_private.bind_request_tuition(uuid),tnm_private.request_tuition_held(uuid),tnm_private.request_tuition_summary(uuid),
 tnm_private.request_tuition_balance(uuid),tnm_private.expire_request_tuition(uuid),tnm_private.expire_request_tuitions(integer),
 tnm_private.lesson_workflow_funded(uuid,uuid),tnm_private.lesson_workflow(uuid,uuid,text,jsonb),
 tnm_private.wallet_sandbox_command(uuid,text,jsonb) TO tnm_backend;
COMMIT;
