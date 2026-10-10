
-- TutorNearMe v4: Tutor identity correction review queue.
-- Admin approval does not automatically change verified identity.

CREATE TABLE public.user_identity_correction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id uuid NOT NULL
    REFERENCES public.users(id) ON DELETE RESTRICT,

  current_legal_name varchar(180),
  requested_legal_name varchar(180),

  current_date_of_birth date,
  requested_date_of_birth date,

  reason varchar(2000) NOT NULL,

  status varchar(20) NOT NULL DEFAULT 'pending',

  reviewed_by uuid
    REFERENCES public.users(id) ON DELETE RESTRICT,

  reviewed_at timestamptz,
  review_note text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT identity_correction_change_required_ck
    CHECK (
      requested_legal_name IS NOT NULL
      OR requested_date_of_birth IS NOT NULL
    ),

  CONSTRAINT identity_correction_name_ck
    CHECK (
      requested_legal_name IS NULL
      OR length(btrim(requested_legal_name)) BETWEEN 2 AND 180
    ),

  CONSTRAINT identity_correction_reason_ck
    CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),

  CONSTRAINT identity_correction_status_ck
    CHECK (status IN ('pending', 'approved', 'rejected')),

  CONSTRAINT identity_correction_review_ck
    CHECK (
      (
        status = 'pending'
        AND reviewed_by IS NULL
        AND reviewed_at IS NULL
        AND review_note IS NULL
      )
      OR (
        status IN ('approved', 'rejected')
        AND reviewed_by IS NOT NULL
        AND reviewed_at IS NOT NULL
      )
    ),

  CONSTRAINT identity_correction_rejection_note_ck
    CHECK (
      status <> 'rejected'
      OR length(btrim(coalesce(review_note, ''))) >= 10
    )
);

CREATE UNIQUE INDEX identity_correction_one_pending_uq
ON public.user_identity_correction_requests(user_id)
WHERE status = 'pending';

CREATE INDEX identity_correction_admin_queue_idx
ON public.user_identity_correction_requests(
  status,
  created_at,
  id
);

CREATE INDEX identity_correction_user_history_idx
ON public.user_identity_correction_requests(
  user_id,
  created_at DESC
);

CREATE FUNCTION public.guard_identity_correction_request_v4()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user record;
  v_reviewer_role varchar(20);
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION
      'Identity correction history cannot be deleted';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT role, legal_name, date_of_birth
    INTO v_user
    FROM public.users
    WHERE id = NEW.user_id
    FOR UPDATE;

    IF NOT FOUND OR v_user.role <> 'tutor' THEN
      RAISE EXCEPTION
        'Identity correction requires a tutor account';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.user_identity_documents d
      WHERE d.user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION
        'Identity document evidence is required before requesting correction';
    END IF;

    IF NEW.status <> 'pending'
       OR NEW.reviewed_by IS NOT NULL
       OR NEW.reviewed_at IS NOT NULL
       OR NEW.review_note IS NOT NULL THEN
      RAISE EXCEPTION
        'New identity correction must start pending';
    END IF;

    NEW.current_legal_name := v_user.legal_name;
    NEW.current_date_of_birth := v_user.date_of_birth;

    NEW.requested_legal_name :=
      nullif(btrim(NEW.requested_legal_name), '');

    NEW.reason := btrim(NEW.reason);

    IF NEW.requested_legal_name IS NOT NULL
       AND NEW.requested_legal_name
           IS NOT DISTINCT FROM v_user.legal_name THEN
      RAISE EXCEPTION
        'Requested name is unchanged';
    END IF;

    IF NEW.requested_date_of_birth IS NOT NULL THEN
      IF NEW.requested_date_of_birth >= current_date THEN
        RAISE EXCEPTION
          'Requested date of birth is invalid';
      END IF;

      IF NEW.requested_date_of_birth
         IS NOT DISTINCT FROM v_user.date_of_birth THEN
        RAISE EXCEPTION
          'Requested date of birth is unchanged';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION
      'Reviewed identity correction cannot be changed';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.current_legal_name
        IS DISTINCT FROM OLD.current_legal_name
     OR NEW.requested_legal_name
        IS DISTINCT FROM OLD.requested_legal_name
     OR NEW.current_date_of_birth
        IS DISTINCT FROM OLD.current_date_of_birth
     OR NEW.requested_date_of_birth
        IS DISTINCT FROM OLD.requested_date_of_birth
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION
      'Identity correction request details are immutable';
  END IF;

  IF NEW.status = 'pending' THEN
    IF NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION
        'Pending request cannot be edited';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION
      'Invalid identity correction transition';
  END IF;

  SELECT role INTO v_reviewer_role
  FROM public.users
  WHERE id = NEW.reviewed_by;

  IF v_reviewer_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION
      'Reviewer must be an admin account';
  END IF;

  NEW.reviewed_at := now();
  NEW.updated_at := now();

  RETURN NEW;
END;
$$;

CREATE TRIGGER identity_correction_guard_v4_trg
BEFORE INSERT OR UPDATE OR DELETE
ON public.user_identity_correction_requests
FOR EACH ROW
EXECUTE FUNCTION public.guard_identity_correction_request_v4();

ALTER TABLE public.user_identity_correction_requests
ENABLE ROW LEVEL SECURITY;

REVOKE ALL
ON public.user_identity_correction_requests
FROM PUBLIC, anon, authenticated;

REVOKE ALL
ON FUNCTION public.guard_identity_correction_request_v4()
FROM PUBLIC, anon, authenticated;
