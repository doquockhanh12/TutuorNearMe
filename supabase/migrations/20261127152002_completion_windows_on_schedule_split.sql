BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.split_lesson_completion_windows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  prior tnm_private.lesson_completion_windows;
BEGIN
  IF TG_RELID = 'public.lesson_cancellations'::regclass THEN
    SELECT w.* INTO prior FROM tnm_private.lesson_completion_windows w
    JOIN public.lessons l ON l.id = w.lesson_id
    WHERE w.lesson_id = NEW.lesson_id AND l.status = 'cancelled';
  ELSE
    SELECT w.* INTO prior FROM tnm_private.lesson_completion_windows w
    JOIN public.lessons l ON l.id = w.lesson_id
    WHERE l.confirmed_schedule_slot_id = NEW.id AND w.request_id = NEW.request_id;
  END IF;
  IF NOT FOUND OR cardinality(prior.group_lesson_ids) < 2 THEN RETURN NEW; END IF;

  WITH previous_group AS (
    SELECT w.lesson_id, w.original_ordinal, l.starts_at, l.ends_at,
      s.status = 'confirmed' AND (l.status <> 'cancelled' OR NOT EXISTS (
        SELECT 1 FROM public.lesson_cancellations c WHERE c.lesson_id = l.id AND c.absence_notice_id IS NOT NULL
      )) AS active
    FROM tnm_private.lesson_completion_windows w
    JOIN public.lessons l ON l.id = w.lesson_id
    JOIN public.confirmed_schedule_slots s ON s.id = l.confirmed_schedule_slot_id
    WHERE w.request_id = prior.request_id AND w.group_lesson_ids = prior.group_lesson_ids
  ), boundaries AS (
    SELECT *, CASE WHEN active AND lag(active) OVER ordered AND starts_at = lag(ends_at) OVER ordered
      THEN 0 ELSE 1 END AS boundary
    FROM previous_group WINDOW ordered AS (ORDER BY original_ordinal)
  ), active_runs AS (
    SELECT *, sum(boundary) OVER (ORDER BY original_ordinal) AS run
    FROM boundaries
  ), runs AS (
    SELECT run, array_agg(lesson_id ORDER BY original_ordinal) AS members,
      min(starts_at) AS opens_next, max(ends_at) AS opens_at
    FROM active_runs WHERE active GROUP BY run
  ), current_groups AS (
    SELECT members, opens_at, lead(members[1]) OVER ordered AS subsequent_lesson,
      lead(opens_next) OVER ordered AS subsequent_start
    FROM runs WINDOW ordered AS (ORDER BY run)
  )
  UPDATE tnm_private.lesson_completion_windows w
  SET group_lesson_ids = c.members,
    opens_at = c.opens_at,
    deadline_at = coalesce(c.subsequent_start, CASE WHEN prior.next_lesson_id IS NULL
      THEN c.opens_at + interval '12 hours' ELSE prior.deadline_at END),
    next_lesson_id = coalesce(c.subsequent_lesson, prior.next_lesson_id),
    revision = w.revision + 1
  FROM current_groups c
  WHERE w.request_id = prior.request_id AND w.lesson_id = ANY(c.members)
    AND w.group_lesson_ids IS DISTINCT FROM c.members;
  RETURN NEW;
END $$;

CREATE TRIGGER lesson_completion_windows_on_schedule_split
AFTER UPDATE OF status ON public.confirmed_schedule_slots FOR EACH ROW
WHEN (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
EXECUTE FUNCTION tnm_private.split_lesson_completion_windows();

CREATE TRIGGER lesson_completion_windows_on_absence_split
AFTER INSERT ON public.lesson_cancellations FOR EACH ROW
WHEN (NEW.absence_notice_id IS NOT NULL)
EXECUTE FUNCTION tnm_private.split_lesson_completion_windows();
REVOKE ALL ON FUNCTION tnm_private.split_lesson_completion_windows()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
