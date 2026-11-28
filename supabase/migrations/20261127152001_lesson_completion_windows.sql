BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.lesson_completion_windows (
  lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  original_ordinal integer NOT NULL CHECK (original_ordinal >= 1),
  group_lesson_ids uuid[] NOT NULL CHECK (cardinality(group_lesson_ids) > 0 AND lesson_id = ANY(group_lesson_ids)),
  opens_at timestamptz NOT NULL,
  deadline_at timestamptz NOT NULL CHECK (deadline_at > opens_at),
  next_lesson_id uuid REFERENCES public.lessons(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  UNIQUE (request_id, original_ordinal)
);
ALTER TABLE tnm_private.lesson_completion_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.lesson_completion_windows FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.bind_lesson_completion_windows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE expected_lessons integer;
BEGIN
  SELECT f.session_count INTO expected_lessons FROM tnm_private.request_tuition_reservations f
  WHERE f.request_id = NEW.id AND f.status = 'bound';
  IF expected_lessons IS NULL OR expected_lessons < 1
    OR EXISTS (
      SELECT 1 FROM public.lessons l LEFT JOIN public.confirmed_schedule_slots s ON s.id = l.confirmed_schedule_slot_id
      WHERE l.request_id = NEW.id AND (l.status <> 'scheduled' OR l.starts_at >= l.ends_at OR
        (s.request_id, s.learner_id, s.tutor_id, s.starts_at, s.ends_at, s.status) IS DISTINCT FROM
        (l.request_id, l.learner_id, l.tutor_id, l.starts_at, l.ends_at, 'confirmed'))
    ) OR (SELECT count(*) FROM public.lessons WHERE request_id = NEW.id) <> expected_lessons THEN
    RAISE EXCEPTION 'Confirmed completion schedule is incomplete' USING ERRCODE = 'TF004';
  END IF;

  WITH original AS (
    SELECT l.id, l.starts_at, l.ends_at, row_number() OVER ordered AS ordinal,
      lag(l.ends_at) OVER ordered AS previous_end,
      lead(l.id) OVER ordered AS next_id, lead(l.starts_at) OVER ordered AS next_start
    FROM public.lessons l WHERE l.request_id = NEW.id
    WINDOW ordered AS (ORDER BY l.starts_at, l.id)
  ), runs AS (
    SELECT *, sum(CASE WHEN starts_at = previous_end THEN 0 ELSE 1 END) OVER (ORDER BY ordinal) AS run
    FROM original
  ), boundaries AS (
    SELECT *, array_agg(id) OVER whole_run AS members,
      last_value(ends_at) OVER whole_run AS group_end,
      last_value(next_id) OVER whole_run AS next_group_id,
      last_value(next_start) OVER whole_run AS next_group_start
    FROM runs WINDOW whole_run AS (PARTITION BY run ORDER BY ordinal ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
  )
  INSERT INTO tnm_private.lesson_completion_windows
    (lesson_id, request_id, original_ordinal, group_lesson_ids, opens_at, deadline_at, next_lesson_id)
  SELECT id, NEW.id, ordinal::integer, members, group_end, coalesce(next_group_start, group_end + interval '12 hours'), next_group_id
  FROM boundaries;
  RETURN NEW;
END $$;

CREATE TRIGGER lesson_completion_windows_on_bind
AFTER UPDATE OF status ON public.tutoring_requests FOR EACH ROW
WHEN (OLD.status = 'pending' AND NEW.status = 'accepted')
EXECUTE FUNCTION tnm_private.bind_lesson_completion_windows();

CREATE FUNCTION tnm_private.lesson_completion_window(p_actor uuid, p_lesson uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('opensAt', w.opens_at, 'deadlineAt', w.deadline_at,
    'groupLessonIds', w.group_lesson_ids, 'revision', w.revision)
  FROM tnm_private.lesson_completion_windows w
  WHERE w.lesson_id = p_lesson AND p_actor::text = current_setting('tnm.actor_user_id', true)
    AND tnm_private.lesson_workflow_access(p_actor, p_lesson);
$$;

REVOKE ALL ON FUNCTION tnm_private.bind_lesson_completion_windows(),
  tnm_private.lesson_completion_window(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_completion_window(uuid, uuid) TO tnm_backend;

COMMIT;
