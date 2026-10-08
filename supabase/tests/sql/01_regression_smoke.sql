-- V3 read-only guard smoke checks. Requires migration already applied.
-- This script never creates money, users, payouts, or commits mutations.
begin read only;
set local search_path = public, extensions;

do $$
begin
  if not public.jsonb_has_sensitive_key_v3('{"cccd":"TEST-FAKE-NUMBER"}'::jsonb)
     or not public.jsonb_has_sensitive_key_v3('{"nested":[{"national_id":"SYNTHETIC"}]}'::jsonb)
     or not public.jsonb_has_sensitive_key_v3('{"bank_account_number":"TEST"}'::jsonb)
     or not public.jsonb_has_sensitive_key_v3('{"account_number_ciphertext":"test"}'::jsonb)
     or not public.jsonb_has_sensitive_key_v3('{"nested":{"refresh_token":"test"}}'::jsonb) then
    raise exception 'PII sensitive audit key redaction smoke failed';
  end if;
  if public.jsonb_has_sensitive_key_v3('{"status":"approved","reason_code":"KYC_OK"}'::jsonb) then
    raise exception 'Safe audit envelope unexpectedly classified as sensitive';
  end if;

  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    where c.oid = 'public.user_addresses'::regclass
      and t.tgname = 'user_addresses_owner_immutable_v3_trg' and not t.tgisinternal
  ) then raise exception 'Address owner immutable trigger missing'; end if;

  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.user_identity_documents'::regclass
      and t.tgname = 'user_identity_documents_fingerprint_owner_v3_trg' and not t.tgisinternal
  ) then raise exception 'Identity fingerprint guard missing'; end if;

  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.payment_intents'::regclass
      and t.tgname = 'payment_intents_finance_v3_trg' and not t.tgisinternal
  ) then raise exception 'Payment success provenance guard missing'; end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.confirmed_schedule_slots'::regclass
      and conname = 'confirmed_schedule_no_tutor_overlap' and contype='x'
  ) then raise exception 'Tutor overlap exclusion missing'; end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.confirmed_schedule_slots'::regclass
      and conname = 'confirmed_schedule_no_learner_overlap' and contype='x'
  ) then raise exception 'Learner overlap exclusion missing'; end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname='public' and tablename='confirmed_schedule_slots'
      and indexname='confirmed_schedule_source_request_slot_v3_uq'
  ) then raise exception 'Confirmed request source uniqueness missing'; end if;
end
$$;
rollback;
