BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Decisions never rewrite the captured GPS, server timestamp, photo or anomaly flags.
CREATE TABLE tnm_private.lesson_attendance_decisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES tnm_private.lesson_attendance_events(id) ON DELETE RESTRICT,
 admin_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 evidence_id uuid NOT NULL REFERENCES tnm_private.lesson_evidence(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),
 decision text NOT NULL CHECK(decision IN ('verified','rejected')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(event_id,revision)
);
CREATE TABLE tnm_private.lesson_attendance_appeals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES tnm_private.lesson_attendance_events(id) ON DELETE RESTRICT,
 appellant_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.lesson_evidence DROP CONSTRAINT lesson_evidence_purpose_check;
ALTER TABLE tnm_private.lesson_evidence ADD CONSTRAINT lesson_evidence_purpose_check CHECK(purpose IN ('completion','response','attendance','no_show'));
CREATE TABLE tnm_private.lesson_no_show_decisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
 tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 admin_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),decision text NOT NULL CHECK(decision IN ('verified','rejected')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(lesson_id,revision)
);
CREATE TABLE tnm_private.lesson_no_show_evidence (
 decision_id uuid NOT NULL REFERENCES tnm_private.lesson_no_show_decisions(id) ON DELETE RESTRICT,
 evidence_id uuid NOT NULL REFERENCES tnm_private.lesson_evidence(id) ON DELETE RESTRICT,PRIMARY KEY(decision_id,evidence_id)
);
CREATE TABLE tnm_private.lesson_no_show_appeals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
 appellant_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 2000),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE tnm_private.class_teaching_closeouts (
 request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
 teaching_ended_at timestamptz NOT NULL,
 dispute_deadline_at timestamptz NOT NULL
);

DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['lesson_attendance_decisions','lesson_attendance_appeals','class_teaching_closeouts','lesson_no_show_decisions','lesson_no_show_evidence','lesson_no_show_appeals'] LOOP
  EXECUTE format('ALTER TABLE tnm_private.%I ENABLE ROW LEVEL SECURITY',n);
  EXECUTE format('REVOKE ALL ON tnm_private.%I FROM PUBLIC,anon,authenticated,tnm_backend',n);
  EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON tnm_private.%I FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable()',n);
 END LOOP;
END $$;

CREATE VIEW tnm_private.lesson_attendance_effective_events AS
 SELECT a.id,a.lesson_id,a.tutor_user_id,a.event_type,a.evidence_id,a.recorded_at,a.latitude,a.longitude,a.accuracy_m,a.distance_m,
 COALESCE(d.decision,a.verification_result) AS verification_result,a.anomaly_flags,a.created_at
 FROM tnm_private.lesson_attendance_events a
 LEFT JOIN LATERAL (SELECT decision FROM tnm_private.lesson_attendance_decisions WHERE event_id=a.id ORDER BY revision DESC LIMIT 1) d ON true;
REVOKE ALL ON tnm_private.lesson_attendance_effective_events FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.lesson_adjudication_access(p_actor uuid,p_lesson uuid,p_action text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active') THEN
  RAISE EXCEPTION 'Active actor required' USING ERRCODE='TF002';
 END IF;
 IF p_action IN ('attendance-decision','no-show-decision') THEN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active') THEN
   RAISE EXCEPTION 'Active administrator required' USING ERRCODE='TF002'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
   WHERE l.id=p_lesson AND l.learner_id<>p_actor AND t.user_id<>p_actor) THEN
   RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 ELSIF p_action IN ('attendance-appeal','no-show-appeal') THEN
  IF NOT EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.users u ON u.id=p_actor
   WHERE l.id=p_lesson AND ((u.role='tutor' AND t.user_id=p_actor) OR (u.role='learner' AND l.learner_id=p_actor))) THEN
   RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 ELSE RAISE EXCEPTION 'Unknown action' USING ERRCODE='TF001'; END IF;
END $$;

CREATE FUNCTION tnm_private.lesson_no_show_adjudicate(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record; v_id uuid; v_revision integer; v_count integer;
BEGIN
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,p_action);
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(p_actor,l.tutor_user_id,l.learner_id) ORDER BY id FOR UPDATE;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,p_action);
 IF l.ends_at>clock_timestamp() OR jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR COALESCE(length(btrim(p_body->>'reason')),0) NOT BETWEEN 10 AND 2000 THEN
  RAISE EXCEPTION 'Ended lesson and reason required' USING ERRCODE='TF001'; END IF;
 IF p_action='no-show-appeal' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','reason')) THEN RAISE EXCEPTION 'Invalid appeal' USING ERRCODE='TF001'; END IF;
  INSERT INTO tnm_private.lesson_no_show_appeals(lesson_id,appellant_user_id,reason) VALUES(p_lesson,p_actor,btrim(p_body->>'reason')) RETURNING id INTO v_id;
 ELSIF p_action='no-show-decision' THEN
  IF p_body->>'decision' IS NULL OR p_body->>'decision' NOT IN ('verified','rejected')
   OR p_body->>'expectedRevision' IS NULL OR p_body->>'expectedRevision' !~ '^(0|[1-9][0-9]{0,8})$'
   OR jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array' OR jsonb_array_length(p_body->'evidenceIds') NOT BETWEEN 1 AND 5
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','reason','decision','evidenceIds','expectedRevision')) THEN
   RAISE EXCEPTION 'Evidence-backed decision required' USING ERRCODE='TF001'; END IF;
  SELECT count(*) INTO v_count FROM tnm_private.lesson_evidence WHERE id IN(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds'))
   AND lesson_id=p_lesson AND owner_user_id IN(l.learner_id,l.tutor_user_id) AND status='ready';
  IF v_count<>jsonb_array_length(p_body->'evidenceIds') THEN RAISE EXCEPTION 'Ready participant evidence required' USING ERRCODE='TF001'; END IF;
  IF p_body->>'decision'='verified' AND EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=p_lesson AND verification_result='verified') THEN
   RAISE EXCEPTION 'Verified attendance contradicts no-show' USING ERRCODE='TF004'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND kind='escrow' AND status IN ('settled','refunded')) THEN
   RAISE EXCEPTION 'Financial closeout cannot be rewritten' USING ERRCODE='TF004'; END IF;
  SELECT COALESCE(max(revision),0) INTO v_revision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=p_lesson;
  IF v_revision<>(p_body->>'expectedRevision')::integer THEN RAISE EXCEPTION 'No-show revision changed' USING ERRCODE='TF004'; END IF;
  v_revision:=v_revision+1;
  INSERT INTO tnm_private.lesson_no_show_decisions(lesson_id,tutor_user_id,admin_user_id,revision,decision,reason)
  VALUES(p_lesson,l.tutor_user_id,p_actor,v_revision,p_body->>'decision',btrim(p_body->>'reason')) RETURNING id INTO v_id;
  INSERT INTO tnm_private.lesson_no_show_evidence SELECT v_id,value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds');
 ELSE RAISE EXCEPTION 'Unknown action' USING ERRCODE='TF001'; END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(p_actor,'lesson.'||p_action,'lessons',p_lesson,jsonb_build_object('recordId',v_id,'decision',p_body->>'decision','revision',v_revision));
 IF p_action='no-show-decision' THEN PERFORM tnm_private.refresh_tutor_class_warnings(l.request_id); END IF;
 RETURN jsonb_build_object('lessonId',p_lesson,'recordId',v_id,'decision',p_body->>'decision','revision',v_revision);
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_no_show_adjudicate(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_no_show_adjudicate(uuid,uuid,text,jsonb) TO tnm_backend;

CREATE FUNCTION tnm_private.tutor_new_class_allowed(p_tutor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT NOT EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN LATERAL (SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=l.id ORDER BY revision DESC LIMIT 1) d ON d.decision='verified'
  WHERE t.user_id=p_tutor GROUP BY l.request_id HAVING count(*)>=5)
$$;
REVOKE ALL ON FUNCTION tnm_private.tutor_new_class_allowed(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_new_class_allowed(uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.lesson_no_show_summary(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 RETURN jsonb_build_object('lessonId',p_lesson,
  'decisions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',d.id,'revision',d.revision,'decision',d.decision,'reason',d.reason,'createdAt',d.created_at,
   'evidenceIds',(SELECT jsonb_agg(evidence_id) FROM tnm_private.lesson_no_show_evidence WHERE decision_id=d.id)) ORDER BY d.revision)
   FROM tnm_private.lesson_no_show_decisions d WHERE d.lesson_id=p_lesson),'[]'::jsonb),
  'appeals',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'reason',reason,'createdAt',created_at) ORDER BY created_at,id) FROM tnm_private.lesson_no_show_appeals WHERE lesson_id=p_lesson),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_no_show_summary(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_no_show_summary(uuid,uuid) TO tnm_backend;

ALTER FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) RENAME TO lesson_evidence_access_before_no_show;
REVOKE ALL ON FUNCTION tnm_private.lesson_evidence_access_before_no_show(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.lesson_evidence_access(p_actor uuid,p_lesson uuid,p_evidence uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e record;
BEGIN
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
 SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=p_evidence AND lesson_id=p_lesson AND purpose='no_show' AND status='ready';
 IF FOUND THEN
  IF e.owner_user_id<>p_actor AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active')
  AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_no_show_evidence WHERE evidence_id=e.id) THEN
   RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.no-show.evidence.read','lessons',p_lesson,jsonb_build_object('evidenceId',e.id));
  RETURN jsonb_build_object('object_path',e.object_path);
 END IF;
 RETURN tnm_private.lesson_evidence_access_before_no_show(p_actor,p_lesson,p_evidence);
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.lesson_attendance_adjudicate(p_actor uuid,p_lesson uuid,p_event uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; l record; v_revision integer; v_id uuid; v_decision text;
BEGIN
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,p_action);
 SELECT x.request_id,x.learner_id,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(p_actor,l.tutor_user_id,l.learner_id) ORDER BY id FOR UPDATE;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,p_action);
 SELECT * INTO a FROM tnm_private.lesson_attendance_events WHERE id=p_event AND lesson_id=p_lesson;
 IF NOT FOUND THEN RAISE EXCEPTION 'Attendance event not found' USING ERRCODE='TF003'; END IF;
 IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR COALESCE(length(btrim(p_body->>'reason')),0) NOT BETWEEN 10 AND 2000 THEN
  RAISE EXCEPTION 'Reason required' USING ERRCODE='TF001'; END IF;
 IF p_action='attendance-appeal' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','reason')) THEN RAISE EXCEPTION 'Invalid appeal' USING ERRCODE='TF001'; END IF;
  INSERT INTO tnm_private.lesson_attendance_appeals(event_id,appellant_user_id,reason) VALUES(p_event,p_actor,btrim(p_body->>'reason')) RETURNING id INTO v_id;
 ELSE
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','reason','decision','evidenceId','expectedRevision'))
   OR p_body->>'decision' IS NULL OR p_body->>'decision' NOT IN ('verified','rejected')
   OR p_body->>'expectedRevision' IS NULL OR p_body->>'expectedRevision' !~ '^(0|[1-9][0-9]{0,8})$'
   OR (p_body->>'evidenceId')::uuid IS DISTINCT FROM a.evidence_id THEN RAISE EXCEPTION 'Original evidence and decision required' USING ERRCODE='TF001'; END IF;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.lesson_evidence WHERE id=a.evidence_id AND lesson_id=p_lesson AND owner_user_id=a.tutor_user_id AND purpose='attendance' AND status='ready') THEN
   RAISE EXCEPTION 'Ready original photo required' USING ERRCODE='TF001'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND kind='escrow' AND status IN ('settled','refunded')) THEN
   RAISE EXCEPTION 'Financial closeout cannot be rewritten' USING ERRCODE='TF004'; END IF;
  SELECT COALESCE(max(revision),0) INTO v_revision FROM tnm_private.lesson_attendance_decisions WHERE event_id=p_event;
  IF v_revision<>(p_body->>'expectedRevision')::integer THEN RAISE EXCEPTION 'Attendance decision revision changed' USING ERRCODE='TF004'; END IF;
  IF p_body->>'decision'='verified' AND EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events
   WHERE lesson_id=p_lesson AND event_type=a.event_type AND id<>p_event AND verification_result='verified') THEN
   RAISE EXCEPTION 'An event of this type is already verified' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.lesson_attendance_decisions(event_id,admin_user_id,evidence_id,revision,decision,reason)
   VALUES(p_event,p_actor,a.evidence_id,v_revision+1,p_body->>'decision',btrim(p_body->>'reason')) RETURNING id,decision,revision INTO v_id,v_decision,v_revision;
 END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(p_actor,'lesson.'||p_action,'lessons',p_lesson,jsonb_build_object('attendanceId',p_event,'recordId',v_id,'decision',v_decision));
 IF p_action='attendance-decision' THEN PERFORM tnm_private.refresh_tutor_class_warnings(l.request_id); END IF;
 RETURN jsonb_build_object('lessonId',p_lesson,'attendanceId',p_event,'recordId',v_id,'decision',v_decision,'revision',v_revision);
END $$;

CREATE FUNCTION tnm_private.lesson_attendance_case(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,'attendance-decision');
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(p_actor,'lesson.attendance.review.read','lessons',p_lesson,'{}'::jsonb);
 RETURN jsonb_build_object('lessonId',p_lesson,'requestId',(SELECT request_id FROM public.lessons WHERE id=p_lesson),
 'noShowEvidence',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'status',status)) FROM tnm_private.lesson_evidence WHERE lesson_id=p_lesson AND purpose='no_show'),'[]'::jsonb),
 'noShowDecisions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'revision',revision,'decision',decision,'reason',reason,'createdAt',created_at) ORDER BY revision) FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=p_lesson),'[]'::jsonb),
 'noShowAppeals',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'reason',reason,'createdAt',created_at) ORDER BY created_at,id) FROM tnm_private.lesson_no_show_appeals WHERE lesson_id=p_lesson),'[]'::jsonb),
 'events',COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'id',a.id,'eventType',a.event_type,'evidenceId',a.evidence_id,'recordedAt',a.recorded_at,'latitude',a.latitude,'longitude',a.longitude,
  'accuracyM',a.accuracy_m,'distanceM',a.distance_m,'capturedResult',a.verification_result,'anomalyFlags',a.anomaly_flags,
  'decisions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',d.id,'revision',d.revision,'decision',d.decision,'reason',d.reason,'createdAt',d.created_at) ORDER BY d.revision)
   FROM tnm_private.lesson_attendance_decisions d WHERE d.event_id=a.id),'[]'::jsonb),
  'appeals',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'reason',p.reason,'createdAt',p.created_at) ORDER BY p.created_at,p.id)
   FROM tnm_private.lesson_attendance_appeals p WHERE p.event_id=a.id),'[]'::jsonb)
 ) ORDER BY a.recorded_at,a.id) FROM tnm_private.lesson_attendance_events a WHERE a.lesson_id=p_lesson),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_attendance_case(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_attendance_case(uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.capture_class_teaching_closeout(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_ended timestamptz;
BEGIN
 PERFORM 1 FROM public.tutoring_requests WHERE id=p_request FOR UPDATE;
 IF EXISTS(SELECT 1 FROM tnm_private.class_teaching_closeouts WHERE request_id=p_request) THEN RETURN; END IF;
 SELECT CASE WHEN count(*)>0 AND bool_and(COALESCE(
   (l.status='completed' AND c.status IN ('completion_confirmed','resolved_release','resolved_refund')) OR
   (l.status='cancelled' AND x.policy_version_id IS NOT NULL),false))
  THEN greatest(max(l.ends_at) FILTER(WHERE l.status='completed'),max(l.completed_at),max(x.cancelled_at)) END
 INTO v_ended FROM public.lessons l LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
 LEFT JOIN public.lesson_cancellations x ON x.lesson_id=l.id WHERE l.request_id=p_request;
 IF v_ended IS NOT NULL THEN
  INSERT INTO tnm_private.class_teaching_closeouts(request_id,teaching_ended_at,dispute_deadline_at)
  VALUES(p_request,v_ended,v_ended+interval '24 hours') ON CONFLICT(request_id) DO NOTHING;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION tnm_private.class_teaching_ended_at(p_request uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT teaching_ended_at FROM tnm_private.class_teaching_closeouts WHERE request_id=p_request
$$;

CREATE FUNCTION tnm_private.capture_lesson_teaching_closeout() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN PERFORM tnm_private.capture_class_teaching_closeout(NEW.request_id); RETURN NEW; END $$;
CREATE TRIGGER lesson_teaching_closeout AFTER INSERT OR UPDATE OF status,completed_at ON public.lessons
 FOR EACH ROW EXECUTE FUNCTION tnm_private.capture_lesson_teaching_closeout();
CREATE FUNCTION tnm_private.freeze_closed_class_lessons() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM 1 FROM public.tutoring_requests WHERE id=NEW.request_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM tnm_private.class_teaching_closeouts WHERE request_id=NEW.request_id)
 AND (TG_OP='INSERT' OR NEW.status NOT IN ('completed','cancelled')) THEN
  RAISE EXCEPTION 'Teaching class is closed' USING ERRCODE='TF004'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER freeze_closed_class_lessons BEFORE INSERT OR UPDATE OF status,request_id ON public.lessons
 FOR EACH ROW EXECUTE FUNCTION tnm_private.freeze_closed_class_lessons();
CREATE FUNCTION tnm_private.capture_cancelled_teaching_closeout() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_request uuid;
BEGIN SELECT request_id INTO v_request FROM public.lessons WHERE id=NEW.lesson_id;
 PERFORM tnm_private.capture_class_teaching_closeout(v_request); RETURN NEW; END $$;
CREATE TRIGGER cancelled_teaching_closeout AFTER INSERT ON public.lesson_cancellations
 FOR EACH ROW EXECUTE FUNCTION tnm_private.capture_cancelled_teaching_closeout();

-- Every consumer uses append-only adjudications; only INSERT still targets raw capture.
DO $$ DECLARE n text; source text; BEGIN
 FOREACH n IN ARRAY ARRAY['tnm_private.lesson_workflow(uuid,uuid,text,jsonb)','tnm_private.lesson_attendance_summary(uuid,uuid)','tnm_private.finalize_due_lesson_escrows(integer)'] LOOP
  source:=pg_get_functiondef(n::regprocedure);
  source:=replace(source,'FROM tnm_private.lesson_attendance_events','FROM tnm_private.lesson_attendance_effective_events');
  source:=replace(source,'JOIN tnm_private.lesson_attendance_events','JOIN tnm_private.lesson_attendance_effective_events');
  IF n='tnm_private.lesson_attendance_summary(uuid,uuid)' THEN source:=replace(source,'::integer END',' END'); END IF;
  IF n='tnm_private.finalize_due_lesson_escrows(integer)' THEN
   source:=replace(source,'AND tnm_private.held_lesson_escrow_valid(l.id)',
    'AND tnm_private.held_lesson_escrow_valid(l.id) AND COALESCE((SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=l.id ORDER BY revision DESC LIMIT 1),'''')<>''verified''');
  END IF;
  EXECUTE source;
 END LOOP;
END $$;
ALTER FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RENAME TO lesson_workflow_before_adjudication;
REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_before_adjudication(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; l record; e record; v_id uuid;
BEGIN
 IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 IF p_action='no-show-upload-intent' OR (p_action='record' AND EXISTS(SELECT 1 FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND purpose='no_show')) THEN
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE
   (p_action='no-show-upload-intent' AND k<>'operationId') OR
   (p_action='record' AND k NOT IN ('operationId','evidenceId','sha256','size'))) THEN RAISE EXCEPTION 'Invalid no-show evidence input' USING ERRCODE='TF001'; END IF;
  SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
  PERFORM 1 FROM public.users WHERE id IN(p_actor,l.tutor_user_id,l.learner_id) ORDER BY id FOR UPDATE;
  SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
  IF NOT COALESCE(tnm_private.lesson_workflow_access(p_actor,p_lesson),false) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  IF l.learner_id<>p_actor OR l.ends_at>clock_timestamp() OR l.status NOT IN ('scheduled','in_progress','completed') THEN RAISE EXCEPTION 'No-show report is not allowed' USING ERRCODE='TF004'; END IF;
  IF NOT tnm_private.lesson_workflow_funded(p_actor,p_lesson) THEN RAISE EXCEPTION 'Held escrow required' USING ERRCODE='TF011'; END IF;
  IF tnm_private.class_teaching_ended_at(l.request_id)+interval '24 hours'<=clock_timestamp() THEN RAISE EXCEPTION 'Dispute window closed' USING ERRCODE='TF013'; END IF;
  IF p_action='no-show-upload-intent' THEN
   IF (SELECT count(*) FROM tnm_private.lesson_evidence WHERE lesson_id=p_lesson AND owner_user_id=p_actor)>=10 THEN RAISE EXCEPTION 'Evidence limit' USING ERRCODE='TF004'; END IF;
   v_id:=gen_random_uuid();
   INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,object_path) VALUES(v_id,p_lesson,p_actor,'no_show',p_lesson||'/'||v_id||'.png') RETURNING * INTO e;
  ELSE
   SELECT * INTO e FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND lesson_id=p_lesson AND owner_user_id=p_actor AND purpose='no_show' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found' USING ERRCODE='TF003'; END IF;
   IF e.status='ready' THEN
    IF e.sha256 IS DISTINCT FROM p_body->>'sha256' THEN RAISE EXCEPTION 'Evidence immutable' USING ERRCODE='TF004'; END IF;
   ELSE
    IF p_body->>'sha256' IS NULL OR p_body->>'sha256' !~ '^[a-f0-9]{64}$' OR p_body->>'size' IS NULL OR p_body->>'size' !~ '^[1-9][0-9]{0,6}$' THEN RAISE EXCEPTION 'Image metadata required' USING ERRCODE='TF001'; END IF;
    IF (p_body->>'size')::integer>5242880 THEN RAISE EXCEPTION 'Image is too large' USING ERRCODE='TF001'; END IF;
    UPDATE tnm_private.lesson_evidence SET status='ready',sha256=p_body->>'sha256',size_bytes=(p_body->>'size')::integer,mime_type='image/png',uploaded_at=clock_timestamp() WHERE id=e.id RETURNING * INTO e;
   END IF;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.no-show.'||p_action,'lessons',p_lesson,jsonb_build_object('evidenceId',e.id));
  RETURN jsonb_build_object('lessonId',p_lesson,'evidenceId',e.id,'objectPath',e.object_path,'status',e.status);
 END IF;
 IF p_action='resolve' AND p_body->>'outcome'='release' THEN
  SELECT * INTO l FROM public.lessons WHERE id=p_lesson;
  IF l.format='in_person' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events a
   JOIN tnm_private.lesson_attendance_effective_events b ON b.lesson_id=a.lesson_id
   WHERE a.lesson_id=p_lesson AND a.event_type='check_in' AND b.event_type='check_out'
   AND a.verification_result='verified' AND b.verification_result='verified' AND b.recorded_at-a.recorded_at>=l.ends_at-l.starts_at) THEN
   RAISE EXCEPTION 'Attendance review required' USING ERRCODE='TF014'; END IF;
 END IF;
 result:=tnm_private.lesson_workflow_before_adjudication(p_actor,p_lesson,p_action,p_body);
 IF (p_action='review' AND p_body->>'decision'='approve') OR p_action='resolve' THEN
  -- Teaching completion precedes financial release; the latter waits for the class deadline.
  UPDATE public.lessons SET status='completed',completed_at=COALESCE(completed_at,clock_timestamp())
   WHERE id=p_lesson AND status IN ('scheduled','in_progress') AND ends_at<=clock_timestamp()
   AND EXISTS(SELECT 1 FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson AND status IN ('completion_confirmed','resolved_release','resolved_refund'));
 END IF;
 SELECT request_id INTO l FROM public.lessons WHERE id=p_lesson;
 PERFORM tnm_private.capture_class_teaching_closeout(l.request_id);
 RETURN result;
END $$;

-- Verify attendance again under the same locks as finalization, including Admin release.
CREATE OR REPLACE FUNCTION tnm_private.lesson_escrow_finalize(p_actor uuid,p_lesson uuid,p_outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record; ended timestamptz;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('release','refund') THEN RAISE EXCEPTION 'Invalid outcome' USING ERRCODE='TF001'; END IF;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user_id,p_actor) ORDER BY id FOR UPDATE;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
 ended:=tnm_private.class_teaching_ended_at(l.request_id);
 IF ended IS NULL OR clock_timestamp()<ended+interval '24 hours' THEN RETURN; END IF;
 IF p_outcome='release' AND l.format='in_person' AND NOT EXISTS(
  SELECT 1 FROM tnm_private.lesson_attendance_effective_events a JOIN tnm_private.lesson_attendance_effective_events b ON b.lesson_id=a.lesson_id
  WHERE a.lesson_id=p_lesson AND a.event_type='check_in' AND b.event_type='check_out'
   AND a.verification_result='verified' AND b.verification_result='verified' AND b.recorded_at-a.recorded_at>=l.ends_at-l.starts_at) THEN
  RAISE EXCEPTION 'Verified attendance required' USING ERRCODE='TF014'; END IF;
 IF p_outcome='release' AND (SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=p_lesson ORDER BY revision DESC LIMIT 1)='verified' THEN
  RAISE EXCEPTION 'Verified no-show requires resolution' USING ERRCODE='TF004'; END IF;
 PERFORM tnm_private.lesson_escrow_finalize_before_v3(p_actor,p_lesson,p_outcome);
END $$;

DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT DISTINCT request_id FROM public.lessons LOOP PERFORM tnm_private.capture_class_teaching_closeout(r.request_id); END LOOP;
END $$;

REVOKE ALL ON FUNCTION tnm_private.lesson_adjudication_access(uuid,uuid,text),tnm_private.lesson_attendance_adjudicate(uuid,uuid,uuid,text,jsonb),
 tnm_private.capture_class_teaching_closeout(uuid),tnm_private.capture_lesson_teaching_closeout(),tnm_private.capture_cancelled_teaching_closeout(),tnm_private.freeze_closed_class_lessons(),tnm_private.lesson_workflow(uuid,uuid,text,jsonb),
 tnm_private.lesson_escrow_finalize(uuid,uuid,text) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_adjudication_access(uuid,uuid,text),tnm_private.lesson_attendance_adjudicate(uuid,uuid,uuid,text,jsonb),
 tnm_private.lesson_workflow(uuid,uuid,text,jsonb) TO tnm_backend;

CREATE FUNCTION tnm_private.refresh_tutor_class_warnings(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_tutor uuid; v_warning record; v_total integer; v_late integer; v_no_show integer;
BEGIN
 SELECT t.user_id INTO v_tutor FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.request_id=p_request LIMIT 1;
 IF v_tutor IS NULL THEN RETURN; END IF;
 FOR v_warning IN
  WITH late AS (SELECT l.id,l.starts_at,(l.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS local_day
   FROM public.lessons l WHERE l.request_id=p_request AND EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events a
    WHERE a.lesson_id=l.id AND a.event_type='check_in' AND a.verification_result='verified' AND a.recorded_at-l.starts_at>interval '10 minutes')),
  windows AS (SELECT l.*, (SELECT count(*) FROM late p WHERE p.local_day BETWEEN l.local_day-4 AND l.local_day AND p.starts_at<=l.starts_at)::integer AS observed FROM late l)
  SELECT id,starts_at,local_day,observed FROM windows WHERE observed>=3 ORDER BY starts_at,id LIMIT 1
 LOOP
  INSERT INTO tnm_private.tutor_class_warnings(request_id,tutor_user_id,trigger_lesson_id,warning_type,window_started_at,window_ended_at,observed_count)
  VALUES(p_request,v_tutor,v_warning.id,'late_3_within_5_days',(v_warning.local_day-4)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh',v_warning.starts_at,v_warning.observed)
  ON CONFLICT(request_id,warning_type,trigger_lesson_id) DO NOTHING;
 END LOOP;
 SELECT count(*)::integer,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events a
  WHERE a.lesson_id=l.id AND a.event_type='check_in' AND a.verification_result='verified' AND a.recorded_at-l.starts_at>interval '10 minutes'))::integer
 INTO v_total,v_late FROM public.lessons l WHERE request_id=p_request;
 IF tnm_private.class_teaching_ended_at(p_request) IS NOT NULL AND v_late*10>v_total*3 THEN
  INSERT INTO tnm_private.tutor_class_warnings(request_id,tutor_user_id,trigger_lesson_id,warning_type,window_ended_at,observed_count)
  SELECT p_request,v_tutor,l.id,'late_over_30_percent',clock_timestamp(),v_late FROM public.lessons l WHERE request_id=p_request ORDER BY ends_at DESC,id DESC LIMIT 1
  ON CONFLICT(request_id,warning_type,trigger_lesson_id) DO NOTHING;
 END IF;
 SELECT count(*)::integer INTO v_no_show FROM public.lessons l JOIN LATERAL(SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=l.id ORDER BY revision DESC LIMIT 1) d ON d.decision='verified' WHERE l.request_id=p_request;
 FOR v_warning IN SELECT threshold FROM (VALUES(3),(5)) x(threshold) WHERE threshold<=v_no_show LOOP
  INSERT INTO tnm_private.tutor_class_warnings(request_id,tutor_user_id,trigger_lesson_id,warning_type,window_ended_at,observed_count)
  SELECT p_request,v_tutor,l.id,'verified_no_show_'||v_warning.threshold,clock_timestamp(),v_warning.threshold
  FROM public.lessons l JOIN LATERAL(SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=l.id ORDER BY revision DESC LIMIT 1) d ON d.decision='verified'
  WHERE l.request_id=p_request ORDER BY l.starts_at,l.id OFFSET v_warning.threshold-1 LIMIT 1
  ON CONFLICT(request_id,warning_type,trigger_lesson_id) DO NOTHING;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION tnm_private.refresh_tutor_class_warnings(uuid) FROM PUBLIC,anon,authenticated,tnm_backend;

ALTER TABLE tnm_private.tutor_class_evaluations ADD COLUMN unresolved_policy_codes text[] NOT NULL DEFAULT '{}';
CREATE FUNCTION tnm_private.tutor_class_evaluate(p_actor uuid,p_request uuid,p_persist boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_tutor uuid; v_locked_tutor uuid; v_total integer; v_early integer; v_late integer; v_points integer; v_ratings integer; v_rating_sum numeric;
 v_terminal boolean; v_revision integer; v_id uuid; v_result jsonb; v_no_show integer;v_income numeric;v_learner uuid;v_penalty numeric;
BEGIN
 IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active' AND role IN ('tutor','admin')) THEN
  RAISE EXCEPTION 'Active tutor or administrator required' USING ERRCODE='TF002'; END IF;
 SELECT t.user_id INTO v_tutor FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.request_id=p_request LIMIT 1;
 IF v_tutor IS NULL OR (v_tutor<>p_actor AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active' AND role='admin')) THEN
  RAISE EXCEPTION 'Class not found' USING ERRCODE='TF003'; END IF;
 IF p_persist AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active') THEN
  RAISE EXCEPTION 'Administrator required' USING ERRCODE='TF002'; END IF;
 v_locked_tutor:=v_tutor;
 PERFORM 1 FROM public.users WHERE id IN(p_actor,v_tutor) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.tutoring_requests WHERE id=p_request FOR UPDATE;
 SELECT t.user_id INTO v_tutor FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.request_id=p_request LIMIT 1;
 IF v_tutor IS DISTINCT FROM v_locked_tutor THEN RAISE EXCEPTION 'Class participant changed' USING ERRCODE='TF004'; END IF;
 IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active' AND (role='admin' OR (role='tutor' AND id=v_tutor AND NOT p_persist))) THEN
  RAISE EXCEPTION 'Active authorized actor required' USING ERRCODE='TF002'; END IF;
 -- All official slots remain in the denominator, including cancellations.
 WITH facts AS (
  SELECT l.*,a.recorded_at AS check_in,
   EXISTS(SELECT 1 FROM public.lesson_materials WHERE lesson_id=l.id AND uploaded_by=v_tutor AND length(storage_key)>0 AND size_bytes>0) AS material,
   EXISTS(SELECT 1 FROM public.lesson_learning_records WHERE lesson_id=l.id AND length(btrim(homework_instructions))>0) AS homework,
   (SELECT rating FROM public.lesson_reviews WHERE lesson_id=l.id AND reviewer_id=l.learner_id AND reviewee_id=v_tutor
    AND direction='learner_to_tutor' AND moderation_status='approved') AS rating
  FROM public.lessons l LEFT JOIN LATERAL (SELECT recorded_at FROM tnm_private.lesson_attendance_effective_events
   WHERE lesson_id=l.id AND event_type='check_in' AND verification_result='verified' ORDER BY recorded_at,id LIMIT 1) a ON true
  WHERE l.request_id=p_request
 )
 SELECT count(*)::integer,count(*) FILTER(WHERE check_in<starts_at)::integer,
  count(*) FILTER(WHERE check_in-starts_at>interval '10 minutes')::integer,
  COALESCE(sum(CASE WHEN material AND homework THEN 10 WHEN material OR homework THEN 5 ELSE 0 END),0)::integer,
  count(rating)::integer,sum(rating),bool_and(status IN ('completed','cancelled'))
 INTO v_total,v_early,v_late,v_points,v_ratings,v_rating_sum,v_terminal FROM facts;
 IF v_total=0 THEN RAISE EXCEPTION 'Official lessons required' USING ERRCODE='TF004'; END IF;
 SELECT min(learner_id::text)::uuid INTO v_learner FROM public.lessons WHERE request_id=p_request HAVING count(DISTINCT learner_id)=1;
 IF v_learner IS NULL THEN RAISE EXCEPTION 'Consistent course Learner required' USING ERRCODE='TF004'; END IF;
 SELECT count(*)::integer INTO v_no_show FROM public.lessons l JOIN LATERAL(SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=l.id ORDER BY revision DESC LIMIT 1) d ON d.decision='verified' WHERE l.request_id=p_request;
 -- Penalty base is teaching income actually posted to this Tutor, never gross tuition or fixture/top-up money.
 SELECT COALESCE(sum(e.amount_minor),0)::numeric INTO v_income
 FROM tnm_private.tutor_earning_lots lot JOIN public.lessons l ON l.id=lot.lesson_id
 JOIN public.ledger_transactions t ON t.id=lot.transaction_id AND t.status='posted'
 JOIN public.ledger_entries e ON e.transaction_id=t.id
 JOIN public.financial_accounts a ON a.id=e.financial_account_id
 WHERE l.request_id=p_request AND lot.tutor_user_id=v_tutor
  AND a.owner_user_id=v_tutor AND a.account_type='user_available' AND a.currency='VND';
 v_penalty:=v_income*CASE WHEN v_no_show>=5 THEN 5000 WHEN v_no_show>=3 THEN 1000 ELSE 0 END;
 IF p_persist AND (NOT v_terminal OR tnm_private.class_teaching_ended_at(p_request) IS NULL) THEN
  RAISE EXCEPTION 'Class teaching has not ended' USING ERRCODE='TF004'; END IF;
 SELECT COALESCE(max(revision),0) INTO v_revision FROM tnm_private.tutor_class_evaluations WHERE request_id=p_request;
 IF p_persist THEN
  v_revision:=v_revision+1;
  INSERT INTO tnm_private.tutor_class_evaluations(request_id,tutor_user_id,revision,total_lessons,early_lessons,late_lessons,
   verified_no_show_lessons,average_rating,materials_points,materials_max_points,friendly_badge,orderly_badge,dedicated_badge,unresolved_policy_codes)
  VALUES(p_request,v_tutor,v_revision,v_total,v_early,v_late,v_no_show,
   CASE WHEN v_ratings>0 THEN v_rating_sum/v_ratings END,v_points,v_total*10,
   COALESCE(v_ratings>0 AND v_rating_sum*2>v_ratings*17,false),v_early*5>v_total*4,v_points*10>=v_total*90,
   ARRAY['penalty_posting_and_fractional_minor_units','reward_funding_and_cycle_receipt']) RETURNING id INTO v_id;
  PERFORM tnm_private.refresh_tutor_class_warnings(p_request);
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'tutor.class.evaluate','tutoring_requests',p_request,jsonb_build_object('evaluationId',v_id,'revision',v_revision));
 END IF;
 v_result:=jsonb_build_object('requestId',p_request,'evaluationId',v_id,'revision',v_revision,'persisted',p_persist,'teachingEnded',v_terminal,
  'totalLessons',v_total,'earlyLessons',v_early,'lateLessons',v_late,'materialsPoints',v_points,'materialsMaxPoints',v_total*10,
  'averageRating',CASE WHEN v_ratings>0 THEN v_rating_sum/v_ratings END,'ratedLessons',v_ratings,'ratingSource','approved_lesson_reviews',
  'friendlyBadge',COALESCE(v_terminal AND v_ratings>0 AND v_rating_sum*2>v_ratings*17,false),
  'orderlyBadge',v_terminal AND v_early*5>v_total*4,'dedicatedBadge',v_terminal AND v_points*10>=v_total*90,
  'finalLateWarning',v_terminal AND v_late*10>v_total*3,
  -- shortcut: reward/penalty posting remains blocked until an exact funded cycle and receipt can be established.
  'verifiedNoShowLessons',v_no_show,'evaluationComplete',false,'rankEligible',NULL,'newClassAllowed',tnm_private.tutor_new_class_allowed(v_tutor),
  'rankPolicy',jsonb_build_object('contractWeeks',4,'allCoursesRequireAllBadges',true,'failureWithProgress','reset_progress','failureWithoutProgress','demote_one_tier'),
  'annualRewardPolicy',jsonb_build_object('incomePeriod','qualified_48_teaching_weeks','qualifyingWeeks',48,'rateBps',2000,'wholeCoursesOnly',true,'reviewMonthDays',jsonb_build_array('01-01','03-01','06-01','09-01')),
  'noShowPenaltyTotalRateBps',CASE WHEN v_no_show>=5 THEN 5000 WHEN v_no_show>=3 THEN 1000 ELSE 0 END,
  'noShowPenaltyBaseMinor',v_income::text,'noShowPenaltyBasis','posted_tutor_earnings',
  'noShowPenaltyBeneficiaryUserId',v_learner,
  'noShowPenaltyExactAmountMinor',CASE WHEN mod(v_penalty,10000)=0 THEN trunc(v_penalty/10000)::text END,
  'noShowPenaltyNumeratorMinor',v_penalty::text,'noShowPenaltyDenominator','10000','penaltyPosted',false,
  'accountRestrictionDeferred',NOT tnm_private.tutor_new_class_allowed(v_tutor) AND (
   EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor AND l.status NOT IN ('completed','cancelled')) OR
   EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations WHERE (beneficiary_user_id=v_tutor AND status IN ('held','disputed')) OR (owner_user_id=v_tutor AND kind='payout' AND status='pending'))),
  'ratingEvidenceComplete',v_ratings=v_total,
  'unresolvedPolicies',jsonb_build_array('penalty_posting_and_fractional_minor_units','reward_funding_and_cycle_receipt'));
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION tnm_private.tutor_class_evaluate(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_class_evaluate(uuid,uuid,boolean) TO tnm_backend;

COMMIT;
