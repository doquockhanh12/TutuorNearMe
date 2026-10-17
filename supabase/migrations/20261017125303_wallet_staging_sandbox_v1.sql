-- STAGING ONLY. Installs an isolated provider simulator; never alters production financial rules.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
  IF (SELECT count(*) FROM public.users WHERE email IN
    ('tnm-stage-learner02@example.test','tnm-stage-tutor02@example.test')
    AND metadata->>'fixture_namespace' IS NOT NULL AND status='active')<>2 THEN
    RAISE EXCEPTION 'Designated Staging fixtures missing; refusing sandbox installation';
  END IF;
END $$;
INSERT INTO public.financial_accounts(account_type,currency)
  VALUES('escrow_liability','VND'),('payout_pending','VND'),('payment_clearing','VND')
  ON CONFLICT DO NOTHING;

CREATE TABLE tnm_private.wallet_sandbox_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  project_ref text NOT NULL CHECK(project_ref='axluynjbepziayabjlnv'),
  enabled boolean NOT NULL DEFAULT true
);
INSERT INTO tnm_private.wallet_sandbox_config(project_ref) VALUES('axluynjbepziayabjlnv');
CREATE TABLE tnm_private.wallet_sandbox_users (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT
);
INSERT INTO tnm_private.wallet_sandbox_users SELECT id FROM public.users
  WHERE email IN ('tnm-stage-learner02@example.test','tnm-stage-tutor02@example.test');
CREATE TABLE tnm_private.wallet_sandbox_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  namespace text NOT NULL DEFAULT 'wallet-staging-v1' CHECK(namespace='wallet-staging-v1'),
  owner_user_id uuid NOT NULL REFERENCES public.users(id),
  beneficiary_user_id uuid REFERENCES public.users(id),
  operation_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('deposit','escrow','payout')),
  amount_minor bigint NOT NULL CHECK(amount_minor>0 AND amount_minor<=50000000),
  currency text NOT NULL DEFAULT 'VND' CHECK(currency='VND'),
  status text NOT NULL CHECK(status IN ('pending','succeeded','failed','held','settled','refunded','paid','cancelled')),
  lesson_id uuid REFERENCES public.lessons(id),
  initial_transaction_id uuid REFERENCES public.ledger_transactions(id),
  final_transaction_id uuid REFERENCES public.ledger_transactions(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(owner_user_id,operation_id),
  CHECK((kind='escrow')=(lesson_id IS NOT NULL)),
  CHECK((kind='escrow')=(beneficiary_user_id IS NOT NULL))
);
CREATE UNIQUE INDEX wallet_sandbox_lesson_uq ON tnm_private.wallet_sandbox_operations(lesson_id) WHERE lesson_id IS NOT NULL;
CREATE INDEX wallet_sandbox_owner_page ON tnm_private.wallet_sandbox_operations(owner_user_id,kind,created_at DESC,id DESC);
CREATE INDEX wallet_sandbox_beneficiary ON tnm_private.wallet_sandbox_operations(beneficiary_user_id,created_at DESC,id DESC);
CREATE TABLE tnm_private.wallet_sandbox_events (
  event_id uuid PRIMARY KEY,
  operation_id uuid NOT NULL REFERENCES tnm_private.wallet_sandbox_operations(id),
  payload_hash text NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
  outcome text NOT NULL CHECK(outcome IN ('pending','succeeded','failed')),
  processing_status text NOT NULL CHECK(processing_status IN ('processed','ignored')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.wallet_sandbox_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.wallet_sandbox_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.wallet_sandbox_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.wallet_sandbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.wallet_sandbox_config,tnm_private.wallet_sandbox_users,
  tnm_private.wallet_sandbox_operations,tnm_private.wallet_sandbox_events FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT SELECT ON tnm_private.wallet_sandbox_operations TO tnm_backend;
CREATE POLICY sandbox_wallet_owned_read ON tnm_private.wallet_sandbox_operations FOR SELECT TO tnm_backend
  USING(owner_user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
    OR beneficiary_user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid);

CREATE FUNCTION tnm_private.wallet_sandbox_ready() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_config WHERE singleton AND enabled
    AND project_ref='axluynjbepziayabjlnv') THEN RAISE EXCEPTION 'Sandbox disabled' USING ERRCODE='TF006'; END IF;
END $$;
CREATE FUNCTION tnm_private.wallet_sandbox_authorize(p_actor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR NOT EXISTS(
    SELECT 1 FROM tnm_private.wallet_sandbox_users a JOIN public.users u ON u.id=a.user_id
    WHERE a.user_id=p_actor AND u.role IN ('learner','tutor') AND u.status='active'
      AND u.identity_verification_status='verified'
      AND (u.role='learner' OR EXISTS(SELECT 1 FROM public.tutor_profiles t WHERE t.user_id=u.id AND t.moderation_status='approved'))
      AND NOT EXISTS(SELECT 1 FROM public.account_restrictions r WHERE r.user_id=u.id AND r.lifted_at IS NULL
        AND r.starts_at<=now() AND (r.ends_at IS NULL OR r.ends_at>now())
        AND r.restriction_type IN ('full_suspension','cannot_withdraw')))
    THEN RAISE EXCEPTION 'Sandbox actor not eligible' USING ERRCODE='TF002'; END IF;
END $$;

-- Internal posting boundary. Backend receives no direct INSERT/UPDATE privilege on the public ledger.
CREATE FUNCTION tnm_private.wallet_sandbox_post(p_type text,p_ref uuid,p_from uuid,p_to uuid,p_amount bigint,p_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_id uuid; v_balance numeric;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF p_from IS NULL OR p_to IS NULL OR p_from=p_to OR p_amount IS NULL OR p_amount<=0
    THEN RAISE EXCEPTION 'Invalid posting' USING ERRCODE='TF001'; END IF;
  PERFORM 1 FROM public.financial_accounts WHERE id IN(p_from,p_to) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM public.financial_accounts WHERE id IN(p_from,p_to) AND status='active' AND currency='VND')<>2
    THEN RAISE EXCEPTION 'Account unavailable' USING ERRCODE='TF004'; END IF;
  IF EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_from AND account_type='user_available') THEN
    SELECT COALESCE(sum(e.amount_minor),0) INTO v_balance FROM public.ledger_entries e
      JOIN public.ledger_transactions t ON t.id=e.transaction_id WHERE e.financial_account_id=p_from AND t.status='posted';
    IF v_balance<p_amount THEN RAISE EXCEPTION 'Insufficient available balance' USING ERRCODE='TF005'; END IF;
  END IF;
  INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
    VALUES(p_type,'VND','wallet_staging_sandbox',p_ref,p_key,'TEST MONEY - NO REAL VALUE',
      jsonb_build_object('namespace','wallet-staging-v1','sandbox',true)) RETURNING id INTO v_id;
  INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
    VALUES(v_id,p_from,-p_amount),(v_id,p_to,p_amount);
  UPDATE public.ledger_transactions SET status='posted',posted_at=clock_timestamp() WHERE id=v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION tnm_private.wallet_sandbox_command(p_actor uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.wallet_sandbox_operations%ROWTYPE; v_lesson record; v_owner uuid; v_beneficiary uuid;
  v_available uuid; v_counter uuid; v_tx uuid; v_amount bigint; v_role text; v_target uuid;
BEGIN
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  SELECT role INTO v_role FROM public.users WHERE id=p_actor;
  IF p_action IN ('deposit','payout','hold') THEN
    v_owner:=p_actor;
    IF p_action='hold' THEN
      SELECT l.*,t.user_id AS tutor_user INTO v_lesson FROM public.lessons l
        JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.id=(p_body->>'lessonId')::uuid AND l.learner_id=p_actor;
      IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
      v_beneficiary:=v_lesson.tutor_user;
    END IF;
  ELSE
    SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=(p_body->>'id')::uuid;
    IF NOT FOUND OR (p_actor<>v.owner_user_id AND p_actor IS DISTINCT FROM v.beneficiary_user_id)
      THEN RAISE EXCEPTION 'Operation not found' USING ERRCODE='TF003'; END IF;
    v_owner:=v.owner_user_id;v_beneficiary:=v.beneficiary_user_id;
  END IF;
  -- All participant locks precede operation/lesson/account locks, in UUID order.
  PERFORM 1 FROM public.users WHERE id IN(v_owner,v_beneficiary) ORDER BY id FOR UPDATE;
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  IF v_beneficiary IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_users a
    JOIN public.users u ON u.id=a.user_id JOIN public.tutor_profiles t ON t.user_id=u.id
    WHERE u.id=v_beneficiary AND u.status='active' AND u.identity_verification_status='verified' AND t.moderation_status='approved')
    THEN RAISE EXCEPTION 'Tutor not eligible' USING ERRCODE='TF002'; END IF;
  IF p_action IN ('deposit','payout') THEN
    IF p_body->>'currency' IS DISTINCT FROM 'VND' OR (p_body->>'amountMinor') IS NULL
      OR (p_body->>'amountMinor') !~ '^[1-9][0-9]{0,7}$' THEN RAISE EXCEPTION 'Invalid amount/currency' USING ERRCODE='TF001'; END IF;
    v_amount:=(p_body->>'amountMinor')::bigint;
    IF v_amount>50000000 OR (p_action='deposit' AND v_amount>5000000)
      THEN RAISE EXCEPTION 'Sandbox amount limit' USING ERRCODE='TF001'; END IF;
    IF p_action='payout' AND v_role<>'tutor' THEN RAISE EXCEPTION 'Tutor required' USING ERRCODE='TF002'; END IF;
    INSERT INTO tnm_private.wallet_sandbox_operations(owner_user_id,operation_id,kind,amount_minor,status)
      VALUES(p_actor,(p_body->>'operationId')::uuid,p_action,v_amount,'pending') RETURNING * INTO v;
  ELSIF p_action='hold' THEN
    IF v_role<>'learner' THEN RAISE EXCEPTION 'Learner required' USING ERRCODE='TF002'; END IF;
    SELECT l.*,t.user_id AS tutor_user INTO v_lesson FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.id=(p_body->>'lessonId')::uuid AND l.learner_id=p_actor FOR UPDATE OF l;
    IF v_lesson.status<>'scheduled' OR v_lesson.currency<>'VND' OR v_lesson.fee_per_session_minor<=0
      OR EXISTS(SELECT 1 FROM public.escrow_allocations WHERE lesson_id=v_lesson.id)
      OR NOT EXISTS(SELECT 1 FROM public.tutoring_requests WHERE id=v_lesson.request_id AND status='accepted')
      THEN RAISE EXCEPTION 'Lesson cannot be funded' USING ERRCODE='TF004'; END IF;
    INSERT INTO tnm_private.wallet_sandbox_operations(owner_user_id,beneficiary_user_id,operation_id,kind,amount_minor,status,lesson_id)
      VALUES(p_actor,v_beneficiary,(p_body->>'operationId')::uuid,'escrow',v_lesson.fee_per_session_minor,'held',v_lesson.id) RETURNING * INTO v;
  ELSE
    SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=v.id FOR UPDATE;
    IF p_action='settle' THEN
      IF p_actor IS DISTINCT FROM v.beneficiary_user_id OR v.kind<>'escrow' OR v.status<>'held'
        THEN RAISE EXCEPTION 'Escrow not settleable' USING ERRCODE='TF004'; END IF;
      PERFORM 1 FROM public.lessons WHERE id=v.lesson_id AND status='completed' AND completed_at IS NOT NULL AND ends_at<=clock_timestamp() FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Lesson completion required' USING ERRCODE='TF004'; END IF;
    ELSIF p_action='refund' THEN
      IF p_actor<>v.owner_user_id OR v.kind NOT IN ('deposit','escrow')
        OR (v.kind='deposit' AND v.status<>'succeeded') OR (v.kind='escrow' AND v.status<>'held')
        THEN RAISE EXCEPTION 'Operation not refundable' USING ERRCODE='TF004'; END IF;
      IF v.kind='escrow' THEN
        PERFORM 1 FROM public.lessons WHERE id=v.lesson_id AND status='scheduled' AND starts_at>clock_timestamp() FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Only a future uncompleted sandbox hold can be released' USING ERRCODE='TF004'; END IF;
      END IF;
    ELSIF p_action='cancel' THEN
      IF p_actor<>v.owner_user_id OR v.kind<>'payout' OR v.status<>'pending'
        THEN RAISE EXCEPTION 'Payout cannot be cancelled' USING ERRCODE='TF004'; END IF;
    ELSE RAISE EXCEPTION 'Invalid action' USING ERRCODE='TF001'; END IF;
  END IF;
  SELECT id INTO v_available FROM public.financial_accounts WHERE owner_user_id=
    CASE WHEN p_action='settle' THEN v.beneficiary_user_id ELSE v.owner_user_id END AND account_type='user_available' AND currency='VND';
  SELECT id INTO v_counter FROM public.financial_accounts WHERE owner_user_id IS NULL AND currency='VND' AND account_type=
    CASE WHEN v.kind='deposit' THEN 'payment_clearing' WHEN v.kind='payout' THEN 'payout_pending' ELSE 'escrow_liability' END;
  IF p_action IN ('payout','hold') THEN
    v_tx:=tnm_private.wallet_sandbox_post(CASE WHEN p_action='hold' THEN 'escrow_hold' ELSE 'payout_hold' END,v.id,v_available,v_counter,v.amount_minor,'wallet-stage-v1:hold:'||v.id);
    UPDATE tnm_private.wallet_sandbox_operations SET initial_transaction_id=v_tx WHERE id=v.id RETURNING * INTO v;
  ELSIF p_action IN ('refund','settle','cancel') THEN
    v_tx:=tnm_private.wallet_sandbox_post(CASE WHEN p_action='settle' THEN 'lesson_settlement' WHEN p_action='cancel' THEN 'payout_reversal' ELSE 'refund' END,
      v.id,CASE WHEN v.kind='deposit' THEN v_available ELSE v_counter END,
      CASE WHEN v.kind='deposit' THEN v_counter ELSE v_available END,v.amount_minor,'wallet-stage-v1:final:'||v.id);
    UPDATE tnm_private.wallet_sandbox_operations SET final_transaction_id=v_tx,status=
      CASE WHEN p_action='settle' THEN 'settled' WHEN p_action='cancel' THEN 'cancelled' ELSE 'refunded' END,updated_at=clock_timestamp() WHERE id=v.id RETURNING * INTO v;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor,'sandbox.wallet.'||p_action,'wallet_staging_sandbox',v.id,jsonb_build_object('namespace',v.namespace,'status',v.status));
  RETURN jsonb_build_object('id',v.id,'kind',v.kind,'status',v.status,'amountMinor',v.amount_minor::text,'currency',v.currency,'lessonId',v.lesson_id,'sandbox',true,'namespace',v.namespace);
END $$;

CREATE FUNCTION tnm_private.wallet_sandbox_event(p_id uuid,p_event uuid,p_hash text,p_outcome text,p_amount text,p_currency text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.wallet_sandbox_operations%ROWTYPE; v_old tnm_private.wallet_sandbox_events%ROWTYPE;
  v_available uuid;v_counter uuid;v_clearing uuid;v_tx uuid;v_mode text;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Operation not found' USING ERRCODE='TF003'; END IF;
  PERFORM 1 FROM public.users WHERE id=v.owner_user_id FOR UPDATE;
  PERFORM set_config('tnm.actor_user_id',v.owner_user_id::text,true);
  PERFORM tnm_private.wallet_sandbox_authorize(v.owner_user_id);
  SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=p_id FOR UPDATE;
  IF p_amount IS DISTINCT FROM v.amount_minor::text OR p_currency IS DISTINCT FROM v.currency
    OR p_outcome IS NULL OR p_outcome NOT IN ('pending','succeeded','failed') OR v.kind NOT IN ('deposit','payout')
    THEN RAISE EXCEPTION 'Invalid provider event' USING ERRCODE='TF001'; END IF;
  SELECT * INTO v_old FROM tnm_private.wallet_sandbox_events WHERE event_id=p_event;
  IF FOUND THEN
    IF v_old.operation_id<>p_id OR v_old.payload_hash<>p_hash THEN RAISE EXCEPTION 'Event payload conflict' USING ERRCODE='TF004'; END IF;
    RETURN jsonb_build_object('received',true,'duplicate',true,'status',v.status);
  END IF;
  v_mode:=CASE WHEN v.status='pending' AND p_outcome<>'pending' THEN 'processed' ELSE 'ignored' END;
  INSERT INTO tnm_private.wallet_sandbox_events(event_id,operation_id,payload_hash,outcome,processing_status)
    VALUES(p_event,p_id,p_hash,p_outcome,v_mode);
  IF v_mode='processed' THEN
    SELECT id INTO v_available FROM public.financial_accounts WHERE owner_user_id=v.owner_user_id AND account_type='user_available' AND currency='VND';
    SELECT id INTO v_clearing FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND';
    SELECT id INTO v_counter FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payout_pending' AND currency='VND';
    IF v.kind='deposit' AND p_outcome='succeeded' THEN
      v_tx:=tnm_private.wallet_sandbox_post('deposit',v.id,v_clearing,v_available,v.amount_minor,'wallet-stage-v1:fund:'||v.id);
    ELSIF v.kind='payout' THEN
      v_tx:=tnm_private.wallet_sandbox_post(CASE WHEN p_outcome='succeeded' THEN 'payout' ELSE 'payout_reversal' END,
        v.id,v_counter,CASE WHEN p_outcome='succeeded' THEN v_clearing ELSE v_available END,v.amount_minor,'wallet-stage-v1:final:'||v.id);
    END IF;
    UPDATE tnm_private.wallet_sandbox_operations SET status=CASE WHEN kind='payout' AND p_outcome='succeeded' THEN 'paid' ELSE p_outcome END,
      final_transaction_id=v_tx,updated_at=clock_timestamp() WHERE id=v.id RETURNING * INTO v;
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(v.owner_user_id,'sandbox.provider.'||p_outcome,'wallet_staging_sandbox',v.id,jsonb_build_object('namespace',v.namespace,'event_id',p_event));
  END IF;
  RETURN jsonb_build_object('received',true,'duplicate',false,'processing',v_mode,'status',v.status);
END $$;

CREATE FUNCTION tnm_private.wallet_sandbox_pending() RETURNS TABLE(id uuid,amount text,currency text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT o.id,o.amount_minor::text,o.currency FROM tnm_private.wallet_sandbox_operations o
    WHERE o.status='pending' AND o.kind IN ('deposit','payout') AND o.created_at<clock_timestamp()-interval '2 seconds'
      AND EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_config WHERE enabled)
    ORDER BY o.created_at,o.id LIMIT 10
$$;
REVOKE ALL ON FUNCTION tnm_private.wallet_sandbox_ready(),tnm_private.wallet_sandbox_authorize(uuid),
  tnm_private.wallet_sandbox_post(text,uuid,uuid,uuid,bigint,text),tnm_private.wallet_sandbox_command(uuid,text,jsonb),
  tnm_private.wallet_sandbox_event(uuid,uuid,text,text,text,text),tnm_private.wallet_sandbox_pending() FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.wallet_sandbox_authorize(uuid),tnm_private.wallet_sandbox_command(uuid,text,jsonb),
  tnm_private.wallet_sandbox_event(uuid,uuid,text,text,text,text),tnm_private.wallet_sandbox_pending() TO tnm_backend;
COMMIT;
