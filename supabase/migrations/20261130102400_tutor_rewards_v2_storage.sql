BEGIN;
SET LOCAL lock_timeout = '5s';

-- The approved architecture is unpublished. No environment is enabled by this migration.
CREATE TABLE tnm_private.tutor_rewards_sandbox_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  effective_at timestamptz NOT NULL,
  legal_policy_version text NOT NULL CHECK (length(btrim(legal_policy_version)) BETWEEN 1 AND 160),
  approval_reference text NOT NULL CHECK (length(btrim(approval_reference)) BETWEEN 1 AND 256),
  budget_hundredths numeric(30,0) NOT NULL CHECK (budget_hundredths > 0),
  paused boolean NOT NULL DEFAULT false
);

CREATE TABLE tnm_private.tutor_rewards_cycles (
  id uuid PRIMARY KEY REFERENCES tnm_private.tutor_rewards_pool_reservations(cycle_id) ON DELETE RESTRICT,
  tutor_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  policy_id text NOT NULL CHECK (policy_id = 'tutor_of_the_year_reward'),
  policy_version text NOT NULL CHECK (policy_version = 'V2.0'),
  pool_id text NOT NULL CHECK (pool_id = 'tutor_of_the_year_reward'),
  legal_policy_version text NOT NULL,
  qualified_at timestamptz NOT NULL,
  next_review_at timestamptz NOT NULL CHECK (next_review_at >= qualified_at),
  rank_code text NOT NULL CHECK (rank_code IN ('standard','elite','inspiring','tutor_of_the_year')),
  rank_event_key text NOT NULL REFERENCES tnm_private.tutor_rank_history(event_key) ON DELETE RESTRICT,
  event_ids uuid[] NOT NULL CHECK (cardinality(event_ids) = 12),
  period_ids text[] NOT NULL CHECK (cardinality(period_ids) = 12),
  course_ids uuid[] NOT NULL CHECK (cardinality(course_ids) >= 12),
  ledger_refs jsonb NOT NULL CHECK (jsonb_typeof(ledger_refs) = 'array' AND jsonb_array_length(ledger_refs) = cardinality(course_ids)),
  prior_cycle_ids uuid[] NOT NULL CHECK (NOT (id = ANY(prior_cycle_ids))),
  fee_hundredths numeric(30,0) NOT NULL CHECK (fee_hundredths >= 0),
  currency char(3) NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  reward_cap_hundredths bigint NOT NULL DEFAULT 4000000000 CHECK (reward_cap_hundredths = 4000000000),
  distribution jsonb NOT NULL DEFAULT '{"standardProbabilityBps":9500,"highProbabilityBps":500,"minimumRateBps":3000,"splitRateBps":5000,"maximumRateBps":8000,"stepBps":1}',
  donation_reference_bps integer NOT NULL DEFAULT 5000 CHECK (donation_reference_bps = 5000),
  status text NOT NULL DEFAULT 'waiting_for_review' CHECK (status IN (
    'waiting_for_review','awaiting_settlement','held','reconciliation_required','payout_unknown','completed','revoked')),
  status_reason text,
  updated_at timestamptz NOT NULL,
  closed_at timestamptz,
  CHECK ((closed_at IS NOT NULL) = (status IN ('completed','revoked')))
);
CREATE UNIQUE INDEX tutor_rewards_cycles_one_open ON tnm_private.tutor_rewards_cycles(tutor_account_id,pool_id) WHERE closed_at IS NULL;
CREATE INDEX tutor_rewards_cycles_by_account ON tnm_private.tutor_rewards_cycles(tutor_account_id, qualified_at DESC, id);
CREATE INDEX tutor_rewards_cycles_review_queue ON tnm_private.tutor_rewards_cycles(next_review_at, id) WHERE closed_at IS NULL;

CREATE TABLE tnm_private.tutor_rewards_draws (
  cycle_id uuid PRIMARY KEY REFERENCES tnm_private.tutor_rewards_cycles(id) ON DELETE RESTRICT,
  origin_cycle_id uuid REFERENCES tnm_private.tutor_rewards_draws(cycle_id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL,
  policy_version text NOT NULL CHECK (policy_version = 'V2.0'),
  draw_group text NOT NULL CHECK (draw_group IN ('standard','high','zero_fee')),
  rate_bps integer,
  algorithm text NOT NULL,
  procedure_reference text NOT NULL,
  reward_hundredths numeric(30,0) NOT NULL CHECK (reward_hundredths >= 0),
  donation_hundredths numeric(30,0) NOT NULL CHECK (donation_hundredths >= 0),
  retained_hundredths numeric(30,0) NOT NULL CHECK (retained_hundredths >= 0),
  CHECK ((draw_group='zero_fee' AND rate_bps IS NULL AND reward_hundredths=0 AND donation_hundredths=0 AND retained_hundredths=0)
    OR (rate_bps IS NOT NULL AND ((draw_group='standard' AND rate_bps BETWEEN 3000 AND 4999)
      OR (draw_group='high' AND rate_bps BETWEEN 5000 AND 8000)))),
  CHECK (origin_cycle_id IS NULL OR origin_cycle_id <> cycle_id)
);

CREATE TABLE tnm_private.tutor_rewards_funding (
  cycle_id uuid PRIMARY KEY REFERENCES tnm_private.tutor_rewards_draws(cycle_id) ON DELETE RESTRICT,
  revenue_account_id uuid REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  maximum_hundredths numeric(30,0) NOT NULL CHECK (maximum_hundredths >= 0),
  reward_hundredths numeric(30,0) NOT NULL CHECK (reward_hundredths >= 0),
  donation_hundredths numeric(30,0) NOT NULL CHECK (donation_hundredths >= 0),
  reserved_at timestamptz NOT NULL,
  CHECK (reward_hundredths + donation_hundredths <= maximum_hundredths),
  CHECK (revenue_account_id IS NOT NULL OR maximum_hundredths = 0)
);

CREATE TABLE tnm_private.tutor_rewards_closeouts (
  cycle_id uuid PRIMARY KEY REFERENCES tnm_private.tutor_rewards_cycles(id) ON DELETE RESTRICT,
  resolved_at timestamptz NOT NULL,
  resolution text NOT NULL CHECK (resolution IN ('sandbox_internal_credit','zero_obligation','revoked')),
  ledger_transaction_id uuid UNIQUE REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  gross_hundredths numeric(30,0) NOT NULL CHECK (gross_hundredths >= 0),
  withholding_hundredths numeric(30,0) NOT NULL CHECK (withholding_hundredths >= 0),
  net_hundredths numeric(30,0) NOT NULL CHECK (net_hundredths >= 0),
  reason text,
  rank_event_key text REFERENCES tnm_private.tutor_rank_history(event_key) ON DELETE RESTRICT,
  decision_id uuid REFERENCES tnm_private.tutor_rewards_course_decisions(id) ON DELETE RESTRICT,
  effective_at timestamptz,
  CHECK (gross_hundredths = withholding_hundredths + net_hundredths),
  CHECK ((resolution = 'sandbox_internal_credit' AND ledger_transaction_id IS NOT NULL AND net_hundredths > 0 AND reason IS NULL)
    OR (resolution = 'zero_obligation' AND gross_hundredths = 0 AND reason IS NULL)
    OR (resolution = 'revoked' AND ledger_transaction_id IS NULL AND gross_hundredths = 0 AND reason IS NOT NULL AND effective_at IS NOT NULL
      AND ((reason='DEMOTED' AND rank_event_key IS NOT NULL) OR (reason='INELIGIBLE_CONFIRMED' AND decision_id IS NOT NULL))))
);

CREATE TABLE tnm_private.tutor_rewards_worker_sweeps (
  tutor_account_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  swept_at timestamptz NOT NULL
);

CREATE FUNCTION tnm_private.tutor_rewards_guard_cycle_snapshot()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.closed_at IS NOT NULL
     OR to_jsonb(NEW) - ARRAY['status','status_reason','updated_at','closed_at']
          IS DISTINCT FROM to_jsonb(OLD) - ARRAY['status','status_reason','updated_at','closed_at'] THEN
    RAISE EXCEPTION 'Tutor Rewards cycle snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tutor_rewards_cycle_snapshot_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_cycles
FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_rewards_guard_cycle_snapshot();
CREATE TRIGGER tutor_rewards_draw_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_draws
FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();
CREATE TRIGGER tutor_rewards_funding_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_funding
FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();
CREATE TRIGGER tutor_rewards_closeout_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_closeouts
FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();

ALTER TABLE tnm_private.tutor_rewards_sandbox_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_draws ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_funding ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_closeouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_worker_sweeps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.tutor_rewards_sandbox_policy,tnm_private.tutor_rewards_cycles,
  tnm_private.tutor_rewards_draws,tnm_private.tutor_rewards_funding,tnm_private.tutor_rewards_closeouts,
  tnm_private.tutor_rewards_worker_sweeps FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_guard_cycle_snapshot()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

COMMIT;
