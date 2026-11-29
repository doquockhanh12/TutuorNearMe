BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.lesson_attendance_group(p_actor uuid, p_lesson uuid)
RETURNS TABLE(lesson_ids uuid[], revision text, starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH target AS (
    SELECT l.request_id, u.role
    FROM public.lessons l
    JOIN public.tutoring_requests r ON r.id = l.request_id AND r.status = 'accepted'
    JOIN public.tutor_profiles t ON t.id = l.tutor_id
    JOIN public.users u ON u.id = p_actor AND u.status = 'active'
    WHERE l.id = p_lesson AND p_actor::text = current_setting('tnm.actor_user_id', true)
      AND ((u.role = 'learner' AND l.learner_id = p_actor) OR (u.role = 'tutor' AND t.user_id = p_actor))
  ), slots AS (
    SELECT l.id, l.starts_at, l.ends_at,
      coalesce(l.status <> 'cancelled' AND s.status = 'confirmed', false) AS active
    FROM target
    JOIN public.lessons l ON l.request_id = target.request_id
    JOIN public.tutor_profiles t ON t.id = l.tutor_id
    LEFT JOIN public.confirmed_schedule_slots s ON s.id = l.confirmed_schedule_slot_id
      AND s.request_id = l.request_id AND s.learner_id = l.learner_id AND s.tutor_id = l.tutor_id
      AND s.starts_at = l.starts_at AND s.ends_at = l.ends_at
    WHERE (target.role = 'learner' AND l.learner_id = p_actor) OR (target.role = 'tutor' AND t.user_id = p_actor)
  ), boundaries AS (
    SELECT *, CASE WHEN active AND lag(active) OVER ord
      AND starts_at = lag(ends_at) OVER ord THEN 0 ELSE 1 END AS boundary
    FROM slots WINDOW ord AS (ORDER BY starts_at, id)
  ), members AS (
    SELECT *, sum(boundary) OVER (ORDER BY starts_at, id) AS group_number FROM boundaries
  )
  SELECT array_agg(m.id ORDER BY m.starts_at, m.id),
    encode(sha256(convert_to(string_agg(concat_ws('/', m.id, extract(epoch FROM m.starts_at),
      extract(epoch FROM m.ends_at)), ',' ORDER BY m.starts_at, m.id), 'UTF8')), 'hex'),
    min(m.starts_at), max(m.ends_at)
  FROM members m WHERE m.active AND m.group_number = (
    SELECT current_group.group_number FROM members current_group WHERE current_group.id = p_lesson AND current_group.active)
  HAVING count(*) >= 2
$$;

REVOKE ALL ON FUNCTION tnm_private.lesson_attendance_group(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_attendance_group(uuid, uuid) TO tnm_backend;

ALTER TABLE tnm_private.lesson_attendance_captures
  ADD COLUMN asserted_group_revision text
  CHECK (length(asserted_group_revision) = 64 AND asserted_group_revision ~ '^[0-9a-f]{64}$');

DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure);
  marker text;
BEGIN
  marker := $src$ IF w.lesson_id IS NOT NULL AND p_action<>'intent'
   AND (c.group_revision,c.group_lesson_ids) IS DISTINCT FROM (w.revision,w.group_lesson_ids) THEN$src$;
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected attendance group revision guard';
  END IF;
  definition := replace(definition, marker, $src$ IF p_action<>'intent' AND (
      (w.lesson_id IS NOT NULL AND (c.group_revision,c.group_lesson_ids) IS DISTINCT FROM (w.revision,w.group_lesson_ids))
      OR (c.asserted_group_revision IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM tnm_private.lesson_attendance_group(p_actor,p_lesson) g
        WHERE g.revision = c.asserted_group_revision))
    ) THEN$src$);

  marker := $src$ IF p_action='intent' THEN
  SELECT * INTO c FROM tnm_private.lesson_attendance_captures WHERE tutor_user_id=p_actor AND intent_operation=p_operation;$src$;
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected capture intent authorization';
  END IF;
  definition := replace(definition, marker, $src$ IF p_action='intent' THEN
  IF p_body ? 'groupRevision' AND (jsonb_typeof(p_body->'groupRevision') IS DISTINCT FROM 'string'
    OR length(p_body->>'groupRevision') <> 64
    OR p_body->>'groupRevision' !~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'Invalid attendance group revision' USING ERRCODE='AT001';
  END IF;
  SELECT * INTO c FROM tnm_private.lesson_attendance_captures WHERE tutor_user_id=p_actor AND intent_operation=p_operation;$src$);

  marker := $src$IF c.lesson_id<>p_lesson OR c.event_type IS DISTINCT FROM p_body->>'eventType'
    OR (w.lesson_id IS NOT NULL$src$;
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected capture intent replay';
  END IF;
  definition := replace(definition, marker, $src$IF c.lesson_id<>p_lesson OR c.event_type IS DISTINCT FROM p_body->>'eventType'
    OR c.asserted_group_revision IS DISTINCT FROM p_body->>'groupRevision'
    OR (w.lesson_id IS NOT NULL$src$);

  marker := $src$  IF p_body->>'eventType' IS NULL OR p_body->>'eventType' NOT IN ('check_in','check_out') THEN RAISE EXCEPTION 'Event type required' USING ERRCODE='AT001'; END IF;$src$;
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected capture intent event type';
  END IF;
  -- The RPC has locked the participants and current Lesson before reading the projection.
  definition := replace(definition, marker, marker || $src$
  IF p_body ? 'groupRevision' THEN
    DECLARE current_group record;
    BEGIN
      SELECT g.* INTO current_group FROM tnm_private.lesson_attendance_group(p_actor,p_lesson) g;
      IF NOT FOUND OR current_group.revision IS DISTINCT FROM p_body->>'groupRevision'
        OR p_lesson <> (CASE WHEN p_body->>'eventType' = 'check_in' THEN current_group.lesson_ids[1]
          ELSE current_group.lesson_ids[cardinality(current_group.lesson_ids)] END) THEN
        RAISE EXCEPTION 'Attendance group changed; use current boundary' USING ERRCODE='AT013';
      END IF;
    END;
  END IF;$src$);

  marker := $src$    lesson_id,tutor_user_id,evidence_id,event_type,watermark_path,intent_operation,group_lesson_ids,group_revision)
   VALUES(p_lesson,p_actor,evidence,p_body->>'eventType',p_lesson||'/'||gen_random_uuid()||'.watermark.png',
     p_operation,w.group_lesson_ids,w.revision) RETURNING * INTO c;$src$;
  IF length(definition) - length(replace(definition, marker, '')) <> length(marker) THEN
    RAISE EXCEPTION 'Unexpected capture group persistence';
  END IF;
  definition := replace(definition, marker, $src$    lesson_id,tutor_user_id,evidence_id,event_type,watermark_path,intent_operation,group_lesson_ids,group_revision,asserted_group_revision)
   VALUES(p_lesson,p_actor,evidence,p_body->>'eventType',p_lesson||'/'||gen_random_uuid()||'.watermark.png',
     p_operation,w.group_lesson_ids,w.revision,p_body->>'groupRevision') RETURNING * INTO c;$src$);
  EXECUTE definition;
END
$migration$;

COMMIT;
