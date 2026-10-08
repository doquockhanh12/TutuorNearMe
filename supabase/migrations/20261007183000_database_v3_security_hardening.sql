-- TutorNearMe Database V3.0 / 04 - Security posture, PII audit redaction, and grants

begin;
set search_path = public, extensions;

-- =========================================================
-- 1. Admin actor integrity for verification/review actions
-- =========================================================
drop trigger if exists tutor_verification_documents_admin_actor_v3_trg
  on public.tutor_verification_documents;

create trigger tutor_verification_documents_admin_actor_v3_trg
before insert or update of reviewed_by
on public.tutor_verification_documents
for each row execute function public.enforce_admin_actor_columns('reviewed_by');

drop trigger if exists bank_accounts_admin_actor_v3_trg
  on public.bank_accounts;

create trigger bank_accounts_admin_actor_v3_trg
before insert or update of verified_by
on public.bank_accounts
for each row execute function public.enforce_admin_actor_columns('verified_by');

-- =========================================================
-- 2. Prevent accidental sensitive PII/secrets from being copied into audit_logs
-- =========================================================
create or replace function public.jsonb_has_sensitive_key_v3(p_value jsonb)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  k text;
  v jsonb;
begin
  if p_value is null then
    return false;
  end if;

  if jsonb_typeof(p_value) = 'object' then
    for k, v in select * from jsonb_each(p_value)
    loop
      if lower(k) in (
        'cccd',
        'cccd_number',
        'national_id',
        'national_id_number',
        'identity_number',
        'identity_card_number',
        'bank_account_number',
        'bank_account',
        'document_number',
        'document_number_ciphertext',
        'document_number_hash',
        'account_number_ciphertext',
        'address_line',
        'latitude',
        'longitude',
        'otp',
        'otp_code',
        'password',
        'password_hash',
        'access_token',
        'refresh_token',
        'client_secret',
        'secret',
        'signed_url',
        'authorization'
      )
      or lower(k) like '%cccd%'
      or lower(k) like '%national_id%'
      or lower(k) like '%identity_number%'
      or lower(k) like '%account_number%'
      or lower(k) like '%private_key%'
      or lower(k) like '%secret_key%'
      or lower(k) like '%refresh_token%'
      or lower(k) like '%access_token%'
      then
        return true;
      end if;

      if public.jsonb_has_sensitive_key_v3(v) then
        return true;
      end if;
    end loop;
  elsif jsonb_typeof(p_value) = 'array' then
    for v in select * from jsonb_array_elements(p_value)
    loop
      if public.jsonb_has_sensitive_key_v3(v) then
        return true;
      end if;
    end loop;
  end if;

  return false;
end;
$$;

create or replace function public.reject_sensitive_audit_payload_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if public.jsonb_has_sensitive_key_v3(new.before_data)
     or public.jsonb_has_sensitive_key_v3(new.after_data)
     or public.jsonb_has_sensitive_key_v3(new.metadata) then
    raise exception 'audit_logs payload contains a sensitive key that must be redacted before logging';
  end if;

  return new;
end;
$$;

drop trigger if exists audit_logs_sensitive_payload_v3_trg on public.audit_logs;
create trigger audit_logs_sensitive_payload_v3_trg
before insert or update of before_data, after_data, metadata
on public.audit_logs
for each row execute function public.reject_sensitive_audit_payload_v3();

create or replace function public.reject_sensitive_payment_payload_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if public.jsonb_has_sensitive_key_v3(new.provider_payload) then
    raise exception 'payment_intents.provider_payload contains sensitive data; persist only redacted provider metadata';
  end if;
  return new;
end;
$$;

create trigger payment_intents_sensitive_payload_v3_trg
before insert or update of provider_payload
on public.payment_intents
for each row execute function public.reject_sensitive_payment_payload_v3();

create or replace function public.reject_sensitive_ledger_metadata_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if public.jsonb_has_sensitive_key_v3(new.metadata) then
    raise exception 'ledger_transactions.metadata contains sensitive data that must not be stored in the ledger';
  end if;
  return new;
end;
$$;

create trigger ledger_transactions_sensitive_metadata_v3_trg
before insert or update of metadata
on public.ledger_transactions
for each row execute function public.reject_sensitive_ledger_metadata_v3();

-- =========================================================
-- 3. RLS + direct browser lockout for all new/current business tables
-- =========================================================
alter table public.user_identity_documents enable row level security;
alter table public.user_identity_fingerprints enable row level security;
alter table public.learner_dependents enable row level security;
alter table public.guardian_relationships enable row level security;
alter table public.confirmed_schedule_slots enable row level security;
alter table public.payment_provider_events enable row level security;

revoke all privileges on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Supabase service_role stays server-side only. NestJS may use a separate DB role;
-- if so, grant that role only the tables/functions required by each module.
grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Identity sequences are UUID-based; keep this explicit for future serial/identity additions.
grant usage on all sequences in schema public to service_role;

commit;
