-- TutorNearMe Database V3.0 / 03 - Finance hardening for real-money safety

begin;
set search_path = public, extensions;

-- =========================================================
-- 0. Preflight
-- =========================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'financial_accounts', 'ledger_transactions', 'ledger_entries',
    'payment_intents', 'escrows', 'bank_accounts', 'payout_requests',
    'account_restrictions', 'platform_settings'
  ] loop
    if to_regclass('public.' || t) is null then
      raise exception 'V3 finance preflight failed: missing public.%', t;
    end if;
  end loop;

  if to_regclass('public.payment_provider_events') is not null then
    raise exception 'V3 finance objects already exist; do not re-run this migration';
  end if;
end
$$;

-- =========================================================
-- 1. Financial restrictions
-- =========================================================
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.account_restrictions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%restriction_type%'
  loop
    execute format('alter table public.account_restrictions drop constraint %I', c.conname);
  end loop;
end
$$;

alter table public.account_restrictions
  add constraint account_restrictions_type_v3_ck
  check (restriction_type in (
    'full_suspension',
    'cannot_accept_classes',
    'cannot_post_classes',
    'appeal_only',
    'cannot_withdraw'
  ));

insert into public.platform_settings(key, value, description)
values (
  'finance.payout_bank_cooldown_hours',
  '24'::jsonb,
  'Minimum hours after bank-account verification before it can receive a payout.'
)
on conflict (key) do nothing;

-- =========================================================
-- 2. Double-entry ledger: prevent user available balances going negative
--    under concurrent payout/hold transactions.
-- =========================================================
create or replace function public.guard_ledger_transaction_posting()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_sum bigint;
  v_count integer;
  v_account record;
  v_posted_balance bigint;
  v_current_delta bigint;
  v_approved_by uuid;
  v_admin_role varchar(20);
begin
  if tg_op = 'DELETE' then
    if old.status in ('posted', 'voided') then
      raise exception 'Ledger transaction % in status % cannot be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'Insert ledger transaction as pending, add balanced entries, then post or void it';
    end if;
    if new.posted_at is not null then
      raise exception 'Pending ledger transaction cannot have posted_at';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.idempotency_key is distinct from old.idempotency_key
     or new.created_at is distinct from old.created_at then
    raise exception 'Ledger transaction identity fields are immutable';
  end if;

  if old.status in ('posted', 'voided') then
    if new is distinct from old then
      raise exception 'Ledger transaction % in status % is immutable', old.id, old.status;
    end if;
    return new;
  end if;

  if new.currency is distinct from old.currency
     and exists (select 1 from public.ledger_entries le where le.transaction_id = new.id) then
    raise exception 'Ledger transaction currency cannot change after entries are added';
  end if;

  if new.status = 'posted' then
    select coalesce(sum(amount_minor), 0), count(*)
    into v_sum, v_count
    from public.ledger_entries
    where transaction_id = new.id;

    if v_count < 2 then
      raise exception 'Ledger transaction % needs at least two entries before posting', new.id;
    end if;

    if v_sum <> 0 then
      raise exception 'Ledger transaction % is not balanced; sum=%', new.id, v_sum;
    end if;

    -- Lock every account touched by this transaction in deterministic order.
    perform 1
    from public.financial_accounts fa
    where fa.id in (
      select le.financial_account_id
      from public.ledger_entries le
      where le.transaction_id = new.id
    )
    order by fa.id
    for update;

    -- A user_available account may never become negative after posting.
    for v_account in
      select fa.id
      from public.financial_accounts fa
      where fa.account_type = 'user_available'
        and fa.id in (
          select le.financial_account_id
          from public.ledger_entries le
          where le.transaction_id = new.id
        )
    loop
      select coalesce(sum(le.amount_minor), 0)
      into v_posted_balance
      from public.ledger_entries le
      join public.ledger_transactions lt on lt.id = le.transaction_id
      where le.financial_account_id = v_account.id
        and lt.status = 'posted'
        and lt.id <> new.id;

      select coalesce(sum(le.amount_minor), 0)
      into v_current_delta
      from public.ledger_entries le
      where le.financial_account_id = v_account.id
        and le.transaction_id = new.id;

      if v_posted_balance + v_current_delta < 0 then
        raise exception 'Posting transaction would make user_available account % negative', v_account.id;
      end if;
    end loop;

    -- Manual adjustments require an explicit admin approval marker and reason.
    if new.transaction_type = 'manual_adjustment' then
      if nullif(btrim(new.metadata ->> 'reason'), '') is null
         or nullif(new.metadata ->> 'approved_by', '') is null then
        raise exception 'manual_adjustment requires metadata.reason and metadata.approved_by';
      end if;

      begin
        v_approved_by := (new.metadata ->> 'approved_by')::uuid;
      exception when others then
        raise exception 'manual_adjustment metadata.approved_by must be a UUID';
      end;

      select role into v_admin_role from public.users where id = v_approved_by;
      if v_admin_role is distinct from 'admin' then
        raise exception 'manual_adjustment approved_by must reference an admin user';
      end if;
    end if;

    new.posted_at := coalesce(new.posted_at, now());
  elsif new.status = 'voided' then
    new.posted_at := null;
  else
    new.posted_at := null;
  end if;

  return new;
end;
$$;

-- Existing trigger already uses this function; recreate explicitly.
drop trigger if exists ledger_transactions_guard_trg on public.ledger_transactions;
create trigger ledger_transactions_guard_trg
before insert or update or delete on public.ledger_transactions
for each row execute function public.guard_ledger_transaction_posting();

-- =========================================================
-- 3. Bank accounts: verified beneficiary data becomes immutable
-- =========================================================
alter table public.bank_accounts
  add column verified_at timestamptz,
  add column verification_method varchar(30),
  add column verified_by uuid references public.users(id) on delete set null,
  add column encryption_key_version integer,
  add column deactivated_at timestamptz,
  add column supersedes_bank_account_id uuid references public.bank_accounts(id) on delete restrict;

-- V2 did not persist key-version / reviewer metadata. Security-first migration:
-- require legacy verified beneficiary records to pass V3 verification again.
update public.bank_accounts
set verification_status = 'pending',
    verified_at = null,
    verification_method = 'v3_reverify_required'
where verification_status = 'verified';

create index bank_accounts_user_verified_idx
  on public.bank_accounts(user_id, verification_status, verified_at desc);

create or replace function public.guard_bank_account_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.verification_status = 'verified'
     and (new.verified_at is null or new.verification_method is null or new.encryption_key_version is null) then
    raise exception 'Verified bank account requires verified_at, verification_method, and encryption_key_version';
  end if;

  if new.verification_status = 'verified' and new.verification_method = 'admin' then
    if new.verified_by is null
       or not exists (select 1 from public.users u where u.id = new.verified_by and u.role = 'admin') then
      raise exception 'Admin bank verification requires verified_by admin';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.verification_status = 'verified' then
    if new.user_id is distinct from old.user_id
       or new.bank_code is distinct from old.bank_code
       or new.bank_name is distinct from old.bank_name
       or new.account_number_ciphertext is distinct from old.account_number_ciphertext
       or new.account_number_last4 is distinct from old.account_number_last4
       or new.account_holder is distinct from old.account_holder
       or new.encryption_key_version is distinct from old.encryption_key_version
       or new.verification_method is distinct from old.verification_method
       or new.verified_by is distinct from old.verified_by
       or new.verified_at is distinct from old.verified_at then
      raise exception 'Verified bank beneficiary identity is immutable; create and verify a new bank account instead';
    end if;

    if new.verification_status is distinct from old.verification_status then
      raise exception 'Verified bank account status is immutable; deactivate/supersede it instead';
    end if;
  end if;

  return new;
end;
$$;

create trigger bank_accounts_guard_v3_trg
before insert or update on public.bank_accounts
for each row execute function public.guard_bank_account_v3();

-- =========================================================
-- 4. Escrow funding must be backed by a posted ledger hold
-- =========================================================
alter table public.escrows
  add column hold_transaction_id uuid references public.ledger_transactions(id) on delete restrict;

create unique index escrows_hold_transaction_v3_uq
  on public.escrows(hold_transaction_id)
  where hold_transaction_id is not null;

-- Do not silently reinterpret already-funded legacy escrows.
do $$
begin
  if exists (
    select 1 from public.escrows
    where status <> 'pending_funding'
  ) then
    raise exception 'V3 finance requires reconciliation/backfill of already-funded legacy escrows before migration';
  end if;
end
$$;

create or replace function public.validate_escrow_hold_v3(
  p_escrow_id uuid,
  p_learner_id uuid,
  p_currency char(3),
  p_total bigint,
  p_transaction_id uuid
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tx record;
  v_user_account uuid;
  v_escrow_account uuid;
  v_user_delta bigint;
  v_escrow_delta bigint;
  v_entry_count integer;
begin
  select id into v_user_account
  from public.financial_accounts
  where owner_user_id = p_learner_id
    and account_type = 'user_available'
    and currency = p_currency;

  if not found then
    raise exception 'Learner user_available account is missing for escrow funding';
  end if;

  select id into v_escrow_account
  from public.financial_accounts
  where owner_user_id is null
    and account_type = 'escrow_liability'
    and currency = p_currency;

  if not found then
    raise exception 'Platform escrow_liability account is missing for currency %', p_currency;
  end if;

  select transaction_type, status, currency, reference_type, reference_id
  into v_tx
  from public.ledger_transactions
  where id = p_transaction_id;

  if not found
     or v_tx.transaction_type <> 'escrow_hold'
     or v_tx.status <> 'posted'
     or v_tx.currency is distinct from p_currency
     or v_tx.reference_type is distinct from 'escrow'
     or v_tx.reference_id is distinct from p_escrow_id then
    raise exception 'Escrow hold transaction must be a posted escrow_hold linked to this escrow';
  end if;

  select coalesce(sum(amount_minor), 0)
  into v_user_delta
  from public.ledger_entries
  where transaction_id = p_transaction_id
    and financial_account_id = v_user_account;

  select coalesce(sum(amount_minor), 0)
  into v_escrow_delta
  from public.ledger_entries
  where transaction_id = p_transaction_id
    and financial_account_id = v_escrow_account;

  select count(*) into v_entry_count
  from public.ledger_entries
  where transaction_id = p_transaction_id;

  if v_entry_count <> 2
     or v_user_delta <> -p_total
     or v_escrow_delta <> p_total then
    raise exception 'escrow_hold must debit learner user_available and credit escrow_liability by total_amount_minor';
  end if;
end;
$$;

create or replace function public.guard_escrow_state_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status in ('settled', 'refunded', 'cancelled') and new is distinct from old then
      raise exception 'Terminal escrow status % is immutable', old.status;
    end if;

    if new.id is distinct from old.id
       or new.learner_id is distinct from old.learner_id
       or new.tutor_id is distinct from old.tutor_id
       or new.request_id is distinct from old.request_id
       or new.offer_id is distinct from old.offer_id
       or new.class_post_id is distinct from old.class_post_id
       or new.total_amount_minor is distinct from old.total_amount_minor
       or new.currency is distinct from old.currency
       or new.platform_fee_bps is distinct from old.platform_fee_bps
       or new.hold_transaction_id is distinct from old.hold_transaction_id then
      if old.status <> 'pending_funding' then
        raise exception 'Funded escrow financial identity is immutable';
      end if;
    end if;

    if new.status is distinct from old.status then
      if old.status = 'pending_funding' and new.status not in ('held', 'cancelled') then
        raise exception 'Invalid escrow transition % -> %', old.status, new.status;
      elsif old.status = 'held' and new.status not in ('partially_settled', 'settled', 'refunded') then
        raise exception 'Invalid escrow transition % -> %', old.status, new.status;
      elsif old.status = 'partially_settled' and new.status not in ('settled', 'refunded') then
        raise exception 'Invalid escrow transition % -> %', old.status, new.status;
      end if;
    end if;
  end if;

  if new.status in ('held', 'partially_settled', 'settled', 'refunded') then
    if new.hold_transaction_id is null then
      raise exception 'Funded escrow requires hold_transaction_id';
    end if;

    perform public.validate_escrow_hold_v3(
      new.id,
      new.learner_id,
      new.currency,
      new.total_amount_minor,
      new.hold_transaction_id
    );
  end if;

  return new;
end;
$$;

create trigger escrows_state_v3_trg
before insert or update on public.escrows
for each row execute function public.guard_escrow_state_v3();

-- =========================================================
-- 5. Payment provider event idempotency / replay protection
-- =========================================================
create table public.payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider varchar(40) not null,
  event_id varchar(200) not null,
  event_type varchar(80) not null,
  provider_reference text,
  payment_intent_id uuid references public.payment_intents(id) on delete restrict,
  payload_hash char(64) not null,
  signature_verified boolean not null default false,
  processing_status varchar(20) not null default 'received'
    check (processing_status in ('received', 'processed', 'ignored', 'failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_code varchar(80),
  created_at timestamptz not null default now(),
  unique (provider, event_id),
  check (
    (processing_status = 'processed' and processed_at is not null)
    or processing_status <> 'processed'
  )
);

create index payment_provider_events_intent_idx
  on public.payment_provider_events(payment_intent_id, received_at desc);

create index payment_provider_events_reference_idx
  on public.payment_provider_events(provider, provider_reference)
  where provider_reference is not null;

create or replace function public.guard_payment_provider_event_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if new.provider is distinct from old.provider
       or new.event_id is distinct from old.event_id
       or new.event_type is distinct from old.event_type
       or new.provider_reference is distinct from old.provider_reference
       or new.payment_intent_id is distinct from old.payment_intent_id
       or new.payload_hash is distinct from old.payload_hash
       or new.received_at is distinct from old.received_at
       or new.created_at is distinct from old.created_at then
      raise exception 'Payment provider event identity/payload is immutable';
    end if;

    if old.processing_status in ('processed', 'ignored') and new is distinct from old then
      raise exception 'Processed/ignored payment provider event is immutable';
    end if;
  end if;

  if new.processing_status = 'processed' and new.signature_verified = false then
    raise exception 'Payment provider event cannot be processed before signature verification';
  end if;

  return new;
end;
$$;

create trigger payment_provider_events_guard_v3_trg
before insert or update on public.payment_provider_events
for each row execute function public.guard_payment_provider_event_v3();

alter table public.payment_provider_events enable row level security;

-- =========================================================
-- 6. Payment intent state machine + internal ledger linkage
-- =========================================================
-- Link successful payment records to an internal posted ledger transaction.
alter table public.payment_intents
  add column escrow_id uuid references public.escrows(id) on delete restrict,
  add column funding_transaction_id uuid references public.ledger_transactions(id) on delete restrict,
  add column verified_success_event_id uuid references public.payment_provider_events(id) on delete restrict,
  add column refund_transaction_id uuid references public.ledger_transactions(id) on delete restrict,
  add column refunded_at timestamptz;

create unique index payment_intents_funding_transaction_uq
  on public.payment_intents(funding_transaction_id)
  where funding_transaction_id is not null;

create unique index payment_intents_refund_transaction_uq
  on public.payment_intents(refund_transaction_id)
  where refund_transaction_id is not null;

create or replace function public.validate_payment_deposit_leg_v3(
  p_payment_intent_id uuid,
  p_user_id uuid,
  p_currency char(3),
  p_amount bigint,
  p_transaction_id uuid
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tx record;
  v_user_account uuid;
  v_clearing_account uuid;
  v_user_delta bigint;
  v_clearing_delta bigint;
  v_entry_count integer;
begin
  select id into v_user_account
  from public.financial_accounts
  where owner_user_id = p_user_id
    and account_type = 'user_available'
    and currency = p_currency;

  if not found then
    raise exception 'Payment user_available account is missing';
  end if;

  select id into v_clearing_account
  from public.financial_accounts
  where owner_user_id is null
    and account_type = 'payment_clearing'
    and currency = p_currency;

  if not found then
    raise exception 'Platform payment_clearing account is missing for currency %', p_currency;
  end if;

  select transaction_type, status, currency, reference_type, reference_id
  into v_tx
  from public.ledger_transactions
  where id = p_transaction_id;

  if not found
     or v_tx.transaction_type <> 'deposit'
     or v_tx.status <> 'posted'
     or v_tx.currency is distinct from p_currency
     or v_tx.reference_type is distinct from 'payment_intent'
     or v_tx.reference_id is distinct from p_payment_intent_id then
    raise exception 'Payment funding transaction must be a posted deposit linked to this payment_intent';
  end if;

  select coalesce(sum(amount_minor), 0)
  into v_user_delta
  from public.ledger_entries
  where transaction_id = p_transaction_id
    and financial_account_id = v_user_account;

  select coalesce(sum(amount_minor), 0)
  into v_clearing_delta
  from public.ledger_entries
  where transaction_id = p_transaction_id
    and financial_account_id = v_clearing_account;

  select count(*) into v_entry_count
  from public.ledger_entries
  where transaction_id = p_transaction_id;

  if v_entry_count <> 2
     or v_user_delta <> p_amount
     or v_clearing_delta <> -p_amount then
    raise exception 'deposit must credit user_available and debit payment_clearing by payment amount';
  end if;
end;
$$;

create or replace function public.validate_payment_intent_finance_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tx record;
begin
  if tg_op = 'INSERT' and new.status <> 'created' then
    raise exception 'Payment intent must be inserted in created status';
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if old.status = 'created' and new.status not in ('pending', 'failed', 'expired') then
      raise exception 'Invalid payment transition % -> %', old.status, new.status;
    elsif old.status = 'pending' and new.status not in ('succeeded', 'failed', 'expired') then
      raise exception 'Invalid payment transition % -> %', old.status, new.status;
    elsif old.status = 'succeeded' and new.status <> 'refunded' then
      raise exception 'Invalid payment transition % -> %', old.status, new.status;
    elsif old.status in ('failed', 'expired', 'refunded') then
      raise exception 'Terminal payment status % is immutable', old.status;
    end if;
  end if;

  if new.status = 'succeeded' then
    if new.paid_at is null
       or new.provider_reference is null
       or new.funding_transaction_id is null
       or new.verified_success_event_id is null then
      raise exception 'Succeeded payment requires paid_at, provider_reference, funding transaction, and verified provider event';
    end if;

    if not exists (
      select 1 from public.payment_provider_events e
      where e.id = new.verified_success_event_id
        and e.payment_intent_id = new.id
        and e.provider = new.provider
        and e.provider_reference = new.provider_reference
        and e.signature_verified = true
        and e.processing_status = 'processed'
        and e.processed_at is not null
    ) then
      raise exception 'Payment success requires a processed signature-verified provider event linked to this exact payment intent';
    end if;

    perform public.validate_payment_deposit_leg_v3(
      new.id,
      new.user_id,
      new.currency,
      new.amount_minor,
      new.funding_transaction_id
    );
  end if;

  if new.status = 'refunded' then
    if new.refunded_at is null or new.refund_transaction_id is null then
      raise exception 'Refunded payment requires refunded_at and refund_transaction_id';
    end if;

    select transaction_type, status, currency, reference_type, reference_id
    into v_tx
    from public.ledger_transactions
    where id = new.refund_transaction_id;

    if not found
       or v_tx.transaction_type <> 'refund'
       or v_tx.status <> 'posted'
       or v_tx.currency is distinct from new.currency
       or v_tx.reference_type is distinct from 'payment_intent'
       or v_tx.reference_id is distinct from new.id then
      raise exception 'Payment refund transaction must be a posted refund linked to this payment_intent';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.status in ('succeeded', 'refunded') then
    if new.amount_minor is distinct from old.amount_minor
       or new.currency is distinct from old.currency
       or new.user_id is distinct from old.user_id
       or new.provider is distinct from old.provider
       or new.provider_reference is distinct from old.provider_reference
       or new.funding_transaction_id is distinct from old.funding_transaction_id
       or new.verified_success_event_id is distinct from old.verified_success_event_id
       or (old.status = 'refunded' and new.refund_transaction_id is distinct from old.refund_transaction_id) then
      raise exception 'Settled payment financial identity is immutable';
    end if;
  end if;

  return new;
end;
$$;

create trigger payment_intents_finance_v3_trg
before insert or update on public.payment_intents
for each row execute function public.validate_payment_intent_finance_v3();

-- =========================================================
-- 7. Payout hardening
-- =========================================================
alter table public.payout_requests
  add column reversal_transaction_id uuid references public.ledger_transactions(id) on delete restrict,
  add column bank_code_snapshot varchar(30),
  add column bank_name_snapshot varchar(160),
  add column account_number_last4_snapshot varchar(8),
  add column account_holder_snapshot varchar(200),
  add column bank_verified_at_snapshot timestamptz;

create unique index payout_requests_provider_reference_v3_uq
  on public.payout_requests(provider_reference)
  where provider_reference is not null;

create unique index payout_requests_hold_transaction_v3_uq
  on public.payout_requests(hold_transaction_id)
  where hold_transaction_id is not null;

create unique index payout_requests_payout_transaction_v3_uq
  on public.payout_requests(payout_transaction_id)
  where payout_transaction_id is not null;

create unique index payout_requests_reversal_transaction_v3_uq
  on public.payout_requests(reversal_transaction_id)
  where reversal_transaction_id is not null;

-- Do not migrate a live in-flight payout queue into stricter semantics implicitly.
do $$
begin
  if exists (
    select 1 from public.payout_requests
    where status in ('pending', 'approved', 'processing')
  ) then
    raise exception 'V3 finance requires draining/resolving all in-flight payout requests before migration';
  end if;
end
$$;

create or replace function public.validate_payout_ledger_leg_v3(
  p_transaction_id uuid,
  p_expected_type varchar,
  p_request_id uuid,
  p_currency char(3),
  p_user_account_id uuid,
  p_payout_pending_account_id uuid,
  p_amount bigint,
  p_mode varchar
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tx record;
  v_user_delta bigint;
  v_pending_delta bigint;
  v_entry_count integer;
begin
  select transaction_type, status, currency, reference_type, reference_id
  into v_tx
  from public.ledger_transactions
  where id = p_transaction_id;

  if not found
     or v_tx.transaction_type is distinct from p_expected_type
     or v_tx.status <> 'posted'
     or v_tx.currency is distinct from p_currency
     or v_tx.reference_type is distinct from 'payout_request'
     or v_tx.reference_id is distinct from p_request_id then
    raise exception 'Payout ledger transaction is not a valid posted % leg', p_expected_type;
  end if;

  select coalesce(sum(amount_minor), 0)
  into v_user_delta
  from public.ledger_entries
  where transaction_id = p_transaction_id
    and financial_account_id = p_user_account_id;

  select coalesce(sum(amount_minor), 0)
  into v_pending_delta
  from public.ledger_entries
  where transaction_id = p_transaction_id
    and financial_account_id = p_payout_pending_account_id;

  select count(*) into v_entry_count
  from public.ledger_entries
  where transaction_id = p_transaction_id;

  if v_entry_count <> 2 then
    raise exception 'Payout ledger leg must contain exactly two entries';
  end if;

  if p_mode = 'hold' then
    if v_user_delta <> -p_amount or v_pending_delta <> p_amount then
      raise exception 'payout_hold must debit user_available and credit payout_pending by payout amount';
    end if;
  elsif p_mode = 'pay' then
    if v_pending_delta <> -p_amount then
      raise exception 'payout transaction must debit payout_pending by payout amount';
    end if;
  elsif p_mode = 'reverse' then
    if v_user_delta <> p_amount or v_pending_delta <> -p_amount then
      raise exception 'payout_reversal must credit user_available and debit payout_pending by payout amount';
    end if;
  else
    raise exception 'Unknown payout ledger validation mode %', p_mode;
  end if;
end;
$$;

create or replace function public.guard_payout_request_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_bank record;
  v_identity_status varchar(20);
  v_user_account record;
  v_pending_account uuid;
  v_cooldown_hours integer;
begin
  select
    ba.user_id,
    ba.bank_code,
    ba.bank_name,
    ba.account_number_last4,
    ba.account_holder,
    ba.verification_status,
    ba.verified_at,
    ba.deactivated_at
  into v_bank
  from public.bank_accounts ba
  where ba.id = new.bank_account_id;

  if not found or v_bank.user_id is distinct from new.tutor_id then
    raise exception 'Payout bank account must belong to tutor';
  end if;

  select id, status
  into v_user_account
  from public.financial_accounts
  where owner_user_id = new.tutor_id
    and account_type = 'user_available'
    and currency = new.currency;

  if not found then
    raise exception 'Missing user_available financial account for payout tutor/currency';
  end if;

  select id
  into v_pending_account
  from public.financial_accounts
  where owner_user_id is null
    and account_type = 'payout_pending'
    and currency = new.currency;

  if not found then
    raise exception 'Missing platform payout_pending account for currency %', new.currency;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'Payout request must be inserted in pending status';
    end if;

    if v_bank.verification_status <> 'verified'
       or v_bank.verified_at is null
       or v_bank.deactivated_at is not null then
      raise exception 'Payout requires an active verified bank account';
    end if;

    select identity_verification_status
    into v_identity_status
    from public.users
    where id = new.tutor_id;

    if v_identity_status is distinct from 'verified' or not exists (
      select 1 from public.user_identity_documents d
      join public.users u on u.id = d.user_id
      where d.user_id = new.tutor_id
        and d.verification_status = 'verified'
        and d.verified_at is not null
        and d.extracted_legal_name is not distinct from u.legal_name
        and d.extracted_date_of_birth is not distinct from u.date_of_birth
    ) then
      raise exception 'Payout requires a current verified tutor identity document matching legal identity';
    end if;

    if exists (
      select 1
      from public.account_restrictions ar
      where ar.user_id = new.tutor_id
        and ar.restriction_type in ('full_suspension', 'cannot_withdraw')
        and ar.lifted_at is null
        and ar.starts_at <= now()
        and (ar.ends_at is null or ar.ends_at > now())
    ) then
      raise exception 'Payout is blocked by an active account restriction';
    end if;

    if v_user_account.status <> 'active' then
      raise exception 'Payout requires an active user_available financial account';
    end if;

    select coalesce((value::text)::integer, 24)
    into v_cooldown_hours
    from public.platform_settings
    where key = 'finance.payout_bank_cooldown_hours';

    v_cooldown_hours := coalesce(v_cooldown_hours, 24);

    if new.requested_at < v_bank.verified_at + make_interval(hours => v_cooldown_hours) then
      raise exception 'Bank account is still inside the post-verification payout cooldown';
    end if;

    if new.hold_transaction_id is null then
      raise exception 'Payout request requires a posted payout_hold transaction';
    end if;

    perform public.validate_payout_ledger_leg_v3(
      new.hold_transaction_id,
      'payout_hold',
      new.id,
      new.currency,
      v_user_account.id,
      v_pending_account,
      new.amount_minor,
      'hold'
    );

    new.bank_code_snapshot := v_bank.bank_code;
    new.bank_name_snapshot := v_bank.bank_name;
    new.account_number_last4_snapshot := v_bank.account_number_last4;
    new.account_holder_snapshot := v_bank.account_holder;
    new.bank_verified_at_snapshot := v_bank.verified_at;
  else
    if new.id is distinct from old.id
       or new.tutor_id is distinct from old.tutor_id
       or new.bank_account_id is distinct from old.bank_account_id
       or new.amount_minor is distinct from old.amount_minor
       or new.currency is distinct from old.currency
       or new.hold_transaction_id is distinct from old.hold_transaction_id
       or new.bank_code_snapshot is distinct from old.bank_code_snapshot
       or new.bank_name_snapshot is distinct from old.bank_name_snapshot
       or new.account_number_last4_snapshot is distinct from old.account_number_last4_snapshot
       or new.account_holder_snapshot is distinct from old.account_holder_snapshot
       or new.bank_verified_at_snapshot is distinct from old.bank_verified_at_snapshot then
      raise exception 'Payout financial identity and beneficiary snapshot are immutable';
    end if;

    if old.status in ('paid', 'rejected', 'failed') and new is distinct from old then
      raise exception 'Terminal payout request is immutable';
    end if;

    if new.status is distinct from old.status then
      if old.status = 'pending' and new.status not in ('approved', 'rejected') then
        raise exception 'Invalid payout transition % -> %', old.status, new.status;
      elsif old.status = 'approved' and new.status not in ('processing', 'rejected') then
        raise exception 'Invalid payout transition % -> %', old.status, new.status;
      elsif old.status = 'processing' and new.status not in ('paid', 'failed') then
        raise exception 'Invalid payout transition % -> %', old.status, new.status;
      end if;
    end if;

    if new.status = 'paid' and old.status is distinct from 'paid' then
      if new.payout_transaction_id is null then
        raise exception 'Paid payout requires payout_transaction_id';
      end if;

      perform public.validate_payout_ledger_leg_v3(
        new.payout_transaction_id,
        'payout',
        new.id,
        new.currency,
        v_user_account.id,
        v_pending_account,
        new.amount_minor,
        'pay'
      );
    end if;

    if new.status in ('rejected', 'failed') and old.status is distinct from new.status then
      if new.reversal_transaction_id is null then
        raise exception 'Rejected/failed payout requires payout_reversal transaction';
      end if;

      perform public.validate_payout_ledger_leg_v3(
        new.reversal_transaction_id,
        'payout_reversal',
        new.id,
        new.currency,
        v_user_account.id,
        v_pending_account,
        new.amount_minor,
        'reverse'
      );
    end if;
  end if;

  return new;
end;
$$;

create trigger payout_requests_guard_v3_trg
before insert or update on public.payout_requests
for each row execute function public.guard_payout_request_v3();

-- =========================================================
-- 8. Existing rows must not already violate the new available-balance rule
-- =========================================================
do $$
begin
  if exists (
    select 1
    from public.financial_accounts fa
    where fa.account_type = 'user_available'
      and (
        select coalesce(sum(le.amount_minor), 0)
        from public.ledger_entries le
        join public.ledger_transactions lt on lt.id = le.transaction_id
        where le.financial_account_id = fa.id
          and lt.status = 'posted'
      ) < 0
  ) then
    raise exception 'V3 finance preflight failed: existing user_available account has negative posted balance';
  end if;
end
$$;

commit;
