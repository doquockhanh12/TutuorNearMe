BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TABLE tnm_private.class_post_schedule_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 class_post_id uuid NOT NULL REFERENCES public.class_posts(id) ON DELETE RESTRICT,
 weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7),
 starts_local time NOT NULL CHECK(extract(second FROM starts_local)=0),
 timezone text NOT NULL CHECK(length(timezone) BETWEEN 1 AND 100),
 revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 retired_at timestamptz
);
CREATE UNIQUE INDEX class_post_proposals_current ON tnm_private.class_post_schedule_proposals(class_post_id,weekday,starts_local) WHERE retired_at IS NULL;
ALTER TABLE tnm_private.class_post_schedule_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.class_post_schedule_proposals FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.set_class_post_schedule(p_class uuid,p_schedule jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid; c record; s jsonb; zone text; rev integer;
BEGIN
 SELECT x.*,u.status AS account_status INTO c FROM public.class_posts x JOIN public.users u ON u.id=x.learner_id AND u.role='learner'
 WHERE x.id=p_class FOR UPDATE OF x;
 IF NOT FOUND OR actor IS DISTINCT FROM c.learner_id OR c.account_status<>'active' THEN RAISE EXCEPTION 'Class not found' USING ERRCODE='TF003'; END IF;
 IF c.status NOT IN ('draft','open') OR EXISTS(SELECT 1 FROM public.tutoring_requests WHERE class_post_id=p_class AND status IN ('pending','accepted'))
 THEN RAISE EXCEPTION 'Committed schedule cannot change' USING ERRCODE='TF004'; END IF;
 zone:=p_schedule->>'timezone';
 IF zone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=zone)
 OR jsonb_typeof(p_schedule->'slots') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid weekly schedule' USING ERRCODE='TF001'; END IF;
 IF jsonb_array_length(p_schedule->'slots') NOT BETWEEN 1 AND 21 THEN RAISE EXCEPTION 'Invalid weekly schedule size' USING ERRCODE='TF001'; END IF;
 FOR s IN SELECT value FROM jsonb_array_elements(p_schedule->'slots') LOOP
  IF jsonb_typeof(s->'weekday') IS DISTINCT FROM 'number' OR (s->>'weekday') !~ '^[1-7]$'
  OR COALESCE(s->>'startsAt','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'Invalid weekly slot' USING ERRCODE='TF001'; END IF;
 END LOOP;
 IF EXISTS(WITH slots AS (SELECT ordinal,(value->>'weekday')::integer*1440+extract(epoch FROM (value->>'startsAt')::time)/60 AS start_minute
   FROM jsonb_array_elements(p_schedule->'slots') WITH ORDINALITY AS x(value,ordinal))
  SELECT 1 FROM slots a JOIN slots b ON a.ordinal<b.ordinal CROSS JOIN (VALUES(-10080),(0),(10080)) AS w(offset_minute)
  WHERE a.start_minute<b.start_minute+w.offset_minute+c.session_minutes AND b.start_minute+w.offset_minute<a.start_minute+c.session_minutes)
 THEN RAISE EXCEPTION 'Overlapping weekly slots' USING ERRCODE='TF001'; END IF;
 SELECT COALESCE(max(revision),0)+1 INTO rev FROM tnm_private.class_post_schedule_proposals WHERE class_post_id=p_class;
 UPDATE tnm_private.class_post_schedule_proposals SET retired_at=clock_timestamp() WHERE class_post_id=p_class AND retired_at IS NULL;
 INSERT INTO tnm_private.class_post_schedule_proposals(class_post_id,weekday,starts_local,timezone,revision)
 SELECT p_class,(value->>'weekday')::smallint,(value->>'startsAt')::time,zone,rev FROM jsonb_array_elements(p_schedule->'slots');
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(actor,'class.schedule.updated','class_posts',p_class,jsonb_build_object('revision',rev,'weeklySlotCount',jsonb_array_length(p_schedule->'slots')));
END $$;

CREATE FUNCTION tnm_private.class_post_schedule_public(p_class uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('timezone',min(s.timezone),'sessionsPerWeek',count(*),'totalLessons',count(*)*4,
 'weeklySlots',jsonb_agg(jsonb_build_object('id',s.id,'weekday',s.weekday,'startsAt',to_char(s.starts_local,'HH24:MI'),'sessionMinutes',c.session_minutes) ORDER BY s.weekday,s.starts_local,s.id))
 FROM public.class_posts c JOIN public.users u ON u.id=c.learner_id
 JOIN tnm_private.class_post_schedule_proposals s ON s.class_post_id=c.id AND s.retired_at IS NULL
 WHERE c.id=p_class AND u.status='active' AND (u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid OR (c.status='open' AND c.moderation_status='approved'))
 GROUP BY c.id,c.session_minutes
$$;
REVOKE ALL ON FUNCTION tnm_private.set_class_post_schedule(uuid,jsonb),tnm_private.class_post_schedule_public(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.set_class_post_schedule(uuid,jsonb),tnm_private.class_post_schedule_public(uuid) TO tnm_backend;

-- Immutable outcome events preserve the original deadline if an approved lesson is later disputed.
CREATE OR REPLACE FUNCTION tnm_private.class_teaching_ended_at(p_request uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN count(*)>0 AND bool_and(outcome_at IS NOT NULL) THEN max(outcome_at) END FROM (
  SELECT CASE
   WHEN l.status='cancelled' AND x.policy_version_id IS NOT NULL THEN x.cancelled_at
   WHEN a.decision='approve' THEN greatest(l.ends_at,a.created_at)
   WHEN d.outcome IN ('release','refund') THEN greatest(l.ends_at,d.created_at)
  END AS outcome_at
  FROM public.lessons l
  LEFT JOIN tnm_private.lesson_completion_assessments a ON a.lesson_id=l.id
  LEFT JOIN tnm_private.lesson_disputes q ON q.lesson_id=l.id
  LEFT JOIN tnm_private.lesson_dispute_decisions d ON d.dispute_id=q.id
  LEFT JOIN public.lesson_cancellations x ON x.lesson_id=l.id
  WHERE l.request_id=p_request
 ) outcomes
$$;

CREATE FUNCTION tnm_private.held_lesson_escrow_valid(p_lesson uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
 JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id AND o.kind='escrow' AND o.status IN ('held','disputed')
  AND o.owner_user_id=l.learner_id AND o.beneficiary_user_id=t.user_id AND o.amount_minor=l.fee_per_session_minor AND o.currency=l.currency AND o.final_transaction_id IS NULL
 JOIN public.ledger_transactions x ON x.id=o.initial_transaction_id AND x.status='posted' AND x.transaction_type='escrow_hold'
 WHERE l.id=p_lesson AND l.currency='VND' AND l.fee_per_session_minor>0
 AND ((EXISTS(SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.request_tuition_reservations f ON f.request_id=a.request_id
  WHERE a.lesson_id=l.id AND a.escrow_id=o.id AND a.request_id=l.request_id AND a.amount_minor=o.amount_minor
  AND f.status='bound' AND f.initial_transaction_id=x.id AND tnm_private.request_tuition_valid(f.request_id)))
 OR (NOT EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations WHERE request_id=l.request_id)
  AND (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=x.id)=2
  AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
   WHERE e.transaction_id=x.id AND a.owner_user_id=l.learner_id AND a.account_type='user_available' AND a.currency=l.currency AND e.amount_minor=-o.amount_minor)
  AND EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
   WHERE e.transaction_id=x.id AND a.owner_user_id IS NULL AND a.account_type='escrow_liability' AND a.currency=l.currency AND e.amount_minor=o.amount_minor))))
$$;
REVOKE ALL ON FUNCTION tnm_private.held_lesson_escrow_valid(uuid) FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.refund_cancelled_lesson_escrow(p_lesson uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record; c record; o record; ended timestamptz; source_account uuid; target_account uuid; posting uuid;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user_id) ORDER BY id FOR UPDATE;
 SELECT * INTO l FROM public.lessons WHERE id=p_lesson FOR UPDATE;
 SELECT * INTO c FROM public.lesson_cancellations WHERE lesson_id=p_lesson;
 SELECT * INTO o FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND kind='escrow' FOR UPDATE;
 IF NOT FOUND OR o.status<>'held' OR NOT tnm_private.held_lesson_escrow_valid(p_lesson) THEN RETURN false; END IF;
 ended:=tnm_private.class_teaching_ended_at(l.request_id);
 IF l.status<>'cancelled' OR c.policy_version_id IS NULL OR c.refund_amount_minor IS DISTINCT FROM o.amount_minor
 OR c.tutor_compensation_minor<>0 OR l.learner_id IS DISTINCT FROM o.owner_user_id
 OR l.fee_per_session_minor IS DISTINCT FROM o.amount_minor OR l.currency IS DISTINCT FROM o.currency
 OR ended IS NULL OR ended+interval '24 hours'>clock_timestamp()
 OR EXISTS(SELECT 1 FROM tnm_private.lesson_disputes WHERE lesson_id=p_lesson AND status='open')
 THEN RETURN false; END IF;
 SELECT id INTO STRICT source_account FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='escrow_liability' AND currency=o.currency;
 SELECT id INTO STRICT target_account FROM public.financial_accounts WHERE owner_user_id=o.owner_user_id AND account_type='user_available' AND currency=o.currency;
 posting:=tnm_private.wallet_sandbox_post('refund',o.id,source_account,target_account,o.amount_minor,'lesson-evidence-v1:final:'||o.id);
 UPDATE tnm_private.wallet_sandbox_operations SET status='refunded',final_transaction_id=posting,updated_at=clock_timestamp() WHERE id=o.id;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(c.cancelled_by_user_id,'lesson.escrow.refund','lessons',p_lesson,
 jsonb_build_object('escrowId',o.id,'ledgerTransactionId',posting,'policyVersionId',c.policy_version_id,'namespace','spec-cancelled-lesson-refund'));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION tnm_private.refund_cancelled_lesson_escrow(uuid) FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.finalize_due_lesson_escrows(p_limit integer DEFAULT 20) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record; n integer:=0; ended timestamptz; actor uuid; outcome text;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid batch size' USING ERRCODE='TF001'; END IF;
 FOR r IN SELECT l.id,l.request_id,l.learner_id,t.user_id AS tutor_user_id,l.status FROM public.lessons l
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id AND o.kind='escrow' AND o.status IN ('held','disputed')
  JOIN public.users u ON u.id=t.user_id
  LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
  LEFT JOIN public.lesson_cancellations cancellation ON cancellation.lesson_id=l.id
  WHERE ((l.status IN ('scheduled','completed') AND c.status IN ('completion_confirmed','resolved_release') AND u.status='active' AND u.identity_verification_status='verified' AND t.moderation_status='approved')
   OR (l.status IN ('scheduled','completed') AND c.status='resolved_refund' AND EXISTS(
    SELECT 1 FROM tnm_private.lesson_disputes d JOIN tnm_private.lesson_dispute_decisions q ON q.dispute_id=d.id
    JOIN public.users admin_actor ON admin_actor.id=q.admin_user_id AND admin_actor.role='admin' AND admin_actor.status='active'
    WHERE d.lesson_id=l.id AND d.status='refund' AND q.outcome='refund'))
   OR (l.status='cancelled' AND o.status='held' AND cancellation.policy_version_id IS NOT NULL
    AND cancellation.refund_amount_minor=o.amount_minor AND cancellation.tutor_compensation_minor=0))
  AND tnm_private.held_lesson_escrow_valid(l.id)
  AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_disputes WHERE lesson_id=l.id AND status='open')
  AND (c.status IS DISTINCT FROM 'completion_confirmed' OR l.format<>'in_person' OR EXISTS(
   SELECT 1 FROM tnm_private.lesson_attendance_events checkin JOIN tnm_private.lesson_attendance_events checkout ON checkout.lesson_id=checkin.lesson_id
   WHERE checkin.lesson_id=l.id AND checkin.event_type='check_in' AND checkout.event_type='check_out'
   AND checkin.verification_result='verified' AND checkout.verification_result='verified'
   AND checkout.recorded_at-checkin.recorded_at>=l.ends_at-l.starts_at))
  AND tnm_private.class_teaching_ended_at(l.request_id)+interval '24 hours'<=clock_timestamp()
  ORDER BY l.ends_at,l.id LIMIT p_limit
 LOOP
  IF r.status='cancelled' THEN
   IF tnm_private.refund_cancelled_lesson_escrow(r.id) THEN n:=n+1; END IF;
   CONTINUE;
  END IF;
  PERFORM 1 FROM public.users WHERE id IN(r.learner_id,r.tutor_user_id) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.lessons WHERE id=r.id FOR UPDATE;
  PERFORM 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=r.id AND status IN ('held','disputed') FOR UPDATE;
  IF NOT FOUND THEN CONTINUE; END IF;
  ended:=tnm_private.class_teaching_ended_at(r.request_id);
  IF ended IS NULL OR ended+interval '24 hours'>clock_timestamp() OR EXISTS(SELECT 1 FROM tnm_private.lesson_disputes WHERE lesson_id=r.id AND status='open') THEN CONTINUE; END IF;
  SELECT CASE WHEN c.status='completion_confirmed' THEN a.learner_user_id ELSE q.admin_user_id END,
   CASE WHEN c.status='resolved_refund' THEN 'refund' ELSE 'release' END INTO actor,outcome
  FROM tnm_private.lesson_completions c LEFT JOIN tnm_private.lesson_completion_assessments a ON a.lesson_id=c.lesson_id AND a.decision='approve'
  LEFT JOIN tnm_private.lesson_disputes d ON d.lesson_id=c.lesson_id LEFT JOIN tnm_private.lesson_dispute_decisions q ON q.dispute_id=d.id
  WHERE c.lesson_id=r.id;
  IF actor IS NULL THEN CONTINUE; END IF;
  PERFORM tnm_private.lesson_escrow_finalize(actor,r.id,outcome);
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.validate_lesson_attendance_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record; e record;
BEGIN
 SELECT x.status,x.format,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=NEW.lesson_id FOR UPDATE OF x;
 IF NOT FOUND OR l.tutor_user_id IS DISTINCT FROM NEW.tutor_user_id OR l.format<>'in_person' OR l.status NOT IN ('scheduled','in_progress') THEN RAISE EXCEPTION 'Attendance lesson or tutor is not eligible' USING ERRCODE='23514'; END IF;
 SELECT lesson_id,owner_user_id,purpose,status INTO e FROM tnm_private.lesson_evidence WHERE id=NEW.evidence_id;
 IF NOT FOUND OR e.lesson_id IS DISTINCT FROM NEW.lesson_id OR e.owner_user_id IS DISTINCT FROM NEW.tutor_user_id OR e.purpose<>'attendance' OR e.status<>'ready' THEN RAISE EXCEPTION 'Ready attendance evidence is required' USING ERRCODE='23514'; END IF;
 IF NEW.event_type='check_out' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=NEW.lesson_id AND event_type='check_in' AND verification_result<>'rejected') THEN RAISE EXCEPTION 'Check-in is required before check-out' USING ERRCODE='23514'; END IF;
 NEW.recorded_at:=clock_timestamp();
 RETURN NEW;
END $$;

ALTER FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RENAME TO lesson_workflow_before_spec_attendance;
REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_before_spec_attendance(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record; e record; checkin record; event tnm_private.lesson_attendance_events%ROWTYPE; evidence_id uuid; lat numeric; lon numeric; accuracy numeric; distance numeric; flags jsonb:='["geofence_review_required"]'::jsonb;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid workflow body' USING ERRCODE='TF001'; END IF;
 IF p_action='submit' OR (p_action='review' AND p_body->>'decision'='approve') THEN
  SELECT format INTO l FROM public.lessons WHERE id=p_lesson;
  IF l.format='in_person' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=p_lesson AND event_type='check_in' AND verification_result<>'rejected') THEN RAISE EXCEPTION 'Attendance required' USING ERRCODE='TF015'; END IF;
  IF l.format='in_person' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=p_lesson AND event_type='check_out' AND verification_result<>'rejected') THEN RAISE EXCEPTION 'Attendance required' USING ERRCODE='TF015'; END IF;
  IF l.format='in_person' AND p_action='review' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events a JOIN tnm_private.lesson_attendance_events b ON b.lesson_id=a.lesson_id
   JOIN public.lessons x ON x.id=a.lesson_id WHERE a.lesson_id=p_lesson AND a.event_type='check_in' AND b.event_type='check_out'
   AND a.verification_result='verified' AND b.verification_result='verified' AND b.recorded_at-a.recorded_at>=x.ends_at-x.starts_at)
  THEN RAISE EXCEPTION 'Attendance review required' USING ERRCODE='TF014'; END IF;
 END IF;
 IF p_action NOT IN ('attendance-upload-intent','attendance') AND NOT(p_action='record' AND EXISTS(SELECT 1 FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND purpose='attendance'))
 THEN RETURN tnm_private.lesson_workflow_before_spec_attendance(p_actor,p_lesson,p_action,p_body); END IF;
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user_id) ORDER BY id FOR UPDATE;
 PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
 IF p_actor IS DISTINCT FROM l.tutor_user_id THEN RAISE EXCEPTION 'Tutor participant required' USING ERRCODE='TF002'; END IF;
 SELECT * INTO l FROM public.lessons WHERE id=p_lesson FOR UPDATE;
 IF l.format<>'in_person' OR l.status NOT IN ('scheduled','in_progress') OR EXISTS(SELECT 1 FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson) THEN RAISE EXCEPTION 'Attendance is frozen' USING ERRCODE='TF004'; END IF;
 IF NOT tnm_private.lesson_workflow_funded(p_actor,p_lesson) THEN RAISE EXCEPTION 'Lesson funding required' USING ERRCODE='TF011'; END IF;
 IF p_action='attendance-upload-intent' THEN
  IF (SELECT count(*) FROM tnm_private.lesson_evidence WHERE lesson_id=p_lesson AND owner_user_id=p_actor)>=10 THEN RAISE EXCEPTION 'Evidence limit' USING ERRCODE='TF004'; END IF;
  evidence_id:=gen_random_uuid();
  INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,object_path) VALUES(evidence_id,p_lesson,p_actor,'attendance',p_lesson||'/'||evidence_id||'.png') RETURNING * INTO e;
 ELSIF p_action='record' THEN
  SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND lesson_id=p_lesson AND owner_user_id=p_actor AND purpose='attendance' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
  IF e.status='ready' THEN
   IF e.sha256 IS DISTINCT FROM p_body->>'sha256' THEN RAISE EXCEPTION 'Evidence immutable' USING ERRCODE='TF004'; END IF;
  ELSE
   UPDATE tnm_private.lesson_evidence SET status='ready',sha256=p_body->>'sha256',size_bytes=(p_body->>'size')::integer,mime_type='image/png',uploaded_at=clock_timestamp() WHERE id=e.id RETURNING * INTO e;
  END IF;
 ELSE
  IF p_body->>'eventType' NOT IN ('check_in','check_out') OR p_body->>'eventType' IS NULL
   OR jsonb_typeof(p_body->'latitude') IS DISTINCT FROM 'number' OR jsonb_typeof(p_body->'longitude') IS DISTINCT FROM 'number' OR jsonb_typeof(p_body->'accuracyM') IS DISTINCT FROM 'number'
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','eventType','evidenceId','latitude','longitude','accuracyM')) THEN RAISE EXCEPTION 'Invalid attendance input' USING ERRCODE='TF001'; END IF;
  lat:=(p_body->>'latitude')::numeric;lon:=(p_body->>'longitude')::numeric;accuracy:=(p_body->>'accuracyM')::numeric;
  IF lat NOT BETWEEN -90 AND 90 OR lon NOT BETWEEN -180 AND 180 OR accuracy NOT BETWEEN 0.01 AND 9999999.99 THEN RAISE EXCEPTION 'Invalid attendance coordinates' USING ERRCODE='TF001'; END IF;
  IF l.latitude IS NOT NULL AND l.longitude IS NOT NULL THEN
   distance:=6371000*2*asin(sqrt(least(1::numeric,power(sin(radians(lat-l.latitude)/2),2)+cos(radians(lat))*cos(radians(l.latitude))*power(sin(radians(lon-l.longitude)/2),2))));
  ELSE flags:=flags||'"lesson_location_unavailable"'::jsonb; END IF;
  IF clock_timestamp()>l.ends_at AND p_body->>'eventType'='check_in' THEN flags:=flags||'"check_in_after_scheduled_end"'::jsonb; END IF;
  IF p_body->>'eventType'='check_out' THEN
   SELECT * INTO checkin FROM tnm_private.lesson_attendance_events WHERE lesson_id=p_lesson AND event_type='check_in' AND verification_result<>'rejected' ORDER BY recorded_at DESC,id DESC LIMIT 1;
   IF checkin.id IS NULL THEN RAISE EXCEPTION 'Check-in required' USING ERRCODE='TF015'; END IF;
   IF clock_timestamp()-checkin.recorded_at<l.ends_at-l.starts_at THEN flags:=flags||'"insufficient_recorded_duration"'::jsonb; END IF;
  END IF;
  INSERT INTO tnm_private.lesson_attendance_events(lesson_id,tutor_user_id,event_type,evidence_id,latitude,longitude,accuracy_m,distance_m,verification_result,anomaly_flags)
  VALUES(p_lesson,p_actor,p_body->>'eventType',(p_body->>'evidenceId')::uuid,lat,lon,accuracy,distance,'review_required',flags) RETURNING * INTO event;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.attendance.'||event.event_type,'lessons',p_lesson,jsonb_build_object('attendanceId',event.id,'verificationResult',event.verification_result));
  RETURN jsonb_build_object('lessonId',p_lesson,'attendanceId',event.id,'eventType',event.event_type,'recordedAt',event.recorded_at,'verificationResult',event.verification_result,'distanceM',event.distance_m,'anomalyFlags',event.anomaly_flags);
 END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.attendance.'||p_action,'lessons',p_lesson,jsonb_build_object('evidenceId',e.id));
 RETURN jsonb_build_object('lessonId',p_lesson,'evidenceId',e.id,'objectPath',e.object_path,'status',e.status);
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.lesson_evidence_access(p_actor uuid,p_lesson uuid,p_evidence uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e tnm_private.lesson_evidence%ROWTYPE;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
 SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=p_evidence AND lesson_id=p_lesson AND status='ready'
 AND (owner_user_id=p_actor OR purpose='attendance' OR EXISTS(SELECT 1 FROM tnm_private.lesson_completion_evidence WHERE evidence_id=p_evidence) OR EXISTS(SELECT 1 FROM tnm_private.lesson_dispute_evidence WHERE evidence_id=p_evidence));
 IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.evidence.read','lessons',p_lesson,jsonb_build_object('evidenceId',p_evidence));
 RETURN jsonb_build_object('object_path',e.object_path);
END $$;
CREATE FUNCTION tnm_private.lesson_attendance_summary(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('format',l.format,'startsAt',l.starts_at,'endsAt',l.ends_at,'events',COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'attendanceId',a.id,'eventType',a.event_type,'evidenceId',a.evidence_id,'recordedAt',a.recorded_at,
  'verificationResult',a.verification_result,'distanceM',a.distance_m,'anomalyFlags',a.anomaly_flags)
  ORDER BY a.recorded_at,a.id) FROM (SELECT * FROM tnm_private.lesson_attendance_events WHERE lesson_id=l.id ORDER BY recorded_at DESC,id DESC LIMIT 20) a),'[]'::jsonb),
  'lateSeconds',CASE WHEN checkin.id IS NOT NULL THEN greatest(0,extract(epoch FROM checkin.recorded_at-l.starts_at))::integer END,
  'actualSeconds',CASE WHEN checkout.id IS NOT NULL AND checkin.id IS NOT NULL THEN greatest(0,extract(epoch FROM checkout.recorded_at-checkin.recorded_at))::integer END,
  'missingSeconds',CASE WHEN checkout.id IS NOT NULL AND checkin.id IS NOT NULL THEN greatest(0,extract(epoch FROM (l.ends_at-l.starts_at)-(checkout.recorded_at-checkin.recorded_at)))::integer END)
 FROM public.lessons l
 LEFT JOIN LATERAL (SELECT id,recorded_at FROM tnm_private.lesson_attendance_events WHERE lesson_id=l.id AND event_type='check_in' AND verification_result<>'rejected' ORDER BY recorded_at DESC,id DESC LIMIT 1) checkin ON true
 LEFT JOIN LATERAL (SELECT id,recorded_at FROM tnm_private.lesson_attendance_events WHERE lesson_id=l.id AND event_type='check_out' AND verification_result<>'rejected' ORDER BY recorded_at DESC,id DESC LIMIT 1) checkout ON true
 WHERE l.id=p_lesson AND tnm_private.lesson_workflow_access(p_actor,l.id)
$$;
REVOKE ALL ON FUNCTION tnm_private.lesson_attendance_summary(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_attendance_summary(uuid,uuid) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.lesson_escrow_finalize(p_actor uuid,p_lesson uuid,p_outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ended timestamptz;
BEGIN
 IF p_outcome NOT IN ('release','refund') OR p_outcome IS NULL THEN RAISE EXCEPTION 'Invalid outcome' USING ERRCODE='TF001'; END IF;
 SELECT tnm_private.class_teaching_ended_at(request_id) INTO ended FROM public.lessons WHERE id=p_lesson;
 IF ended IS NULL OR clock_timestamp()<ended+interval '24 hours' THEN RETURN; END IF;
 IF p_outcome='release' AND EXISTS(SELECT 1 FROM public.lessons l JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
  WHERE l.id=p_lesson AND l.format='in_person' AND c.status='completion_confirmed') AND NOT EXISTS(
   SELECT 1 FROM tnm_private.lesson_attendance_events a JOIN tnm_private.lesson_attendance_events b ON b.lesson_id=a.lesson_id
   JOIN public.lessons l ON l.id=a.lesson_id WHERE a.lesson_id=p_lesson AND a.event_type='check_in' AND b.event_type='check_out'
   AND a.verification_result='verified' AND b.verification_result='verified' AND b.recorded_at-a.recorded_at>=l.ends_at-l.starts_at)
 THEN RAISE EXCEPTION 'Attendance review required' USING ERRCODE='TF014'; END IF;
 PERFORM tnm_private.lesson_escrow_finalize_before_v3(p_actor,p_lesson,p_outcome);
END $$;
COMMIT;
