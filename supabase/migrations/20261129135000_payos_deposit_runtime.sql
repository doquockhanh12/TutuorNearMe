-- Operational opt-in is owned by the database operator. Applying this migration enables no provider.
CREATE TABLE tnm_private.payos_runtime_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  project_ref text NOT NULL CHECK (project_ref ~ '^[a-z0-9]{20}$' AND project_ref <> 'gxplhjprdiomwdrmjwge'),
  deposits_enabled boolean NOT NULL DEFAULT false,
  real_class_funding_ready boolean NOT NULL DEFAULT false,
  external_payout_ready boolean NOT NULL DEFAULT false
);
ALTER TABLE tnm_private.payos_runtime_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.payos_runtime_settings FROM PUBLIC, anon, authenticated, tnm_backend;

CREATE FUNCTION tnm_private.payos_assert_deposit_runtime(p_project text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_project IS NULL OR p_project = 'gxplhjprdiomwdrmjwge'
     OR to_regclass('tnm_private.wallet_sandbox_config') IS NOT NULL OR NOT EXISTS (
       SELECT 1 FROM tnm_private.payos_runtime_settings
       WHERE singleton AND project_ref = p_project AND deposits_enabled
     ) THEN
    RAISE EXCEPTION 'payOS deposit runtime is disabled' USING ERRCODE = 'TP005';
  END IF;
END $$;

-- Existing real intents remain recoverable while admissions are stopped.
CREATE FUNCTION tnm_private.payos_assert_deposit_admission(p_project text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.payos_assert_deposit_runtime(p_project);
  PERFORM 1 FROM tnm_private.payos_runtime_settings
    WHERE singleton AND project_ref = p_project AND deposits_enabled AND real_class_funding_ready AND external_payout_ready
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Real-money wallet admissions require live funding and payout' USING ERRCODE = 'TP005';
  END IF;
END $$;

ALTER TABLE tnm_private.payos_topups
  ADD COLUMN next_lookup_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN next_checkout_at timestamptz NOT NULL DEFAULT clock_timestamp();
CREATE INDEX payos_topups_lookup_idx ON tnm_private.payos_topups(next_lookup_at, payment_intent_id);

-- Checkout expiry does not terminalize the accounting intent. A late bank transfer still needs reconciliation.
CREATE OR REPLACE FUNCTION tnm_private.payos_topup_result(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', p.id, 'provider', 'payos', 'kind', 'deposit', 'status', p.status,
    'amountMinor', p.amount_minor::text, 'currency', p.currency, 'orderCode', t.order_code::text,
    'checkoutUrl', CASE WHEN checkout.is_open THEN t.checkout_url END,
    'checkoutState', CASE WHEN NOT checkout.is_open THEN 'closed' WHEN t.checkout_url IS NULL THEN 'creating' ELSE 'available' END,
    'expiresAt', expiry.expires_at, 'providerStatus', t.provider_status, 'reviewCode', t.review_code,
    'createdAt', p.created_at, 'paidAt', p.paid_at, 'ledgerTransactionId', p.funding_transaction_id, 'sandbox', false)
  FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id = p.id
    CROSS JOIN LATERAL (SELECT date_trunc('second', coalesce(p.expires_at, p.created_at + interval '15 minutes')) AS expires_at) expiry
    CROSS JOIN LATERAL (SELECT expiry.expires_at > statement_timestamp() AND p.status IN ('created', 'pending')
      AND t.provider_status IN ('PENDING', 'PROCESSING', 'UNDERPAID') AS is_open) checkout
  WHERE p.id = p_id
$$;

CREATE FUNCTION tnm_private.payos_topup_checkout_claim(p_project text, p_actor uuid, p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.payos_assert_deposit_admission(p_project);
  PERFORM tnm_private.payos_assert_owner(p_actor, true);
  UPDATE tnm_private.payos_topups AS t
  SET next_checkout_at = clock_timestamp() + interval '45 seconds'
  FROM public.payment_intents AS p
  WHERE t.payment_intent_id = p.id AND p.id = p_id AND t.owner_user_id = p_actor
    AND p.status = 'created' AND t.checkout_url IS NULL AND t.next_checkout_at <= clock_timestamp()
    AND date_trunc('second', coalesce(p.expires_at, p.created_at + interval '15 minutes')) > clock_timestamp();
  RETURN FOUND;
END $$;

-- Also reconcile intents with missing callbacks or interrupted checkout-link creation.
CREATE FUNCTION tnm_private.payos_topup_lookup_due(p_project text, p_limit integer) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE candidate record;
BEGIN
  PERFORM tnm_private.payos_assert_deposit_runtime(p_project);
  FOR candidate IN
    SELECT t.payment_intent_id
    FROM tnm_private.payos_topups t JOIN public.payment_intents p ON p.id = t.payment_intent_id
    WHERE p.status IN ('created', 'pending') AND t.next_lookup_at <= clock_timestamp()
    ORDER BY t.next_lookup_at, t.payment_intent_id
    LIMIT least(greatest(p_limit, 1), 10) FOR UPDATE OF t SKIP LOCKED
  LOOP
    UPDATE tnm_private.payos_topups SET next_lookup_at = clock_timestamp() + interval '10 minutes'
    WHERE payment_intent_id = candidate.payment_intent_id;
    RETURN NEXT tnm_private.payos_topup_result(candidate.payment_intent_id);
  END LOOP;
END $$;

-- Record provider status independently of Ledger. Only payos_topup_post performs credit.
CREATE FUNCTION tnm_private.payos_topup_lookup_observe(
  p_project text, p_id uuid, p_order bigint, p_link text, p_status text, p_amount text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE intent public.payment_intents%ROWTYPE;
BEGIN
  PERFORM tnm_private.payos_assert_deposit_runtime(p_project);
  SELECT p.* INTO intent FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id = p.id
  WHERE p.id = p_id AND t.order_code = p_order FOR UPDATE OF p;
  IF NOT FOUND OR p_link IS NULL OR p_link !~ '^[a-fA-F0-9]{32}$'
     OR (intent.provider_reference IS NOT NULL AND intent.provider_reference <> p_link)
     OR p_amount IS DISTINCT FROM intent.amount_minor::text
     OR p_status IS NULL OR p_status NOT IN ('PENDING','PROCESSING','UNDERPAID','PAID','EXPIRED','CANCELLED','FAILED') THEN
    RAISE EXCEPTION 'payOS lookup does not match intent' USING ERRCODE = 'TP004';
  END IF;

  IF intent.status = 'created' THEN
    UPDATE public.payment_intents SET status = 'pending', provider_reference = p_link, updated_at = clock_timestamp()
    WHERE id = p_id;
  END IF;
  IF intent.status IN ('created', 'pending') THEN
    UPDATE tnm_private.payos_topups SET
      checkout_url = 'https://pay.payos.vn/web/' || p_link,
      provider_status = p_status,
      review_code = CASE WHEN p_status IN ('UNDERPAID', 'EXPIRED', 'CANCELLED', 'FAILED') THEN 'PAYMENT_AWAITING_CONFIRMATION' ELSE review_code END
    WHERE payment_intent_id = p_id AND (provider_status NOT IN ('PAID', 'EXPIRED', 'CANCELLED', 'FAILED') OR p_status = 'PAID');
  END IF;
END $$;

REVOKE ALL ON FUNCTION tnm_private.payos_assert_deposit_runtime(text),
  tnm_private.payos_assert_deposit_admission(text),
  tnm_private.payos_topup_checkout_claim(text, uuid, uuid),
  tnm_private.payos_topup_lookup_due(text, integer),
  tnm_private.payos_topup_lookup_observe(text, uuid, bigint, text, text, text)
FROM PUBLIC, anon, authenticated, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.payos_assert_deposit_runtime(text),
  tnm_private.payos_assert_deposit_admission(text),
  tnm_private.payos_topup_checkout_claim(text, uuid, uuid),
  tnm_private.payos_topup_lookup_due(text, integer),
  tnm_private.payos_topup_lookup_observe(text, uuid, bigint, text, text, text)
TO tnm_backend;
