BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.lesson_attendance_captures
  ADD COLUMN group_lesson_ids uuid[],
  ADD COLUMN group_revision integer,
  ADD CONSTRAINT attendance_capture_group_snapshot CHECK (
    (group_lesson_ids IS NULL AND group_revision IS NULL)
    OR (cardinality(group_lesson_ids) > 0 AND lesson_id = ANY(group_lesson_ids) AND group_revision IS NOT NULL AND group_revision > 0)
  );

-- Only actual boundary events are stored. A right-side group uses its own first Lesson after a split.
DO $migration$
DECLARE
  capture_definition text := pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure);
  event_definition text := pg_get_functiondef('tnm_private.validate_lesson_attendance_event()'::regprocedure);
  marker text;
BEGIN
  marker := ' n integer;flags jsonb;';
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected capture declaration'; END IF;
  capture_definition := replace(capture_definition, marker, $src$
 w tnm_private.lesson_completion_windows;
 first_lesson uuid; first_start timestamptz;
 n integer;flags jsonb;$src$);

  marker := $src$ IF l.format NOT IN ('in_person','online') OR l.status NOT IN ('scheduled','in_progress') OR EXISTS(SELECT 1 FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson)$src$;
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected capture state guard'; END IF;
  capture_definition := replace(capture_definition,marker,$src$ SELECT * INTO w FROM tnm_private.lesson_completion_windows WHERE lesson_id=p_lesson;
 first_lesson := coalesce(w.group_lesson_ids[1],p_lesson);
 SELECT starts_at INTO STRICT first_start FROM public.lessons WHERE id=first_lesson;
 IF w.lesson_id IS NOT NULL AND p_action<>'intent'
   AND (c.group_revision,c.group_lesson_ids) IS DISTINCT FROM (w.revision,w.group_lesson_ids) THEN
  RAISE EXCEPTION 'Attendance group changed; start a new capture' USING ERRCODE='AT013';
 END IF;
 IF l.format NOT IN ('in_person','online') OR l.status NOT IN ('scheduled','in_progress')
   OR (w.lesson_id IS NULL AND EXISTS(SELECT 1 FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson))
   OR EXISTS(SELECT 1 FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=p_lesson)$src$);

  marker := $src$  IF p_body->>'eventType'='check_out' AND clock_timestamp()<l.ends_at THEN$src$;
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected capture cutoff'; END IF;
  capture_definition := replace(capture_definition,marker,$src$  IF w.lesson_id IS NOT NULL AND (
    (p_body->>'eventType'='check_in' AND p_lesson<>first_lesson)
    OR (p_body->>'eventType'='check_out' AND p_lesson<>w.group_lesson_ids[cardinality(w.group_lesson_ids)])
  ) THEN RAISE EXCEPTION 'Use the current attendance group boundary' USING ERRCODE='AT013'; END IF;
  IF p_body->>'eventType'='check_out' AND clock_timestamp()<l.ends_at THEN$src$);

  marker := $src$IF c.lesson_id<>p_lesson OR c.event_type IS DISTINCT FROM p_body->>'eventType' THEN$src$;
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected attendance intent replay'; END IF;
  capture_definition := replace(capture_definition,marker,$src$IF c.lesson_id<>p_lesson OR c.event_type IS DISTINCT FROM p_body->>'eventType'
    OR (w.lesson_id IS NOT NULL AND (c.group_revision,c.group_lesson_ids) IS DISTINCT FROM (w.revision,w.group_lesson_ids)) THEN$src$);
  marker := $src$INSERT INTO tnm_private.lesson_attendance_captures(lesson_id,tutor_user_id,evidence_id,event_type,watermark_path,intent_operation)
   VALUES(p_lesson,p_actor,evidence,p_body->>'eventType',p_lesson||'/'||gen_random_uuid()||'.watermark.png',p_operation) RETURNING * INTO c;$src$;
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected capture persistence'; END IF;
  capture_definition := replace(capture_definition,marker,$src$INSERT INTO tnm_private.lesson_attendance_captures(
    lesson_id,tutor_user_id,evidence_id,event_type,watermark_path,intent_operation,group_lesson_ids,group_revision)
   VALUES(p_lesson,p_actor,evidence,p_body->>'eventType',p_lesson||'/'||gen_random_uuid()||'.watermark.png',
     p_operation,w.group_lesson_ids,w.revision) RETURNING * INTO c;$src$);

  marker := $src$WHERE lesson_id=p_lesson AND event_type='check_in' AND verification_result<>'rejected'$src$;
  IF length(capture_definition)-length(replace(capture_definition,marker,''))<>2*length(marker) THEN
    RAISE EXCEPTION 'Unexpected capture check-in lookup';
  END IF;
  capture_definition := replace(capture_definition,marker,$src$WHERE lesson_id=first_lesson AND event_type='check_in' AND verification_result<>'rejected'$src$);
  marker := 'checkin.recorded_at<l.ends_at-l.starts_at';
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected capture duration'; END IF;
  capture_definition := replace(capture_definition,marker,'checkin.recorded_at<l.ends_at-first_start');

  marker := 'AND state IN (''open'',''processing'') AND expires_at>clock_timestamp())';
  IF strpos(capture_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected existing capture guard'; END IF;
  capture_definition := replace(capture_definition,marker,$src$AND state IN ('open','processing') AND expires_at>clock_timestamp()
     AND (w.lesson_id IS NULL OR (group_revision,group_lesson_ids) IS NOT DISTINCT FROM (w.revision,w.group_lesson_ids)))$src$);

  marker := 'DECLARE c tnm_private.lesson_attendance_captures;l record;e record;';
  IF strpos(event_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected attendance event declaration'; END IF;
  event_definition := replace(event_definition,marker,marker || $src$
 w tnm_private.lesson_completion_windows;first_lesson uuid;$src$);
  marker := $src$ IF NEW.event_type='check_out' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=NEW.lesson_id AND event_type='check_in' AND verification_result<>'rejected')$src$;
  IF strpos(event_definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected checkout check-in lookup'; END IF;
  event_definition := replace(event_definition,marker,$src$ SELECT * INTO w FROM tnm_private.lesson_completion_windows WHERE lesson_id=NEW.lesson_id;
 first_lesson := coalesce(w.group_lesson_ids[1],NEW.lesson_id);
 IF w.lesson_id IS NOT NULL AND (
   (c.group_revision,c.group_lesson_ids) IS DISTINCT FROM (w.revision,w.group_lesson_ids)
   OR (NEW.event_type='check_in' AND NEW.lesson_id<>first_lesson)
   OR (NEW.event_type='check_out' AND NEW.lesson_id<>w.group_lesson_ids[cardinality(w.group_lesson_ids)])
 ) THEN RAISE EXCEPTION 'Attendance group changed; use current boundary' USING ERRCODE='AT013'; END IF;
 IF NEW.event_type='check_out' AND NOT EXISTS(SELECT 1 FROM tnm_private.lesson_attendance_effective_events WHERE lesson_id=first_lesson AND event_type='check_in' AND verification_result<>'rejected')$src$);
  EXECUTE capture_definition;
  EXECUTE event_definition;
END $migration$;

COMMIT;
