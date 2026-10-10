
-- TutorNearMe: identity correction requests
-- Requests do not directly modify verified identity.

CREATE TABLE public.user_identity_correction_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id uuid NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    current_legal_name varchar(180),
    requested_legal_name varchar(180) NOT NULL,

    reason text NOT NULL,

    status varchar(20) NOT NULL DEFAULT 'pending',

    reviewed_by uuid
        REFERENCES public.users(id) ON DELETE RESTRICT,

    reviewed_at timestamptz,
    review_note text,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT identity_correction_status_ck
        CHECK (status IN ('pending', 'approved', 'rejected')),

    CONSTRAINT identity_correction_name_ck
        CHECK (
            length(btrim(requested_legal_name)) BETWEEN 2 AND 180
        ),

    CONSTRAINT identity_correction_reason_ck
        CHECK (
            length(btrim(reason)) BETWEEN 10 AND 2000
        ),

    CONSTRAINT identity_correction_review_ck
        CHECK (
            (
                status = 'pending'
                AND reviewed_by IS NULL
                AND reviewed_at IS NULL
            )
            OR
            (
                status IN ('approved', 'rejected')
                AND reviewed_by IS NOT NULL
                AND reviewed_at IS NOT NULL
            )
        ),

    CONSTRAINT identity_correction_review_note_ck
        CHECK (
            status <> 'rejected'
            OR length(btrim(coalesce(review_note, ''))) >= 10
        )
);

-- A user can have only one pending request.
CREATE UNIQUE INDEX identity_correction_one_pending_uq
ON public.user_identity_correction_requests(user_id)
WHERE status = 'pending';

CREATE INDEX identity_correction_admin_queue_idx
ON public.user_identity_correction_requests(
    status,
    created_at
);

CREATE INDEX identity_correction_user_history_idx
ON public.user_identity_correction_requests(
    user_id,
    created_at DESC
);

CREATE OR REPLACE FUNCTION
public.guard_identity_correction_request()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_current_name varchar(180);
    v_role varchar(20);
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT legal_name, role
        INTO v_current_name, v_role
        FROM public.users
        WHERE id = NEW.user_id;

        IF NOT FOUND OR v_role <> 'tutor' THEN
            RAISE EXCEPTION
                'Identity correction is restricted to tutors';
        END IF;

        IF NEW.status <> 'pending'
           OR NEW.reviewed_by IS NOT NULL
           OR NEW.reviewed_at IS NOT NULL THEN
            RAISE EXCEPTION
                'New correction requests must be pending';
        END IF;

        NEW.current_legal_name := v_current_name;
        NEW.requested_legal_name :=
            btrim(NEW.requested_legal_name);
        NEW.reason := btrim(NEW.reason);

        IF NEW.requested_legal_name
           IS NOT DISTINCT FROM v_current_name THEN
            RAISE EXCEPTION
                'Requested name must differ from current name';
        END IF;

        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION
            'Identity correction history cannot be deleted';
    END IF;

    -- Reviewed requests are immutable.
    IF OLD.status <> 'pending' THEN
        RAISE EXCEPTION
            'Reviewed correction requests are immutable';
    END IF;

    -- Request details cannot be changed after submission.
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.current_legal_name IS DISTINCT FROM OLD.current_legal_name
       OR NEW.requested_legal_name IS DISTINCT FROM OLD.requested_legal_name
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION
            'Submitted correction details are immutable';
    END IF;

    IF NEW.status = 'pending' THEN
        IF NEW IS DISTINCT FROM OLD THEN
            RAISE EXCEPTION
                'Pending correction requests cannot be modified';
        END IF;

        RETURN NEW;
    END IF;

    IF NEW.status NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION
            'Invalid correction status transition';
    END IF;

    SELECT role
    INTO v_role
    FROM public.users
    WHERE id = NEW.reviewed_by;

    IF v_role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION
            'Only an admin can review correction requests';
    END IF;

    NEW.reviewed_at := now();
    NEW.updated_at := now();

    RETURN NEW;
END;
$$;

CREATE TRIGGER identity_correction_guard_trg
BEFORE INSERT OR UPDATE OR DELETE
ON public.user_identity_correction_requests
FOR EACH ROW
EXECUTE FUNCTION public.guard_identity_correction_request();

-- No direct browser access to identity correction records.
ALTER TABLE public.user_identity_correction_requests
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_identity_correction_requests
FROM PUBLIC, anon, authenticated;
