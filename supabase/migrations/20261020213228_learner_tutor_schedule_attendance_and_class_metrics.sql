BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id='lesson-evidence-private' AND public) THEN
    RAISE EXCEPTION 'Lesson evidence bucket must remain private';
  END IF;
END $$;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('lesson-evidence-private','Lesson Evidence Private',false,5242880,ARRAY['image/png'])
ON CONFLICT(id) DO NOTHING;

ALTER TABLE tnm_private.lesson_evidence DROP CONSTRAINT lesson_evidence_purpose_check;
ALTER TABLE tnm_private.lesson_evidence ADD CONSTRAINT lesson_evidence_purpose_check
  CHECK(purpose IN ('completion','response','attendance'));

ALTER TABLE public.lesson_reviews DROP CONSTRAINT lesson_reviews_rating_check;
ALTER TABLE public.lesson_reviews ADD CONSTRAINT lesson_reviews_rating_check CHECK(rating BETWEEN 1 AND 10);
ALTER TABLE tnm_private.lesson_completion_assessments DROP CONSTRAINT lesson_completion_assessments_rating_check;
ALTER TABLE tnm_private.lesson_completion_assessments ADD CONSTRAINT lesson_completion_assessments_rating_check
  CHECK(rating IS NULL OR rating BETWEEN 1 AND 10);

CREATE TABLE tnm_private.lesson_attendance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK(event_type IN ('check_in','check_out')),
  evidence_id uuid NOT NULL UNIQUE REFERENCES tnm_private.lesson_evidence(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  latitude numeric(9,6) NOT NULL CHECK(latitude BETWEEN -90 AND 90),
  longitude numeric(9,6) NOT NULL CHECK(longitude BETWEEN -180 AND 180),
  accuracy_m numeric(9,2) NOT NULL CHECK(accuracy_m > 0),
  distance_m numeric(12,2) CHECK(distance_m IS NULL OR distance_m >= 0),
  verification_result text NOT NULL CHECK(verification_result IN ('verified','review_required','rejected')),
  anomaly_flags jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(anomaly_flags)='array'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX lesson_attendance_verified_event_uq
  ON tnm_private.lesson_attendance_events(lesson_id,event_type) WHERE verification_result='verified';
CREATE INDEX lesson_attendance_lesson_history_idx
  ON tnm_private.lesson_attendance_events(lesson_id,recorded_at,id);

CREATE FUNCTION tnm_private.validate_lesson_attendance_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record; e record;
BEGIN
  SELECT x.id,x.status,x.format,t.user_id AS tutor_user_id INTO l
  FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id
  WHERE x.id=NEW.lesson_id FOR UPDATE OF x;
  IF NOT FOUND OR l.tutor_user_id IS DISTINCT FROM NEW.tutor_user_id OR l.format<>'in_person'
    OR l.status NOT IN ('scheduled','in_progress') THEN
    RAISE EXCEPTION 'Attendance lesson or tutor is not eligible' USING ERRCODE='23514';
  END IF;
  SELECT lesson_id,owner_user_id,purpose,status INTO e
  FROM tnm_private.lesson_evidence WHERE id=NEW.evidence_id;
  IF NOT FOUND OR e.lesson_id IS DISTINCT FROM NEW.lesson_id OR e.owner_user_id IS DISTINCT FROM NEW.tutor_user_id
    OR e.purpose<>'attendance' OR e.status<>'ready' THEN
    RAISE EXCEPTION 'Ready attendance evidence is required' USING ERRCODE='23514';
  END IF;
  IF NEW.event_type='check_out' AND NOT EXISTS (
    SELECT 1 FROM tnm_private.lesson_attendance_events a
    WHERE a.lesson_id=NEW.lesson_id AND a.event_type='check_in' AND a.verification_result='verified'
  ) THEN
    RAISE EXCEPTION 'Verified check-in is required before check-out' USING ERRCODE='23514';
  END IF;
  NEW.recorded_at:=clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER lesson_attendance_event_validate BEFORE INSERT ON tnm_private.lesson_attendance_events
  FOR EACH ROW EXECUTE FUNCTION tnm_private.validate_lesson_attendance_event();
CREATE TRIGGER lesson_attendance_event_immutable BEFORE UPDATE OR DELETE ON tnm_private.lesson_attendance_events
  FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();
ALTER TABLE tnm_private.lesson_attendance_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.lesson_attendance_events FROM PUBLIC,anon,authenticated,tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.validate_lesson_attendance_event() FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE TABLE tnm_private.tutor_class_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  total_lessons integer NOT NULL CHECK(total_lessons>0),
  early_lessons integer NOT NULL DEFAULT 0 CHECK(early_lessons>=0),
  late_lessons integer NOT NULL DEFAULT 0 CHECK(late_lessons>=0),
  verified_no_show_lessons integer NOT NULL DEFAULT 0 CHECK(verified_no_show_lessons>=0),
  average_rating numeric(4,2) CHECK(average_rating IS NULL OR average_rating BETWEEN 1 AND 10),
  materials_points integer NOT NULL DEFAULT 0 CHECK(materials_points>=0),
  materials_max_points integer NOT NULL CHECK(materials_max_points>0),
  friendly_badge boolean NOT NULL DEFAULT false,
  orderly_badge boolean NOT NULL DEFAULT false,
  dedicated_badge boolean NOT NULL DEFAULT false,
  evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(request_id,revision),
  CHECK(early_lessons<=total_lessons AND late_lessons<=total_lessons AND verified_no_show_lessons<=total_lessons),
  CHECK(materials_points<=materials_max_points)
);
CREATE INDEX tutor_class_evaluations_tutor_idx ON tnm_private.tutor_class_evaluations(tutor_user_id,evaluated_at DESC,id);
ALTER TABLE tnm_private.tutor_class_evaluations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_class_evaluations FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE TRIGGER tutor_class_evaluations_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_class_evaluations
  FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();

CREATE TABLE tnm_private.tutor_class_warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  trigger_lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
  warning_type text NOT NULL CHECK(warning_type IN ('late_3_within_5_days','late_over_30_percent','verified_no_show_3','verified_no_show_5')),
  window_started_at timestamptz,
  window_ended_at timestamptz NOT NULL,
  observed_count integer NOT NULL CHECK(observed_count>0),
  penalty_amount_minor bigint CHECK(penalty_amount_minor IS NULL OR penalty_amount_minor>0),
  ledger_transaction_id uuid UNIQUE REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(request_id,warning_type,trigger_lesson_id),
  CHECK((penalty_amount_minor IS NULL)=(ledger_transaction_id IS NULL))
);
CREATE INDEX tutor_class_warnings_owner_idx ON tnm_private.tutor_class_warnings(tutor_user_id,created_at DESC,id);
ALTER TABLE tnm_private.tutor_class_warnings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_class_warnings FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE TRIGGER tutor_class_warnings_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_class_warnings
  FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();

CREATE TABLE tnm_private.tutor_rank_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  rank_code text NOT NULL CHECK(rank_code IN ('standard','elite','inspiring','tutor_of_the_year')),
  event_type text NOT NULL CHECK(event_type IN ('promoted','demoted','requalified')),
  qualifying_weeks integer NOT NULL DEFAULT 0 CHECK(qualifying_weeks>=0),
  source_evaluation_id uuid REFERENCES tnm_private.tutor_class_evaluations(id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  event_key text NOT NULL UNIQUE CHECK(length(event_key) BETWEEN 1 AND 160)
);
CREATE INDEX tutor_rank_history_owner_idx ON tnm_private.tutor_rank_history(tutor_user_id,occurred_at DESC,id);
ALTER TABLE tnm_private.tutor_rank_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_rank_history FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE TRIGGER tutor_rank_history_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rank_history
  FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();

CREATE TABLE tnm_private.tutor_annual_reward_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reward_year integer NOT NULL CHECK(reward_year BETWEEN 2000 AND 2200),
  eligible_income_minor bigint NOT NULL CHECK(eligible_income_minor>0),
  reward_rate_bps integer NOT NULL DEFAULT 2000 CHECK(reward_rate_bps=2000),
  payout_transaction_id uuid UNIQUE REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tutor_user_id,reward_year)
);
ALTER TABLE tnm_private.tutor_annual_reward_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_annual_reward_entitlements FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE TRIGGER tutor_annual_reward_entitlements_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_annual_reward_entitlements
  FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();

COMMIT;
