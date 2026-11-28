BEGIN;
SET LOCAL lock_timeout = '5s';

-- Share the existing nonce, lease and private photo workflow. Online captures never accept GPS.
CREATE OR REPLACE FUNCTION tnm_private.attendance_capture_json(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('captureId',c.id,'lessonId',c.lesson_id,'evidenceId',c.evidence_id,'eventType',c.event_type,'captureNonce',c.nonce,
  'expiresAt',c.expires_at,'state',c.state,'attemptCount',c.attempt_count,'gpsReady',c.gps_ready,'geofencePassed',c.geofence_passed,
  'gpsRequired',l.format='in_person','recordedAt',c.recorded_at,'latitude',c.latitude,'longitude',c.longitude,'accuracyM',c.accuracy_m,'distanceM',c.distance_m,
  'anomalyFlags',c.anomaly_flags,'originalKey',e.object_path,'watermarkKey',c.watermark_path,'originalSha256',c.original_sha256,
  'pixelSha256',c.pixel_sha256,'originalSize',c.original_size,'originalEtag',c.original_etag,'processingLease',c.processing_lease,'result',c.result,
  'gpsAttempts',coalesce((SELECT jsonb_agg(jsonb_build_object('attemptNumber',g.attempt_number,'outcome',g.outcome,'latitude',g.latitude,
   'longitude',g.longitude,'accuracyM',g.accuracy_m,'distanceM',g.distance_m,'passed',g.passed,'receivedAt',g.received_at) ORDER BY g.attempt_number)
   FROM tnm_private.lesson_attendance_gps_attempts g WHERE g.capture_id=c.id),'[]'))
 FROM tnm_private.lesson_attendance_captures c JOIN tnm_private.lesson_evidence e ON e.id=c.evidence_id JOIN public.lessons l ON l.id=c.lesson_id WHERE c.id=p_id
$$;

CREATE OR REPLACE FUNCTION tnm_private.attendance_capture_command(p_actor uuid,p_lesson uuid,p_action text,p_id uuid,p_nonce uuid,p_operation uuid,p_body jsonb) RETURNS jsonb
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
 DECLARE
  locked_learner uuid := l.learner_id;
 BEGIN
  SELECT x.*,t.user_id AS tutor_user_id INTO l
  FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
  IF NOT FOUND OR l.tutor_user_id IS DISTINCT FROM p_actor OR l.learner_id IS DISTINCT FROM locked_learner
  THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='AT005'; END IF;
 END;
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
 IF l.format NOT IN ('in_person','online') OR l.status NOT IN ('scheduled','in_progress') OR EXISTS(SELECT 1 FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson)
 THEN RAISE EXCEPTION 'Attendance frozen' USING ERRCODE='AT004'; END IF;
 IF l.format='in_person' AND (l.latitude IS NULL OR l.longitude IS NULL) THEN RAISE EXCEPTION 'Lesson coordinates required' USING ERRCODE='AT003'; END IF;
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
  IF l.format='online' THEN RAISE EXCEPTION 'Online attendance does not collect GPS' USING ERRCODE='AT012'; END IF;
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
  IF p_operation IS NULL OR (l.format='in_person' AND NOT c.gps_ready) OR c.original_etag IS NULL THEN RAISE EXCEPTION 'Photo and GPS evidence required' USING ERRCODE='AT009'; END IF;
  IF c.submit_operation IS NOT NULL AND c.submit_operation<>p_operation THEN RAISE EXCEPTION 'Submission operation changed' USING ERRCODE='AT004'; END IF;
  IF c.state='processing' AND c.lease_until>clock_timestamp() THEN RAISE EXCEPTION 'Attendance processing' USING ERRCODE='AT010'; END IF;
  flags:='[]';
  IF l.format='in_person' AND NOT c.geofence_passed THEN flags:=flags||'"geofence_review_required"'::jsonb; END IF;
  IF l.format='in_person' AND c.latitude IS NULL THEN flags:=flags||'"gps_unavailable"'::jsonb; END IF;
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
 IF NOT FOUND OR l.tutor_user_id IS DISTINCT FROM NEW.tutor_user_id OR l.format NOT IN ('in_person','online') OR l.status NOT IN ('scheduled','in_progress') THEN RAISE EXCEPTION 'Attendance lesson not eligible' USING ERRCODE='23514'; END IF;
 IF l.format='online' AND (NEW.latitude IS NOT NULL OR NEW.longitude IS NOT NULL
    OR NEW.accuracy_m IS NOT NULL OR NEW.distance_m IS NOT NULL) THEN
  RAISE EXCEPTION 'Online attendance does not collect GPS' USING ERRCODE='23514';
 END IF;
 SELECT status,watermark_sha256,watermark_size_bytes FROM tnm_private.lesson_evidence WHERE id=NEW.evidence_id INTO e;
 IF e.status IS DISTINCT FROM 'ready' OR e.watermark_sha256 IS NULL OR e.watermark_size_bytes IS NULL THEN RAISE EXCEPTION 'Immutable watermark required' USING ERRCODE='23514'; END IF;
 IF NEW.event_type='check_out' AND c.recorded_at<(SELECT ends_at FROM public.lessons WHERE id=NEW.lesson_id) THEN RAISE EXCEPTION 'Check-out before lesson end' USING ERRCODE='AT011'; END IF;
 IF EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_events WHERE lesson_id=NEW.lesson_id AND event_type=NEW.event_type) THEN RAISE EXCEPTION 'Attendance already recorded; use appeal' USING ERRCODE='AT004'; END IF;
 IF NEW.event_type='check_out' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=NEW.lesson_id AND event_type='check_in' AND verification_result<>'rejected') THEN RAISE EXCEPTION 'Check-in required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

COMMIT;
