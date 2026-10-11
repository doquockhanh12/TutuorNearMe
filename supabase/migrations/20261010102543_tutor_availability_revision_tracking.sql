-- Concurrency token for GET/PUT tutor availability; changes in availability automatically bump the version.
ALTER TABLE public.tutor_profiles
  ADD COLUMN availability_revision bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT tutor_profiles_availability_revision_nonnegative_ck CHECK (availability_revision >= 0);

CREATE OR REPLACE FUNCTION public.bump_tutor_availability_revision_v4()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF tg_op = 'UPDATE' THEN
    IF row(old.tutor_id, old.starts_at, old.ends_at, old.status,
           old.session_minutes_snapshot, old.invalidated_at, old.invalidated_reason,
           old.invalidated_by_request_id)
       IS NOT DISTINCT FROM
       row(new.tutor_id, new.starts_at, new.ends_at, new.status,
           new.session_minutes_snapshot, new.invalidated_at, new.invalidated_reason,
           new.invalidated_by_request_id) THEN
      RETURN new;
    END IF;
    IF old.tutor_id IS DISTINCT FROM new.tutor_id THEN
      UPDATE public.tutor_profiles
      SET availability_revision = availability_revision + 1
      WHERE id = old.tutor_id;
    END IF;
  END IF;

  UPDATE public.tutor_profiles
  SET availability_revision = availability_revision + 1
  WHERE id = CASE WHEN tg_op = 'DELETE' THEN old.tutor_id ELSE new.tutor_id END;

  IF tg_op = 'DELETE' THEN
    RETURN old;
  END IF;
  RETURN new;
END;
$$;

CREATE TRIGGER tutor_availability_bump_revision_v4_trg
AFTER INSERT OR UPDATE OR DELETE
ON public.tutor_availability_slots
FOR EACH ROW
EXECUTE FUNCTION public.bump_tutor_availability_revision_v4();

COMMENT ON COLUMN public.tutor_profiles.availability_revision IS
  'Monotonic revision for optimistic concurrency in tutor availability edits; bumped by availability insert/update/delete.';
;
