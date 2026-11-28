BEGIN;
SET LOCAL lock_timeout = '5s';

-- One calendar month from the first successful withdrawal, in Vietnamese local time.
CREATE FUNCTION tnm_private.absence_window_end(opened_at timestamptz)
RETURNS timestamptz
LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  SELECT ((opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '1 month')
    AT TIME ZONE 'Asia/Ho_Chi_Minh';
$$;

CREATE TABLE tnm_private.absence_withdrawal_windows (
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('learner', 'tutor')),
  opened_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh' CHECK (timezone = 'Asia/Ho_Chi_Minh'),
  withdrawals integer NOT NULL CHECK (withdrawals BETWEEN 1 AND 3),
  PRIMARY KEY (account_id, role, opened_at),
  CHECK (isfinite(opened_at) AND ends_at = tnm_private.absence_window_end(opened_at))
);
ALTER TABLE tnm_private.absence_withdrawal_windows ENABLE ROW LEVEL SECURITY;

-- Internal to a successful notice withdrawal transaction. A rejected event or
-- replay is resolved by the calling notice mutation before it reaches this function.
CREATE FUNCTION tnm_private.count_absence_withdrawal(p_account uuid, p_role text, p_now timestamptz)
RETURNS tnm_private.absence_withdrawal_windows
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  current_window tnm_private.absence_withdrawal_windows;
BEGIN
  IF p_now IS NULL OR NOT isfinite(p_now) THEN
    RAISE EXCEPTION 'Withdrawal time required' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.users WHERE id = p_account AND role = p_role FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account role mismatch' USING ERRCODE = '42501'; END IF;
  SELECT * INTO current_window FROM tnm_private.absence_withdrawal_windows
  WHERE account_id = p_account AND role = p_role ORDER BY opened_at DESC LIMIT 1 FOR UPDATE;
  IF FOUND AND p_now < current_window.opened_at THEN
    RAISE EXCEPTION 'Withdrawal predates current window' USING ERRCODE = '40001';
  END IF;
  IF current_window.opened_at IS NULL OR p_now >= current_window.ends_at THEN
    INSERT INTO tnm_private.absence_withdrawal_windows (account_id, role, opened_at, ends_at, withdrawals)
    VALUES (p_account, p_role, p_now, tnm_private.absence_window_end(p_now), 1)
    RETURNING * INTO current_window;
  ELSE
    IF current_window.withdrawals >= 3 THEN
      RAISE EXCEPTION 'Absence withdrawal limit reached' USING ERRCODE = 'TA003';
    END IF;
    UPDATE tnm_private.absence_withdrawal_windows SET withdrawals = withdrawals + 1
    WHERE account_id = p_account AND role = p_role AND opened_at = current_window.opened_at
    RETURNING * INTO current_window;
  END IF;
  RETURN current_window;
END $$;

REVOKE ALL ON TABLE tnm_private.absence_withdrawal_windows FROM PUBLIC, anon, authenticated, tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.absence_window_end(timestamptz),
  tnm_private.count_absence_withdrawal(uuid,text,timestamptz) FROM PUBLIC, anon, authenticated, tnm_backend;
COMMIT;
