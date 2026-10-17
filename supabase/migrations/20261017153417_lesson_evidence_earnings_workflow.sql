BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN PERFORM tnm_private.wallet_sandbox_ready(); END $$;

CREATE TABLE tnm_private.lesson_evidence (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lesson_id uuid NOT NULL REFERENCES public.lessons(id),
 owner_user_id uuid NOT NULL REFERENCES public.users(id),purpose text NOT NULL CHECK(purpose IN ('completion','response')),
 object_path text NOT NULL UNIQUE,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','ready')),
 sha256 text CHECK(sha256 ~ '^[a-f0-9]{64}$'),size_bytes integer CHECK(size_bytes BETWEEN 1 AND 5242880),
 mime_type text CHECK(mime_type='image/png'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),uploaded_at timestamptz,
 CHECK((status='ready')=(sha256 IS NOT NULL AND size_bytes IS NOT NULL AND mime_type IS NOT NULL AND uploaded_at IS NOT NULL))
);
CREATE INDEX lesson_evidence_lesson_idx ON tnm_private.lesson_evidence(lesson_id,owner_user_id,created_at);
CREATE TABLE tnm_private.lesson_completions (
 lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id),tutor_user_id uuid NOT NULL REFERENCES public.users(id),
 report text NOT NULL CHECK(length(btrim(report)) BETWEEN 20 AND 5000),
 status text NOT NULL CHECK(status IN ('awaiting_learner_confirmation','completion_confirmed','disputed','resolved_release','resolved_refund')),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE tnm_private.lesson_completion_evidence (
 lesson_id uuid NOT NULL REFERENCES tnm_private.lesson_completions(lesson_id),
 evidence_id uuid PRIMARY KEY REFERENCES tnm_private.lesson_evidence(id)
);
CREATE TABLE tnm_private.lesson_completion_assessments (
 lesson_id uuid PRIMARY KEY REFERENCES tnm_private.lesson_completions(lesson_id),learner_user_id uuid NOT NULL REFERENCES public.users(id),
 decision text NOT NULL CHECK(decision IN ('approve','dispute')),assessment text NOT NULL CHECK(length(btrim(assessment)) BETWEEN 10 AND 2000),
 rating integer CHECK(rating BETWEEN 1 AND 5),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE tnm_private.lesson_disputes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lesson_id uuid NOT NULL UNIQUE REFERENCES tnm_private.lesson_completions(lesson_id),
 opened_by uuid NOT NULL REFERENCES public.users(id),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','release','refund')),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX lesson_disputes_queue_idx ON tnm_private.lesson_disputes(status,created_at,id);
CREATE TABLE tnm_private.lesson_dispute_evidence (
 dispute_id uuid NOT NULL REFERENCES tnm_private.lesson_disputes(id),evidence_id uuid PRIMARY KEY REFERENCES tnm_private.lesson_evidence(id)
);
CREATE TABLE tnm_private.lesson_dispute_decisions (
 dispute_id uuid PRIMARY KEY REFERENCES tnm_private.lesson_disputes(id),admin_user_id uuid NOT NULL REFERENCES public.users(id),
 outcome text NOT NULL CHECK(outcome IN ('release','refund')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE tnm_private.tutor_earning_lots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tutor_user_id uuid NOT NULL REFERENCES public.users(id),
 lesson_id uuid NOT NULL UNIQUE REFERENCES tnm_private.lesson_completions(lesson_id),
 escrow_id uuid NOT NULL UNIQUE REFERENCES tnm_private.wallet_sandbox_operations(id),
 transaction_id uuid NOT NULL UNIQUE REFERENCES public.ledger_transactions(id),amount_minor bigint NOT NULL CHECK(amount_minor>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX tutor_earning_lots_owner_idx ON tnm_private.tutor_earning_lots(tutor_user_id,created_at,id);
CREATE TABLE tnm_private.payout_earning_allocations (
 payout_id uuid NOT NULL REFERENCES tnm_private.wallet_sandbox_operations(id),
 earning_lot_id uuid NOT NULL REFERENCES tnm_private.tutor_earning_lots(id),amount_minor bigint NOT NULL CHECK(amount_minor>0),
 PRIMARY KEY(payout_id,earning_lot_id)
);
ALTER TABLE tnm_private.wallet_sandbox_operations DROP CONSTRAINT wallet_sandbox_operations_status_check;
ALTER TABLE tnm_private.wallet_sandbox_operations ADD CONSTRAINT wallet_sandbox_operations_status_check
 CHECK(status IN ('pending','succeeded','failed','held','disputed','settled','refunded','paid','cancelled'));
ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK(operation_kind IN (
 'learner_class','tutor_class','direct_request','class_offer','class_application','chat_message','lesson_review','conversation_start',
 'fixed_invitation','lesson_note','lesson_completion','sandbox.finance.deposit','sandbox.finance.payout','sandbox.finance.hold',
 'sandbox.finance.refund','sandbox.finance.settle','sandbox.finance.cancel','lesson.workflow'
));

CREATE FUNCTION tnm_private.lesson_workflow_access(p_actor uuid,p_lesson uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT current_setting('tnm.actor_user_id',true)=p_actor::text AND EXISTS(
  SELECT 1 FROM public.users u JOIN public.lessons l ON l.id=p_lesson JOIN public.tutor_profiles t ON t.id=l.tutor_id
  WHERE u.id=p_actor AND u.status='active' AND ((u.role='learner' AND l.learner_id=u.id) OR
   (u.role='tutor' AND t.user_id=u.id) OR u.role='admin'))
$$;

-- No historical self-completion/fixture funding is attributed as teaching earnings.
CREATE FUNCTION tnm_private.tutor_earnings(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_gross bigint;v_pending bigint;v_paid bigint;v_cash bigint;v_wait bigint;v_disputed bigint;
BEGIN
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR NOT EXISTS(
  SELECT 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active') THEN
  RAISE EXCEPTION 'Tutor required' USING ERRCODE='TF002'; END IF;
 SELECT COALESCE(sum(e.amount_minor),0) INTO v_gross FROM tnm_private.tutor_earning_lots e
 JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted' AND t.transaction_type='lesson_settlement'
 JOIN tnm_private.wallet_sandbox_operations o ON o.id=e.escrow_id AND o.status='settled' AND o.final_transaction_id=t.id
 JOIN tnm_private.lesson_completions c ON c.lesson_id=e.lesson_id AND c.status IN ('completion_confirmed','resolved_release')
 WHERE e.tutor_user_id=p_actor;
 SELECT COALESCE(sum(a.amount_minor) FILTER(WHERE o.status='pending'),0),COALESCE(sum(a.amount_minor) FILTER(WHERE o.status='paid'),0)
 INTO v_pending,v_paid FROM tnm_private.payout_earning_allocations a JOIN tnm_private.tutor_earning_lots e ON e.id=a.earning_lot_id
 JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.payout_id WHERE e.tutor_user_id=p_actor;
 SELECT COALESCE(sum(balance_minor),0) INTO v_cash FROM public.financial_account_balances WHERE owner_user_id=p_actor AND account_type='user_available' AND currency='VND';
 SELECT COALESCE(sum(amount_minor) FILTER(WHERE status='held'),0),COALESCE(sum(amount_minor) FILTER(WHERE status='disputed'),0)
 INTO v_wait,v_disputed FROM tnm_private.wallet_sandbox_operations WHERE beneficiary_user_id=p_actor AND kind='escrow';
 RETURN jsonb_build_object('currency','VND','settledEarningsMinor',v_gross::text,'payoutPendingMinor',v_pending::text,
  'paidEarningsMinor',v_paid::text,'withdrawableEarningsMinor',greatest(0,least(v_gross-v_pending-v_paid,v_cash))::text,
  'awaitingConfirmationMinor',v_wait::text,'disputedMinor',v_disputed::text,
  'unattributedBalanceMinor',greatest(0,v_cash-greatest(0,v_gross-v_pending-v_paid))::text,'source','confirmed_settlement_ledger','sandbox',true);
END $$;

-- Internal only: callers cannot select a monetary outcome without a recorded decision.
CREATE FUNCTION tnm_private.lesson_escrow_finalize(p_actor uuid,p_lesson uuid,p_outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.wallet_sandbox_operations%ROWTYPE;v_tx uuid;v_from uuid;v_to uuid;v_tutor uuid;
BEGIN
 SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson FOR UPDATE;
 IF NOT FOUND OR v.status NOT IN ('held','disputed') THEN RAISE EXCEPTION 'Escrow not held' USING ERRCODE='TF004'; END IF;
 SELECT t.user_id INTO v_tutor FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
 WHERE l.id=p_lesson AND l.ends_at<=clock_timestamp() AND l.status IN ('scheduled','completed')
 AND l.fee_per_session_minor=v.amount_minor AND l.learner_id=v.owner_user_id;
 IF NOT FOUND OR v_tutor<>v.beneficiary_user_id THEN RAISE EXCEPTION 'Invalid lesson snapshot' USING ERRCODE='TF004'; END IF;
 IF p_outcome='release' THEN
  IF NOT EXISTS(SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id=p_lesson
    AND EXISTS(SELECT 1 FROM tnm_private.lesson_completion_evidence e JOIN tnm_private.lesson_evidence f ON f.id=e.evidence_id
      WHERE e.lesson_id=p_lesson AND f.status='ready' AND f.uploaded_at>=(SELECT ends_at FROM public.lessons WHERE id=p_lesson))
    AND ((c.status='completion_confirmed' AND EXISTS(SELECT 1 FROM tnm_private.lesson_completion_assessments a
      WHERE a.lesson_id=p_lesson AND a.decision='approve' AND a.learner_user_id=p_actor AND a.learner_user_id=v.owner_user_id))
     OR (c.status='resolved_release' AND EXISTS(SELECT 1 FROM tnm_private.lesson_disputes d JOIN tnm_private.lesson_dispute_decisions q ON q.dispute_id=d.id
      WHERE d.lesson_id=p_lesson AND q.outcome='release' AND q.admin_user_id=p_actor))))
    OR EXISTS(SELECT 1 FROM tnm_private.lesson_disputes WHERE lesson_id=p_lesson AND status='open')
   THEN RAISE EXCEPTION 'Confirmation required' USING ERRCODE='TF004'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users u JOIN public.tutor_profiles t ON t.user_id=u.id
    WHERE u.id=v_tutor AND u.status='active' AND u.identity_verification_status='verified' AND t.moderation_status='approved')
   THEN RAISE EXCEPTION 'Tutor ineligible' USING ERRCODE='TF002'; END IF;
 ELSIF p_outcome='refund' THEN
  IF NOT EXISTS(SELECT 1 FROM tnm_private.lesson_disputes d JOIN tnm_private.lesson_dispute_decisions q ON q.dispute_id=d.id
    JOIN public.users u ON u.id=q.admin_user_id AND u.role='admin' AND u.status='active'
    WHERE d.lesson_id=p_lesson AND q.outcome='refund' AND q.admin_user_id=p_actor AND d.status='refund')
   THEN RAISE EXCEPTION 'Admin refund decision required' USING ERRCODE='TF002'; END IF;
 ELSE RAISE EXCEPTION 'Invalid outcome' USING ERRCODE='TF001'; END IF;
 SELECT id INTO STRICT v_from FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='escrow_liability' AND currency='VND';
 SELECT id INTO STRICT v_to FROM public.financial_accounts WHERE owner_user_id=CASE WHEN p_outcome='release' THEN v_tutor ELSE v.owner_user_id END AND account_type='user_available' AND currency='VND';
 v_tx:=tnm_private.wallet_sandbox_post(CASE WHEN p_outcome='release' THEN 'lesson_settlement' ELSE 'refund' END,v.id,v_from,v_to,v.amount_minor,'lesson-evidence-v1:final:'||v.id);
 UPDATE tnm_private.wallet_sandbox_operations SET final_transaction_id=v_tx,status=CASE WHEN p_outcome='release' THEN 'settled' ELSE 'refunded' END,updated_at=clock_timestamp() WHERE id=v.id;
 IF p_outcome='release' THEN
  UPDATE public.lessons SET status='completed',completed_at=COALESCE(completed_at,clock_timestamp()) WHERE id=p_lesson;
  INSERT INTO tnm_private.tutor_earning_lots(tutor_user_id,lesson_id,escrow_id,transaction_id,amount_minor) VALUES(v_tutor,p_lesson,v.id,v_tx,v.amount_minor);
 END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.escrow.'||p_outcome,'lessons',p_lesson,jsonb_build_object('escrowId',v.id,'ledgerTransactionId',v_tx,'namespace','lesson-evidence-v1'));
END $$;

CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;c tnm_private.lesson_completions%ROWTYPE;e tnm_private.lesson_evidence%ROWTYPE;
 d tnm_private.lesson_disputes%ROWTYPE;v_role text;v_id uuid;v_count integer;v_outcome text;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT tnm_private.lesson_workflow_access(p_actor,p_lesson) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 SELECT x.*,t.user_id AS tutor_user INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 -- Same participant order as escrow funding/provider/payout; no lesson-first inversion.
 PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user,p_actor) ORDER BY id FOR UPDATE;
 SELECT role INTO v_role FROM public.users WHERE id=p_actor AND status='active';
 IF v_role IS NULL THEN RAISE EXCEPTION 'Inactive account' USING ERRCODE='TF002'; END IF;
 IF v_role<>'admin' THEN PERFORM tnm_private.wallet_sandbox_authorize(p_actor); END IF;
 PERFORM 1 FROM public.lessons WHERE id=p_lesson FOR UPDATE;
 IF l.ends_at>clock_timestamp() OR l.status NOT IN ('scheduled','completed') THEN RAISE EXCEPTION 'Lesson not ended' USING ERRCODE='TF004'; END IF;
 SELECT * INTO c FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson FOR UPDATE;
 IF p_action='upload-intent' THEN
  IF NOT ((v_role='tutor' AND c.lesson_id IS NULL) OR (v_role='learner' AND c.status IN ('awaiting_learner_confirmation','disputed')))
   THEN RAISE EXCEPTION 'Evidence is frozen' USING ERRCODE='TF004'; END IF;
  SELECT count(*) INTO v_count FROM tnm_private.lesson_evidence WHERE lesson_id=p_lesson AND owner_user_id=p_actor;
  IF v_count>=10 THEN RAISE EXCEPTION 'Evidence limit' USING ERRCODE='TF004'; END IF;
  v_id:=gen_random_uuid();
  INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,object_path)
   VALUES(v_id,p_lesson,p_actor,CASE WHEN v_role='tutor' THEN 'completion' ELSE 'response' END,p_lesson||'/'||v_id||'.png') RETURNING * INTO e;
 ELSIF p_action='record' THEN
  SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND lesson_id=p_lesson AND owner_user_id=p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
  IF (v_role='tutor' AND c.lesson_id IS NOT NULL) OR (v_role='learner' AND c.status NOT IN ('awaiting_learner_confirmation','disputed'))
   THEN RAISE EXCEPTION 'Evidence is frozen' USING ERRCODE='TF004'; END IF;
  IF e.status='ready' THEN
   IF e.sha256 IS DISTINCT FROM p_body->>'sha256' THEN RAISE EXCEPTION 'Evidence immutable' USING ERRCODE='TF004'; END IF;
  ELSE
   UPDATE tnm_private.lesson_evidence SET status='ready',sha256=p_body->>'sha256',size_bytes=(p_body->>'size')::integer,mime_type='image/png',uploaded_at=clock_timestamp() WHERE id=e.id RETURNING * INTO e;
  END IF;
 ELSIF p_action='submit' THEN
  IF v_role<>'tutor' OR c.lesson_id IS NOT NULL OR length(btrim(p_body->>'report')) NOT BETWEEN 20 AND 5000
   THEN RAISE EXCEPTION 'Invalid completion submission' USING ERRCODE='TF004'; END IF;
  IF jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array' OR jsonb_array_length(p_body->'evidenceIds') NOT BETWEEN 1 AND 5
   THEN RAISE EXCEPTION 'Evidence required' USING ERRCODE='TF001'; END IF;
  SELECT count(*) INTO v_count FROM tnm_private.lesson_evidence WHERE id IN(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds'))
   AND lesson_id=p_lesson AND owner_user_id=p_actor AND purpose='completion' AND status='ready' AND uploaded_at>=l.ends_at;
  IF v_count<>jsonb_array_length(p_body->'evidenceIds') THEN RAISE EXCEPTION 'Invalid evidence' USING ERRCODE='TF001'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND status IN ('settled','refunded'))
   THEN RAISE EXCEPTION 'Historical final escrow cannot be re-attributed' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.lesson_completions(lesson_id,tutor_user_id,report,status) VALUES(p_lesson,p_actor,btrim(p_body->>'report'),'awaiting_learner_confirmation');
  INSERT INTO tnm_private.lesson_completion_evidence SELECT p_lesson,value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds');
 ELSIF p_action IN ('review','dispute') THEN
  IF v_role<>'learner' OR c.status IS DISTINCT FROM 'awaiting_learner_confirmation' OR length(btrim(p_body->>'assessment')) NOT BETWEEN 10 AND 2000
   THEN RAISE EXCEPTION 'Completion cannot be reviewed' USING ERRCODE='TF004'; END IF;
  v_outcome:=CASE WHEN p_action='dispute' THEN 'dispute' ELSE p_body->>'decision' END;
  IF v_outcome IS NULL OR v_outcome NOT IN ('approve','dispute') THEN RAISE EXCEPTION 'Invalid review' USING ERRCODE='TF001'; END IF;
  INSERT INTO tnm_private.lesson_completion_assessments(lesson_id,learner_user_id,decision,assessment,rating)
   VALUES(p_lesson,p_actor,v_outcome,btrim(p_body->>'assessment'),(p_body->>'rating')::integer);
  IF v_outcome='approve' THEN
   UPDATE tnm_private.lesson_completions SET status='completion_confirmed' WHERE lesson_id=p_lesson;
   PERFORM tnm_private.lesson_escrow_finalize(p_actor,p_lesson,'release');
  ELSE
   INSERT INTO tnm_private.lesson_disputes(lesson_id,opened_by,reason) VALUES(p_lesson,p_actor,btrim(p_body->>'assessment')) RETURNING * INTO d;
   UPDATE tnm_private.lesson_completions SET status='disputed' WHERE lesson_id=p_lesson;
   UPDATE tnm_private.wallet_sandbox_operations SET status='disputed',updated_at=clock_timestamp() WHERE lesson_id=p_lesson AND status='held';
  END IF;
 ELSIF p_action='dispute-evidence' THEN
  SELECT * INTO d FROM tnm_private.lesson_disputes WHERE lesson_id=p_lesson AND status='open' FOR UPDATE;
  IF v_role<>'learner' OR d.id IS NULL THEN RAISE EXCEPTION 'Open participant dispute required' USING ERRCODE='TF004'; END IF;
  SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND lesson_id=p_lesson AND owner_user_id=p_actor AND status='ready' AND purpose='response';
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
  INSERT INTO tnm_private.lesson_dispute_evidence(dispute_id,evidence_id) VALUES(d.id,e.id);
 ELSIF p_action='resolve' THEN
  IF v_role<>'admin' OR NOT tnm_private.admin_actor_ready() THEN RAISE EXCEPTION 'Admin adjudication required' USING ERRCODE='TF002'; END IF;
  SELECT * INTO d FROM tnm_private.lesson_disputes WHERE lesson_id=p_lesson AND id=(p_body->>'disputeId')::uuid AND status='open' FOR UPDATE;
  IF d.id IS NULL OR length(btrim(p_body->>'reason')) NOT BETWEEN 10 AND 2000 OR p_body->>'outcome' NOT IN ('release','refund')
   OR p_body->>'outcome' IS NULL THEN RAISE EXCEPTION 'Dispute cannot be resolved' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.lesson_dispute_decisions(dispute_id,admin_user_id,outcome,reason) VALUES(d.id,p_actor,p_body->>'outcome',btrim(p_body->>'reason'));
  UPDATE tnm_private.lesson_disputes SET status=p_body->>'outcome' WHERE id=d.id;
  UPDATE tnm_private.lesson_completions SET status=CASE WHEN p_body->>'outcome'='release' THEN 'resolved_release' ELSE 'resolved_refund' END WHERE lesson_id=p_lesson;
  PERFORM tnm_private.lesson_escrow_finalize(p_actor,p_lesson,p_body->>'outcome');
 ELSE RAISE EXCEPTION 'Unknown lesson action' USING ERRCODE='TF001'; END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.workflow.'||p_action,'lessons',p_lesson,
  jsonb_build_object('namespace','lesson-evidence-v1','evidenceId',e.id,'disputeId',d.id));
 RETURN jsonb_build_object('lessonId',p_lesson,'status',(SELECT status FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson),
  'evidenceId',e.id,'evidenceStatus',e.status,'disputeId',d.id);
END $$;

-- Earnings reservations live beside the canonical cash ledger; pending/paid consume lots, failed/cancelled release them.
CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_command(p_actor uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;v_remaining bigint;v_take bigint;r record;
BEGIN
 PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
 IF p_action='settle' THEN RAISE EXCEPTION 'Learner/Admin confirmation required' USING ERRCODE='TF002'; END IF;
 IF p_action='refund' AND EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations o
   JOIN tnm_private.lesson_completions c ON c.lesson_id=o.lesson_id WHERE o.id=(p_body->>'id')::uuid)
  THEN RAISE EXCEPTION 'Completion refund requires dispute adjudication' USING ERRCODE='TF004'; END IF;
 IF p_action='payout' THEN
  PERFORM 1 FROM public.users WHERE id=p_actor FOR UPDATE;
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  IF p_body->>'amountMinor' IS NULL OR p_body->>'amountMinor' !~ '^[1-9][0-9]{0,7}$' THEN RAISE EXCEPTION 'Invalid amount' USING ERRCODE='TF001'; END IF;
  v_remaining:=(p_body->>'amountMinor')::bigint;
  IF (tnm_private.tutor_earnings(p_actor)->>'withdrawableEarningsMinor')::bigint<v_remaining
   THEN RAISE EXCEPTION 'Insufficient confirmed teaching earnings' USING ERRCODE='TF007'; END IF;
 END IF;
 v_result:=tnm_private.wallet_sandbox_legacy_command(p_actor,p_action,p_body);
 IF p_action='payout' THEN
  FOR r IN SELECT e.id,e.amount_minor-COALESCE((SELECT sum(a.amount_minor) FROM tnm_private.payout_earning_allocations a
    JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.payout_id WHERE a.earning_lot_id=e.id AND o.status IN ('pending','paid')),0) AS remaining
    FROM tnm_private.tutor_earning_lots e WHERE e.tutor_user_id=p_actor ORDER BY e.created_at,e.id FOR UPDATE OF e LOOP
   v_take:=least(v_remaining,r.remaining);
   IF v_take>0 THEN INSERT INTO tnm_private.payout_earning_allocations VALUES((v_result->>'id')::uuid,r.id,v_take);v_remaining:=v_remaining-v_take; END IF;
   EXIT WHEN v_remaining=0;
  END LOOP;
  IF v_remaining<>0 THEN RAISE EXCEPTION 'Earnings allocation conflict' USING ERRCODE='TF004'; END IF;
 END IF;
 RETURN v_result;
END $$;

ALTER FUNCTION tnm_private.wallet_sandbox_event(uuid,uuid,text,text,text,text) RENAME TO wallet_sandbox_legacy_event;
REVOKE ALL ON FUNCTION tnm_private.wallet_sandbox_legacy_event(uuid,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.wallet_sandbox_event(p_id uuid,p_event uuid,p_hash text,p_outcome text,p_amount text,p_currency text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.wallet_sandbox_operations%ROWTYPE;
BEGIN
 SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operation not found' USING ERRCODE='TF003'; END IF;
 PERFORM 1 FROM public.users WHERE id=v.owner_user_id FOR UPDATE;
 IF v.kind='payout' AND v.status='pending' AND v.amount_minor IS DISTINCT FROM
  (SELECT sum(amount_minor) FROM tnm_private.payout_earning_allocations WHERE payout_id=v.id)
  THEN RAISE EXCEPTION 'Unattributed payout blocked' USING ERRCODE='TF007'; END IF;
 RETURN tnm_private.wallet_sandbox_legacy_event(p_id,p_event,p_hash,p_outcome,p_amount,p_currency);
END $$;

DO $$ DECLARE v_table text; BEGIN
 FOREACH v_table IN ARRAY ARRAY['lesson_evidence','lesson_completions','lesson_completion_evidence','lesson_completion_assessments','lesson_disputes','lesson_dispute_evidence','lesson_dispute_decisions','tutor_earning_lots','payout_earning_allocations'] LOOP
  EXECUTE format('ALTER TABLE tnm_private.%I ENABLE ROW LEVEL SECURITY',v_table);
  EXECUTE format('REVOKE ALL ON tnm_private.%I FROM PUBLIC,anon,authenticated,tnm_backend',v_table);
 END LOOP;
END $$;
-- Read-only runtime grants remain scoped by the verified actor; all writes are checked internal commands.
GRANT SELECT ON tnm_private.lesson_evidence,tnm_private.lesson_completions,tnm_private.lesson_completion_evidence,
 tnm_private.lesson_completion_assessments,tnm_private.lesson_disputes,tnm_private.lesson_dispute_evidence,tnm_private.lesson_dispute_decisions TO tnm_backend;
CREATE POLICY lesson_evidence_read ON tnm_private.lesson_evidence FOR SELECT TO tnm_backend USING(
 tnm_private.lesson_workflow_access(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,lesson_id)
 AND (owner_user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid OR
  EXISTS(SELECT 1 FROM tnm_private.lesson_completion_evidence x WHERE x.evidence_id=id) OR
  EXISTS(SELECT 1 FROM tnm_private.lesson_dispute_evidence x WHERE x.evidence_id=id)));
CREATE POLICY lesson_completion_read ON tnm_private.lesson_completions FOR SELECT TO tnm_backend USING(tnm_private.lesson_workflow_access(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,lesson_id));
CREATE POLICY lesson_completion_links_read ON tnm_private.lesson_completion_evidence FOR SELECT TO tnm_backend USING(tnm_private.lesson_workflow_access(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,lesson_id));
CREATE POLICY lesson_assessments_read ON tnm_private.lesson_completion_assessments FOR SELECT TO tnm_backend USING(tnm_private.lesson_workflow_access(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,lesson_id));
CREATE POLICY lesson_disputes_read ON tnm_private.lesson_disputes FOR SELECT TO tnm_backend USING(tnm_private.lesson_workflow_access(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,lesson_id));
CREATE POLICY lesson_dispute_links_read ON tnm_private.lesson_dispute_evidence FOR SELECT TO tnm_backend USING(EXISTS(SELECT 1 FROM tnm_private.lesson_disputes d WHERE d.id=dispute_id));
CREATE POLICY lesson_decisions_read ON tnm_private.lesson_dispute_decisions FOR SELECT TO tnm_backend USING(EXISTS(SELECT 1 FROM tnm_private.lesson_disputes d WHERE d.id=dispute_id));
REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_access(uuid,uuid),tnm_private.tutor_earnings(uuid),
 tnm_private.lesson_escrow_finalize(uuid,uuid,text),tnm_private.lesson_workflow(uuid,uuid,text,jsonb),
 tnm_private.wallet_sandbox_event(uuid,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_workflow_access(uuid,uuid),tnm_private.tutor_earnings(uuid),
 tnm_private.lesson_workflow(uuid,uuid,text,jsonb),tnm_private.wallet_sandbox_event(uuid,uuid,text,text,text,text) TO tnm_backend;
-- Bucket creation uses Storage API in the setup script; never manipulate storage.objects via SQL.
COMMIT;
