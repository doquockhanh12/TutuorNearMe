BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE tnm_private.lesson_attendance_captures (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
 tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 evidence_id uuid NOT NULL UNIQUE REFERENCES tnm_private.lesson_evidence(id) ON DELETE RESTRICT,
 event_type text NOT NULL CHECK(event_type IN ('check_in','check_out')),
 nonce uuid NOT NULL DEFAULT gen_random_uuid(), intent_operation uuid NOT NULL,
 UNIQUE(tutor_user_id,intent_operation), UNIQUE(tutor_user_id,submit_operation),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '5 minutes',
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','processing','completed','expired')),
 attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),
 gps_ready boolean NOT NULL DEFAULT false, geofence_passed boolean NOT NULL DEFAULT false,
 latitude numeric(11,8),longitude numeric(12,8),accuracy_m numeric,distance_m double precision,
 original_sha256 text CHECK(original_sha256 ~ '^[a-f0-9]{64}$'),
 pixel_sha256 text CHECK(pixel_sha256 ~ '^[a-f0-9]{64}$'),
 original_size integer CHECK(original_size BETWEEN 1 AND 5242880),original_etag text,
 watermark_path text NOT NULL UNIQUE,
 recorded_at timestamptz,anomaly_flags jsonb NOT NULL DEFAULT '[]',
 submit_operation uuid,processing_lease uuid,lease_until timestamptz,
 result jsonb,cleanup_lease uuid,cleanup_lease_until timestamptz,cleanup_after timestamptz,
 cleanup_done boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
 CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
 CHECK(accuracy_m IS NULL OR accuracy_m>0),
 CHECK(jsonb_typeof(anomaly_flags)='array'),
 CHECK(state<>'completed' OR result IS NOT NULL)
);
CREATE INDEX attendance_capture_owner ON tnm_private.lesson_attendance_captures(tutor_user_id,lesson_id,created_at);
CREATE INDEX attendance_capture_cleanup ON tnm_private.lesson_attendance_captures(expires_at,cleanup_after) WHERE state<>'completed' AND NOT cleanup_done;
CREATE TABLE tnm_private.lesson_attendance_gps_attempts (
 capture_id uuid NOT NULL REFERENCES tnm_private.lesson_attendance_captures(id) ON DELETE RESTRICT,
 operation_id uuid NOT NULL,payload jsonb NOT NULL,UNIQUE(capture_id,operation_id),
 attempt_number integer NOT NULL CHECK(attempt_number BETWEEN 1 AND 3),
 outcome text NOT NULL CHECK(outcome IN ('measured','timeout','unavailable')),
 latitude numeric(11,8),longitude numeric(12,8),accuracy_m numeric,distance_m double precision,
 passed boolean NOT NULL,received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(capture_id,attempt_number),
 CHECK((outcome='measured')=(latitude IS NOT NULL AND longitude IS NOT NULL AND accuracy_m IS NOT NULL AND distance_m IS NOT NULL)),
 CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),CHECK(accuracy_m IS NULL OR accuracy_m>0)
);
CREATE TRIGGER attendance_gps_immutable BEFORE UPDATE OR DELETE ON tnm_private.lesson_attendance_gps_attempts
 FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();
ALTER TABLE tnm_private.lesson_evidence
 ADD COLUMN watermark_object_path text UNIQUE, ADD COLUMN watermark_sha256 text CHECK(watermark_sha256 ~ '^[a-f0-9]{64}$'),
 ADD COLUMN watermark_size_bytes integer CHECK(watermark_size_bytes BETWEEN 1 AND 5242880),
 ADD COLUMN original_storage_etag text,ADD COLUMN watermark_storage_etag text,
 ADD COLUMN watermark_version integer CHECK(watermark_version=1);
ALTER TABLE tnm_private.lesson_evidence ADD CONSTRAINT attendance_watermark_complete CHECK
 ((watermark_object_path IS NULL AND watermark_sha256 IS NULL AND watermark_size_bytes IS NULL AND watermark_storage_etag IS NULL AND watermark_version IS NULL)
 OR (purpose='attendance' AND status='ready' AND watermark_object_path IS NOT NULL AND watermark_sha256 IS NOT NULL AND watermark_size_bytes IS NOT NULL AND original_storage_etag IS NOT NULL AND watermark_storage_etag IS NOT NULL AND watermark_version=1));
ALTER TABLE tnm_private.lesson_attendance_events
 ADD COLUMN capture_id uuid UNIQUE REFERENCES tnm_private.lesson_attendance_captures(id) ON DELETE RESTRICT,
 ALTER COLUMN latitude DROP NOT NULL,ALTER COLUMN longitude DROP NOT NULL,ALTER COLUMN accuracy_m DROP NOT NULL;
ALTER TABLE tnm_private.lesson_attendance_captures ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.lesson_attendance_captures FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.lesson_attendance_gps_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.lesson_attendance_gps_attempts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.lesson_attendance_captures,tnm_private.lesson_attendance_gps_attempts FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

CREATE FUNCTION tnm_private.attendance_geofence(p_lat numeric,p_lon numeric,p_accuracy numeric,p_standard_lat numeric,p_standard_lon numeric) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE distance double precision;
BEGIN
 IF p_standard_lat IS NULL OR p_standard_lon IS NULL THEN RAISE EXCEPTION 'Lesson coordinates required' USING ERRCODE='AT003'; END IF;
 IF p_lat IS NULL OR p_lon IS NULL OR p_accuracy IS NULL OR NOT (p_lat BETWEEN -90 AND 90 AND p_lon BETWEEN -180 AND 180 AND p_accuracy>0 AND p_accuracy<=9999999.99)
 THEN RAISE EXCEPTION 'Invalid GPS input' USING ERRCODE='AT001'; END IF;
 distance:=6371000.0*2*asin(sqrt(least(1.0,greatest(0.0,
  power(sin(radians((p_lat-p_standard_lat)::double precision)/2),2)+cos(radians(p_lat::double precision))*cos(radians(p_standard_lat::double precision))*power(sin(radians((p_lon-p_standard_lon)::double precision)/2),2)))));
 RETURN jsonb_build_object('distanceM',distance,'passed',p_accuracy<=20 AND distance<=50 AND distance+p_accuracy<=50);
END $$;

CREATE FUNCTION tnm_private.attendance_capture_json(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('captureId',c.id,'lessonId',c.lesson_id,'evidenceId',c.evidence_id,'eventType',c.event_type,'captureNonce',c.nonce,
  'expiresAt',c.expires_at,'state',c.state,'attemptCount',c.attempt_count,'gpsReady',c.gps_ready,'geofencePassed',c.geofence_passed,
  'recordedAt',c.recorded_at,'latitude',c.latitude,'longitude',c.longitude,'accuracyM',c.accuracy_m,'distanceM',c.distance_m,
  'anomalyFlags',c.anomaly_flags,'originalKey',e.object_path,'watermarkKey',c.watermark_path,'originalSha256',c.original_sha256,
  'pixelSha256',c.pixel_sha256,'originalSize',c.original_size,'originalEtag',c.original_etag,'processingLease',c.processing_lease,'result',c.result,
  'gpsAttempts',coalesce((SELECT jsonb_agg(jsonb_build_object('attemptNumber',g.attempt_number,'outcome',g.outcome,'latitude',g.latitude,
   'longitude',g.longitude,'accuracyM',g.accuracy_m,'distanceM',g.distance_m,'passed',g.passed,'receivedAt',g.received_at) ORDER BY g.attempt_number)
   FROM tnm_private.lesson_attendance_gps_attempts g WHERE g.capture_id=c.id),'[]'))
 FROM tnm_private.lesson_attendance_captures c JOIN tnm_private.lesson_evidence e ON e.id=c.evidence_id WHERE c.id=p_id
$$;

CREATE FUNCTION tnm_private.attendance_capture_command(p_actor uuid,p_lesson uuid,p_action text,p_id uuid,p_nonce uuid,p_operation uuid,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;c tnm_private.lesson_attendance_captures;evidence uuid;g jsonb;gps_outcome text;v_lat numeric;v_lon numeric;v_accuracy numeric;
 n integer;flags jsonb;checkin record;previous_gps record;event tnm_private.lesson_attendance_events;wm_sha text;wm_size integer;wm_etag text;
BEGIN
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active')
 THEN RAISE EXCEPTION 'Tutor required' USING ERRCODE='AT002'; END IF;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 IF l.id IS NULL OR l.tutor_user_id IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='AT005'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('intent','status','inspect-evidence','gps','photo','photo-stored','prepare','complete','failed') OR jsonb_typeof(p_body) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION 'Invalid capture action' USING ERRCODE='AT001'; END IF;
 PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
 PERFORM 1 FROM public.users WHERE id IN(p_actor,l.learner_id) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.lessons WHERE id=p_lesson FOR UPDATE;
 IF p_action='inspect-evidence' THEN SELECT * INTO c FROM tnm_private.lesson_attendance_captures WHERE evidence_id=p_id AND lesson_id=p_lesson AND tutor_user_id=p_actor FOR UPDATE;
 ELSE SELECT * INTO c FROM tnm_private.lesson_attendance_captures WHERE id=p_id AND lesson_id=p_lesson AND tutor_user_id=p_actor FOR UPDATE; END IF;
 IF p_action<>'intent' AND c.id IS NULL THEN RAISE EXCEPTION 'Capture not found' USING ERRCODE='AT005'; END IF;
 IF p_action<>'intent' AND c.nonce IS DISTINCT FROM p_nonce THEN RAISE EXCEPTION 'Capture nonce invalid' USING ERRCODE='AT002'; END IF;
 IF p_action='status' THEN RETURN tnm_private.attendance_capture_json(c.id); END IF;
 IF c.state='completed' THEN
  IF p_action IN ('prepare','complete') AND c.submit_operation=p_operation THEN RETURN tnm_private.attendance_capture_json(c.id); END IF;
  RAISE EXCEPTION 'Capture completed' USING ERRCODE='AT004';
 END IF;
 IF p_action<>'intent' AND (c.state='expired' OR c.expires_at<=clock_timestamp()) THEN RAISE EXCEPTION 'Capture expired' USING ERRCODE='AT006'; END IF;
 IF l.format<>'in_person' OR l.status NOT IN ('scheduled','in_progress') OR EXISTS(SELECT 1 FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson)
 THEN RAISE EXCEPTION 'Attendance frozen' USING ERRCODE='AT004'; END IF;
 IF l.latitude IS NULL OR l.longitude IS NULL THEN RAISE EXCEPTION 'Lesson coordinates required' USING ERRCODE='AT003'; END IF;
 IF NOT tnm_private.lesson_workflow_funded(p_actor,p_lesson) THEN RAISE EXCEPTION 'Lesson funding required' USING ERRCODE='TF011'; END IF;
 IF p_action IN ('intent','gps','prepare','complete') AND (p_operation IS NULL OR substring(p_operation::text,15,1)<>'4') THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='AT001'; END IF;
 IF p_action<>'intent' AND c.event_type='check_out' AND clock_timestamp()<l.ends_at THEN RAISE EXCEPTION 'Scheduled lesson end required for check-out' USING ERRCODE='AT011'; END IF;
 IF p_action='intent' THEN
  SELECT * INTO c FROM tnm_private.lesson_attendance_captures WHERE tutor_user_id=p_actor AND intent_operation=p_operation;
  IF FOUND THEN
   IF c.lesson_id<>p_lesson OR c.event_type IS DISTINCT FROM p_body->>'eventType' THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='AT004'; END IF;
   RETURN tnm_private.attendance_capture_json(c.id);
  END IF;
  IF p_body->>'eventType' IS NULL OR p_body->>'eventType' NOT IN ('check_in','check_out') THEN RAISE EXCEPTION 'Event type required' USING ERRCODE='AT001'; END IF;
  IF p_body->>'eventType'='check_out' AND clock_timestamp()<l.ends_at THEN RAISE EXCEPTION 'Scheduled lesson end required for check-out' USING ERRCODE='AT011'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=p_lesson AND event_type=p_body->>'eventType')
   OR EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_captures WHERE lesson_id=p_lesson AND event_type=p_body->>'eventType' AND state IN ('open','processing') AND expires_at>clock_timestamp())
  THEN RAISE EXCEPTION 'Attendance already submitted or in progress' USING ERRCODE='AT004'; END IF;
  IF p_body->>'eventType'='check_out' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=p_lesson AND event_type='check_in' AND verification_result<>'rejected')
  THEN RAISE EXCEPTION 'Check-in required' USING ERRCODE='TF015'; END IF;
  IF (SELECT count(*) FROM tnm_private.lesson_evidence e WHERE e.lesson_id=p_lesson AND e.owner_user_id=p_actor
    AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_captures old WHERE old.evidence_id=e.id AND old.state<>'completed' AND old.expires_at<=clock_timestamp()))>=10
  THEN RAISE EXCEPTION 'Evidence limit' USING ERRCODE='AT004'; END IF;
  evidence:=gen_random_uuid();
  INSERT INTO tnm_private.lesson_evidence(id,lesson_id,owner_user_id,purpose,object_path) VALUES(evidence,p_lesson,p_actor,'attendance',p_lesson||'/'||evidence||'.png');
  INSERT INTO tnm_private.lesson_attendance_captures(lesson_id,tutor_user_id,evidence_id,event_type,watermark_path,intent_operation)
   VALUES(p_lesson,p_actor,evidence,p_body->>'eventType',p_lesson||'/'||gen_random_uuid()||'.watermark.png',p_operation) RETURNING * INTO c;
 ELSIF p_action='gps' THEN
  SELECT * INTO previous_gps FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=c.id AND operation_id=p_operation;
  IF FOUND THEN
   IF previous_gps.payload IS DISTINCT FROM p_body THEN RAISE EXCEPTION 'GPS operation conflict' USING ERRCODE='AT004'; END IF;
   RETURN tnm_private.attendance_capture_json(c.id);
  END IF;
  IF c.recorded_at IS NOT NULL OR c.gps_ready OR c.attempt_count>=3 THEN RAISE EXCEPTION 'GPS attempts closed' USING ERRCODE='AT004'; END IF;
  gps_outcome:=p_body->>'outcome';
  IF gps_outcome='permission_denied' THEN RAISE EXCEPTION 'Location permission required' USING ERRCODE='AT007'; END IF;
  IF gps_outcome IS NULL OR gps_outcome NOT IN ('measured','timeout','unavailable') THEN RAISE EXCEPTION 'Invalid GPS outcome' USING ERRCODE='AT001'; END IF;
  IF gps_outcome='measured' THEN
   IF jsonb_typeof(p_body->'latitude') IS DISTINCT FROM 'number' OR jsonb_typeof(p_body->'longitude') IS DISTINCT FROM 'number' OR jsonb_typeof(p_body->'accuracyM') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Numeric GPS coordinates required' USING ERRCODE='AT001'; END IF;
   v_lat:=(p_body->>'latitude')::numeric;v_lon:=(p_body->>'longitude')::numeric;v_accuracy:=(p_body->>'accuracyM')::numeric;
   g:=tnm_private.attendance_geofence(v_lat,v_lon,v_accuracy,l.latitude,l.longitude);
  ELSE
   IF p_body ? 'latitude' OR p_body ? 'longitude' OR p_body ? 'accuracyM' THEN RAISE EXCEPTION 'Unexpected GPS coordinates' USING ERRCODE='AT001'; END IF;
   g:='{"distanceM":null,"passed":false}';
  END IF;
  n:=c.attempt_count+1;
  INSERT INTO tnm_private.lesson_attendance_gps_attempts(capture_id,attempt_number,outcome,latitude,longitude,accuracy_m,distance_m,passed,operation_id,payload)
   VALUES(c.id,n,gps_outcome,v_lat,v_lon,v_accuracy,(g->>'distanceM')::double precision,(g->>'passed')::boolean,p_operation,p_body);
  UPDATE tnm_private.lesson_attendance_captures SET attempt_count=n,gps_ready=((g->>'passed')::boolean OR n=3),geofence_passed=(g->>'passed')::boolean,
   latitude=v_lat,longitude=v_lon,accuracy_m=v_accuracy,distance_m=(g->>'distanceM')::double precision WHERE id=c.id RETURNING * INTO c;
 ELSIF p_action='photo' THEN
  IF c.recorded_at IS NOT NULL THEN RAISE EXCEPTION 'Photo frozen' USING ERRCODE='AT004'; END IF;
  IF NOT coalesce(p_body->>'sha256' ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(p_body->>'pixelSha256' ~ '^[a-f0-9]{64}$',false)
   OR NOT coalesce((p_body->>'size')::integer BETWEEN 1 AND 5242880,false) THEN RAISE EXCEPTION 'Invalid original metadata' USING ERRCODE='AT001'; END IF;
  IF c.original_sha256 IS NOT NULL AND (c.original_sha256 IS DISTINCT FROM p_body->>'sha256' OR c.pixel_sha256 IS DISTINCT FROM p_body->>'pixelSha256')
   OR EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_captures a WHERE a.lesson_id=p_lesson AND a.id<>c.id AND (a.original_sha256=p_body->>'sha256' OR a.pixel_sha256=p_body->>'pixelSha256'))
   OR EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events a JOIN tnm_private.lesson_evidence e ON e.id=a.evidence_id WHERE a.lesson_id=p_lesson AND e.sha256=p_body->>'sha256')
  THEN RAISE EXCEPTION 'New camera image required' USING ERRCODE='AT008'; END IF;
  UPDATE tnm_private.lesson_attendance_captures SET original_sha256=p_body->>'sha256',pixel_sha256=p_body->>'pixelSha256',original_size=(p_body->>'size')::integer WHERE id=c.id RETURNING * INTO c;
 ELSIF p_action='photo-stored' THEN
  IF c.original_sha256 IS NULL OR c.recorded_at IS NOT NULL OR NOT coalesce(length(p_body->>'etag') BETWEEN 1 AND 200,false) OR p_body->>'etag' ~ E'[\r\n]'
  THEN RAISE EXCEPTION 'Invalid stored original' USING ERRCODE='AT004'; END IF;
  UPDATE tnm_private.lesson_attendance_captures SET original_etag=p_body->>'etag' WHERE id=c.id RETURNING * INTO c;
 ELSIF p_action='prepare' THEN
  IF p_operation IS NULL OR NOT c.gps_ready OR c.original_etag IS NULL THEN RAISE EXCEPTION 'Photo and GPS evidence required' USING ERRCODE='AT009'; END IF;
  IF c.submit_operation IS NOT NULL AND c.submit_operation<>p_operation THEN RAISE EXCEPTION 'Submission operation changed' USING ERRCODE='AT004'; END IF;
  IF c.state='processing' AND c.lease_until>clock_timestamp() THEN RAISE EXCEPTION 'Attendance processing' USING ERRCODE='AT010'; END IF;
  flags:='[]';
  IF NOT c.geofence_passed THEN flags:=flags||'"geofence_review_required"'::jsonb; END IF;
  IF c.latitude IS NULL THEN flags:=flags||'"gps_unavailable"'::jsonb; END IF;
  IF c.event_type='check_in' AND clock_timestamp()>l.ends_at THEN flags:=flags||'"check_in_after_scheduled_end"'::jsonb; END IF;
  IF c.event_type='check_out' THEN
   SELECT * INTO checkin FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=p_lesson AND event_type='check_in' AND verification_result<>'rejected' ORDER BY recorded_at DESC,id DESC LIMIT 1;
   IF checkin.id IS NULL THEN RAISE EXCEPTION 'Check-in required' USING ERRCODE='TF015'; END IF;
   IF checkin.verification_result<>'verified' THEN flags:=flags||'"check_in_unverified"'::jsonb; END IF;
   IF coalesce(c.recorded_at,clock_timestamp())-checkin.recorded_at<l.ends_at-l.starts_at THEN flags:=flags||'"insufficient_recorded_duration"'::jsonb; END IF;
  END IF;
  UPDATE tnm_private.lesson_attendance_captures SET state='processing',recorded_at=coalesce(recorded_at,clock_timestamp()),anomaly_flags=CASE WHEN recorded_at IS NULL THEN flags ELSE anomaly_flags END,
   submit_operation=p_operation,processing_lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds' WHERE id=c.id RETURNING * INTO c;
 ELSIF p_action='complete' THEN
  IF c.state<>'processing' OR c.processing_lease IS DISTINCT FROM (p_body->>'processingLease')::uuid OR c.lease_until<=clock_timestamp() OR c.submit_operation IS DISTINCT FROM p_operation THEN RAISE EXCEPTION 'Processing lease stale' USING ERRCODE='AT004'; END IF;
  wm_sha:=p_body->>'sha256';wm_size:=(p_body->>'size')::integer;wm_etag:=p_body->>'etag';
  IF NOT coalesce(wm_sha ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(wm_size BETWEEN 1 AND 5242880,false) OR NOT coalesce(length(wm_etag) BETWEEN 1 AND 200,false)
   OR wm_etag ~ E'[\r\n]' THEN RAISE EXCEPTION 'Invalid watermark metadata' USING ERRCODE='AT001'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=p_lesson AND event_type=c.event_type) THEN RAISE EXCEPTION 'Attendance already recorded' USING ERRCODE='AT004'; END IF;
  UPDATE tnm_private.lesson_evidence SET status='ready',sha256=c.original_sha256,size_bytes=c.original_size,mime_type='image/png',uploaded_at=c.recorded_at,
   watermark_object_path=c.watermark_path,watermark_sha256=wm_sha,watermark_size_bytes=wm_size,original_storage_etag=c.original_etag,watermark_storage_etag=wm_etag,watermark_version=1 WHERE id=c.evidence_id;
  INSERT INTO tnm_private.lesson_attendance_events(lesson_id,tutor_user_id,event_type,evidence_id,recorded_at,latitude,longitude,accuracy_m,distance_m,verification_result,anomaly_flags,capture_id)
   VALUES(p_lesson,p_actor,c.event_type,c.evidence_id,c.recorded_at,c.latitude,c.longitude,c.accuracy_m,c.distance_m,CASE WHEN jsonb_array_length(c.anomaly_flags)=0 THEN 'verified' ELSE 'review_required' END,c.anomaly_flags,c.id) RETURNING * INTO event;
  UPDATE tnm_private.lesson_attendance_captures SET state='completed',processing_lease=NULL,lease_until=NULL,
   result=jsonb_build_object('lessonId',p_lesson,'captureId',id,'evidenceId',evidence_id,'attendanceId',event.id,'eventType',event.event_type,'recordedAt',event.recorded_at,
    'verificationResult',event.verification_result,'status',CASE WHEN event.verification_result='review_required' THEN 'pending' ELSE 'verified' END,'distanceM',event.distance_m,'accuracyM',event.accuracy_m,'anomalyFlags',event.anomaly_flags,'watermarkVersion',1,'evidenceStatus','ready') WHERE id=c.id RETURNING * INTO c;
 ELSIF p_action='failed' THEN
  IF c.state='processing' AND c.processing_lease=(p_body->>'processingLease')::uuid THEN
   UPDATE tnm_private.lesson_attendance_captures SET state='open',processing_lease=NULL,lease_until=NULL WHERE id=c.id RETURNING * INTO c;
  END IF;
 END IF;
 IF p_action NOT IN ('status','inspect-evidence') THEN
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.attendance.capture.'||p_action,'lessons',p_lesson,
   jsonb_build_object('captureId',c.id,'eventType',c.event_type,'attemptCount',c.attempt_count));
 END IF;
 RETURN tnm_private.attendance_capture_json(c.id);
END $$;

CREATE OR REPLACE FUNCTION tnm_private.validate_lesson_attendance_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c tnm_private.lesson_attendance_captures;l record;e record;
BEGIN
 SELECT * INTO c FROM tnm_private.lesson_attendance_captures WHERE id=NEW.capture_id;
 IF c.id IS NULL OR c.state<>'processing' OR c.lesson_id IS DISTINCT FROM NEW.lesson_id OR c.tutor_user_id IS DISTINCT FROM NEW.tutor_user_id OR c.event_type IS DISTINCT FROM NEW.event_type OR c.evidence_id IS DISTINCT FROM NEW.evidence_id
  OR c.recorded_at IS DISTINCT FROM NEW.recorded_at OR NEW.latitude IS DISTINCT FROM round(c.latitude,6) OR NEW.longitude IS DISTINCT FROM round(c.longitude,6) OR NEW.accuracy_m IS DISTINCT FROM c.accuracy_m OR NEW.distance_m IS DISTINCT FROM round(c.distance_m::numeric,2) OR c.expires_at<=clock_timestamp() OR c.lease_until<=clock_timestamp()
 THEN RAISE EXCEPTION 'Valid capture session required' USING ERRCODE='AT020'; END IF;
 IF NEW.verification_result IS DISTINCT FROM (CASE WHEN jsonb_array_length(c.anomaly_flags)=0 THEN 'verified' ELSE 'review_required' END) OR NEW.anomaly_flags IS DISTINCT FROM c.anomaly_flags
 THEN RAISE EXCEPTION 'Capture verification result mismatch' USING ERRCODE='23514'; END IF;
 SELECT x.status,x.format,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=NEW.lesson_id FOR UPDATE OF x;
 IF NOT FOUND OR l.tutor_user_id IS DISTINCT FROM NEW.tutor_user_id OR l.format<>'in_person' OR l.status NOT IN ('scheduled','in_progress') THEN RAISE EXCEPTION 'Attendance lesson not eligible' USING ERRCODE='23514'; END IF;
 SELECT status,watermark_sha256,watermark_size_bytes FROM tnm_private.lesson_evidence WHERE id=NEW.evidence_id INTO e;
 IF e.status IS DISTINCT FROM 'ready' OR e.watermark_sha256 IS NULL OR e.watermark_size_bytes IS NULL THEN RAISE EXCEPTION 'Immutable watermark required' USING ERRCODE='23514'; END IF;
 IF NEW.event_type='check_out' AND c.recorded_at<(SELECT ends_at FROM public.lessons WHERE id=NEW.lesson_id) THEN RAISE EXCEPTION 'Check-out before lesson end' USING ERRCODE='AT011'; END IF;
 IF EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=NEW.lesson_id AND event_type=NEW.event_type) THEN RAISE EXCEPTION 'Attendance already recorded; use appeal' USING ERRCODE='AT004'; END IF;
 IF NEW.event_type='check_out' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=NEW.lesson_id AND event_type='check_in' AND verification_result<>'rejected') THEN RAISE EXCEPTION 'Check-in required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- Every legacy command still uses the same completion, confirmation and financial workflow.
ALTER FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RENAME TO lesson_workflow_before_camera_capture;
CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_action IN ('attendance-upload-intent','attendance') OR (p_action='record' AND EXISTS(SELECT 1 FROM tnm_private.lesson_evidence WHERE id=(p_body->>'evidenceId')::uuid AND purpose='attendance'))
 THEN RAISE EXCEPTION 'Capture session required' USING ERRCODE='AT020'; END IF;
 RETURN tnm_private.lesson_workflow_before_camera_capture(p_actor,p_lesson,p_action,p_body);
END $$;

CREATE FUNCTION tnm_private.attendance_capture_cleanup(p_action text,p_id uuid DEFAULT NULL,p_lease uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 IF p_action='claim' THEN
  WITH due AS (SELECT id FROM tnm_private.lesson_attendance_captures WHERE state<>'completed' AND NOT cleanup_done
    AND greatest(expires_at,coalesce(lease_until,expires_at))+interval '10 minutes'<=clock_timestamp()
    AND (cleanup_after IS NULL OR cleanup_after<=clock_timestamp()) AND (cleanup_lease_until IS NULL OR cleanup_lease_until<=clock_timestamp())
    ORDER BY expires_at,id LIMIT 10 FOR UPDATE SKIP LOCKED), claimed AS (
   UPDATE tnm_private.lesson_attendance_captures c SET state='expired',cleanup_lease=gen_random_uuid(),cleanup_lease_until=clock_timestamp()+interval '5 minutes'
    FROM due WHERE c.id=due.id RETURNING c.*)
   SELECT coalesce(jsonb_agg(jsonb_build_object('captureId',c.id,'lease',c.cleanup_lease,'originalKey',e.object_path,'watermarkKey',c.watermark_path)),'[]') INTO result
    FROM claimed c JOIN tnm_private.lesson_evidence e ON e.id=c.evidence_id;
 ELSIF p_action='complete' THEN
  UPDATE tnm_private.lesson_attendance_captures SET cleanup_done=true,cleanup_lease=NULL,cleanup_lease_until=NULL WHERE id=p_id AND cleanup_lease=p_lease AND cleanup_lease_until>clock_timestamp() AND state='expired';
  IF NOT FOUND THEN RAISE EXCEPTION 'Cleanup lease stale' USING ERRCODE='AT004'; END IF;
  INSERT INTO public.audit_logs(action,entity_type,entity_id,metadata) VALUES('lesson.attendance.capture.expired_cleanup','lessons',(SELECT lesson_id FROM tnm_private.lesson_attendance_captures WHERE id=p_id),jsonb_build_object('captureId',p_id));
 ELSIF p_action='failed' THEN
  UPDATE tnm_private.lesson_attendance_captures SET cleanup_lease=NULL,cleanup_lease_until=NULL,cleanup_after=clock_timestamp()+interval '1 minute' WHERE id=p_id AND cleanup_lease=p_lease;
 ELSE RAISE EXCEPTION 'Invalid cleanup command' USING ERRCODE='AT001'; END IF;
 RETURN coalesce(result,'{}');
END $$;

REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_before_camera_capture(uuid,uuid,text,jsonb),tnm_private.attendance_capture_json(uuid),tnm_private.attendance_geofence(numeric,numeric,numeric,numeric,numeric),tnm_private.validate_lesson_attendance_event() FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb),tnm_private.attendance_capture_cleanup(text,uuid,uuid),tnm_private.lesson_workflow(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb),tnm_private.attendance_capture_cleanup(text,uuid,uuid),tnm_private.lesson_workflow(uuid,uuid,text,jsonb) TO tnm_backend;
-- Extend the existing authorized Admin case without disclosing nonces, object paths or leases.
ALTER FUNCTION tnm_private.lesson_attendance_case(uuid,uuid) RENAME TO lesson_attendance_case_before_capture;
CREATE FUNCTION tnm_private.lesson_attendance_case(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 result:=tnm_private.lesson_attendance_case_before_capture(p_actor,p_lesson);
 RETURN result||jsonb_build_object('events',coalesce((SELECT jsonb_agg(item||jsonb_build_object('capture',
  (SELECT jsonb_build_object('captureId',c.id,'processingStatus',c.state,'attemptCount',c.attempt_count,
   'watermarkVersion',e.watermark_version,'originalSha256',e.sha256,'watermarkSha256',e.watermark_sha256,
   'originalSizeBytes',e.size_bytes,'watermarkSizeBytes',e.watermark_size_bytes,
   'gpsAttempts',(tnm_private.attendance_capture_json(c.id))->'gpsAttempts')
   FROM tnm_private.lesson_attendance_captures c JOIN tnm_private.lesson_evidence e ON e.id=c.evidence_id
   JOIN tnm_private.lesson_attendance_events a ON a.capture_id=c.id WHERE a.id=(item->>'id')::uuid)) ORDER BY ordinal)
  FROM jsonb_array_elements(result->'events') WITH ORDINALITY AS rows(item,ordinal)),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_attendance_case_before_capture(uuid,uuid),tnm_private.lesson_attendance_case(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_attendance_case(uuid,uuid) TO tnm_backend;

COMMIT;
