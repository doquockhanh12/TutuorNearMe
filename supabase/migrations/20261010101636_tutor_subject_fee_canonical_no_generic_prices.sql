-- TutorNearMe fee model: exactly one positive per-session price per tutor subject.
-- All relevant tables were empty at preflight (2026-10-10); no historical fee is rewritten.
-- Keep legacy profile/offering price columns for existing read-only Prisma compatibility,
-- but block future non-NULL writes so they cannot compete as a price source.

ALTER TABLE public.tutor_subjects
  RENAME COLUMN fee_override_minor TO fee_per_session_minor;

ALTER TABLE public.tutor_subjects
  DROP CONSTRAINT tutor_subjects_fee_override_minor_check;

ALTER TABLE public.tutor_subjects
  ALTER COLUMN fee_per_session_minor SET NOT NULL;

ALTER TABLE public.tutor_subjects
  ADD CONSTRAINT tutor_subjects_fee_per_session_minor_positive_ck
    CHECK (fee_per_session_minor > 0);

ALTER TABLE public.tutor_profiles
  ADD CONSTRAINT tutor_profiles_no_generic_fee_ck
    CHECK (base_fee_minor IS NULL);

ALTER TABLE public.tutor_offerings
  ADD CONSTRAINT tutor_offerings_no_independent_fee_ck
    CHECK (fee_minor IS NULL);

COMMENT ON COLUMN public.tutor_subjects.fee_per_session_minor IS
  'Canonical VND-minor-unit fee per session for this tutor and subject; fixed-price requests/lessons must snapshot agreed fee, never recalculate historical sessions.';

COMMENT ON COLUMN public.tutor_profiles.base_fee_minor IS
  'DEPRECATED compatibility column. Must remain NULL. No tutor-wide fee is permitted.';

COMMENT ON COLUMN public.tutor_offerings.fee_minor IS
  'DEPRECATED compatibility column. Must remain NULL. Offering must not override tutor_subjects fee.';
;
