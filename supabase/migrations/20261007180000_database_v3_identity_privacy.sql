-- TutorNearMe Database V3.0 / 01 - Identity, privacy, parent/dependent, and location simplification
-- Source of truth: PostgreSQL migration. Do not edit V1/V2 migrations already applied.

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
    'users', 'learner_profiles', 'user_addresses', 'tutor_profiles',
    'tutor_verification_documents', 'class_posts', 'commercial_offers',
    'tutoring_requests', 'lessons', 'locations', 'request_locations',
    'tutor_service_areas'
  ] loop
    if to_regclass('public.' || t) is null then
      raise exception 'V3 identity/privacy preflight failed: missing public.%', t;
    end if;
  end loop;

  if to_regclass('public.user_identity_documents') is not null then
    raise exception 'V3 identity/privacy objects already exist; do not re-run this migration';
  end if;
end
$$;

-- =========================================================
-- 1. Public user profile: display identity vs legal identity
-- =========================================================
alter table public.users
  add column display_name varchar(150),
  add column legal_name varchar(180),
  add column date_of_birth date,
  add column identity_verification_status varchar(20) not null default 'unverified',
  add column identity_verified_at timestamptz;

update public.users
set display_name = full_name
where display_name is null;

alter table public.users
  alter column display_name set not null,
  add constraint users_identity_verification_status_v3_ck
    check (identity_verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  add constraint users_identity_verified_at_v3_ck
    check (
      (identity_verification_status = 'verified' and identity_verified_at is not null)
      or
      (identity_verification_status <> 'verified' and identity_verified_at is null)
    ),
  add constraint users_phone_e164_v3_ck
    check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$');

create or replace function public.validate_user_profile_identity_v3()
returns trigger
language plpgsql
set search_path = public, auth, pg_temp
as $$
declare
  v_auth record;
begin
  if new.date_of_birth is not null and new.date_of_birth >= current_date then
    raise exception 'date_of_birth must be earlier than the current date';
  end if;

  if tg_op = 'UPDATE' then
    if new.phone_e164 is distinct from old.phone_e164 then
      new.phone_verified_at := null;
    end if;

    if new.email is distinct from old.email then
      new.email_verified_at := null;
    end if;

    if old.identity_verification_status = 'verified'
       and (
         new.legal_name is distinct from old.legal_name
         or new.date_of_birth is distinct from old.date_of_birth
       ) then
      raise exception 'Verified legal identity fields require a re-verification workflow';
    end if;
  end if;

  -- Public verification timestamps may only mirror Supabase Auth truth.
  -- Only validate when the verification timestamp itself is being written/changed,
  -- so unrelated profile updates do not retroactively fail legacy rows.
  if tg_op = 'INSERT'
     or new.email_verified_at is distinct from old.email_verified_at
     or new.phone_verified_at is distinct from old.phone_verified_at then
    select email, email_confirmed_at, phone, phone_confirmed_at
    into v_auth
    from auth.users
    where id = new.auth_user_id;

    if not found then
      raise exception 'public.users auth_user_id has no matching auth.users row';
    end if;

    if (tg_op = 'INSERT' or new.email_verified_at is distinct from old.email_verified_at)
       and new.email_verified_at is not null
       and (
         new.email is null
         or v_auth.email_confirmed_at is null
         or lower(v_auth.email) is distinct from lower(new.email)
         or new.email_verified_at is distinct from v_auth.email_confirmed_at
       ) then
      raise exception 'email_verified_at must mirror confirmed Supabase Auth email';
    end if;

    if (tg_op = 'INSERT' or new.phone_verified_at is distinct from old.phone_verified_at)
       and new.phone_verified_at is not null
       and (
         new.phone_e164 is null
         or v_auth.phone_confirmed_at is null
         or v_auth.phone is distinct from new.phone_e164
         or new.phone_verified_at is distinct from v_auth.phone_confirmed_at
       ) then
      raise exception 'phone_verified_at must mirror confirmed Supabase Auth phone';
    end if;
  end if;

  if new.identity_verification_status = 'verified' then
    if new.legal_name is null or new.date_of_birth is null or new.identity_verified_at is null then
      raise exception 'Verified identity requires legal_name, date_of_birth, and identity_verified_at';
    end if;

    if not exists (
      select 1
      from public.user_identity_documents d
      where d.user_id = new.id
        and d.verification_status = 'verified'
        and d.extracted_legal_name is not distinct from new.legal_name
        and d.extracted_date_of_birth is not distinct from new.date_of_birth
    ) then
      raise exception 'Verified public user identity must be backed by a matching verified identity document';
    end if;
  end if;

  return new;
end;
$$;

create trigger users_identity_v3_trg
before insert or update of
  auth_user_id, email, email_verified_at, phone_e164, phone_verified_at,
  legal_name, date_of_birth, identity_verification_status, identity_verified_at
on public.users
for each row execute function public.validate_user_profile_identity_v3();

-- =========================================================
-- 2. Generic identity documents for learner / parent / tutor
-- =========================================================
create table public.user_identity_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  document_type varchar(30) not null
    check (document_type in ('identity_card', 'passport', 'other')),
  storage_key text not null,
  document_number_ciphertext bytea,
  document_number_hash bytea,
  document_number_last4 varchar(8),
  encryption_key_version integer,
  extracted_legal_name varchar(180),
  extracted_date_of_birth date,
  issuer varchar(200),
  issued_at date,
  expires_at date,
  mime_type varchar(120),
  size_bytes bigint,
  sha256 char(64),
  verification_status varchar(20) not null default 'pending'
    check (verification_status in ('pending', 'verified', 'rejected', 'superseded')),
  verification_method varchar(30),
  verified_by uuid references public.users(id) on delete set null,
  verified_at timestamptz,
  rejection_reason text,
  uploaded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at is null or issued_at is null or expires_at > issued_at),
  check (size_bytes is null or size_bytes > 0),
  check (extracted_date_of_birth is null or extracted_date_of_birth < current_date),
  check (
    (verification_status = 'verified' and verified_at is not null and verification_method is not null)
    or verification_status <> 'verified'
  )
);

-- Only one live document record per fingerprint. Historical/superseded
-- documents remain auditable and can be replaced by the same account.
create unique index user_identity_documents_number_hash_uq
  on public.user_identity_documents(document_number_hash)
  where document_number_hash is not null
    and verification_status in ('pending', 'verified');

-- Lifetime ownership map: an identity number cannot silently switch to
-- another account after its older document is superseded/rejected.
create table public.user_identity_fingerprints (
  document_number_hash bytea primary key,
  user_id uuid not null references public.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (octet_length(document_number_hash) = 32)
);

create or replace function public.guard_identity_fingerprint_owner_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
begin
  if new.document_number_hash is not null then
    insert into public.user_identity_fingerprints(document_number_hash, user_id)
    values (new.document_number_hash, new.user_id)
    on conflict (document_number_hash) do nothing;

    select user_id into v_owner
    from public.user_identity_fingerprints
    where document_number_hash = new.document_number_hash
    for update;

    if v_owner is distinct from new.user_id then
      raise exception 'Identity document fingerprint is already registered to another user';
    end if;
  end if;
  return new;
end;
$$;

create trigger user_identity_documents_fingerprint_owner_v3_trg
before insert or update of document_number_hash, user_id, verification_status
on public.user_identity_documents
for each row execute function public.guard_identity_fingerprint_owner_v3();


create unique index user_identity_documents_one_verified_uq
  on public.user_identity_documents(user_id)
  where verification_status = 'verified';

create index user_identity_documents_user_status_idx
  on public.user_identity_documents(user_id, verification_status, uploaded_at desc);

create index user_identity_documents_review_idx
  on public.user_identity_documents(verification_status, uploaded_at desc);

create trigger user_identity_documents_updated_at_trg
before update on public.user_identity_documents
for each row execute function public.set_updated_at();

create or replace function public.validate_user_identity_document_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_role varchar(20);
begin
  if new.verification_status = 'verified' then
    if new.extracted_legal_name is null or btrim(new.extracted_legal_name) = '' then
      raise exception 'Verified identity document requires extracted_legal_name';
    end if;

    if new.extracted_date_of_birth is null then
      raise exception 'Verified identity document requires extracted_date_of_birth';
    end if;

    if new.extracted_date_of_birth >= current_date then
      raise exception 'Verified identity document has invalid date of birth';
    end if;

    if new.document_number_ciphertext is null
       or new.document_number_hash is null
       or new.encryption_key_version is null then
      raise exception 'Verified identity document requires encrypted number, keyed fingerprint, and key version';
    end if;

    if new.mime_type is null or new.size_bytes is null or new.sha256 is null then
      raise exception 'Verified identity document requires MIME type, size, and SHA-256 file integrity metadata';
    end if;

    if new.verification_method = 'admin' then
      if new.verified_by is null then
        raise exception 'Admin identity verification requires verified_by';
      end if;

      select role into v_role from public.users where id = new.verified_by;
      if v_role is distinct from 'admin' then
        raise exception 'verified_by must reference an admin user for admin verification';
      end if;
    end if;
  end if;

  return new;
end;
$$;

create trigger user_identity_documents_validate_v3_trg
before insert or update on public.user_identity_documents
for each row execute function public.validate_user_identity_document_v3();

create or replace function public.guard_user_identity_document_mutation_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.verification_status in ('verified', 'superseded') then
      raise exception 'Verified/superseded identity documents are retained for audit and cannot be deleted';
    end if;
    return old;
  end if;

  if old.verification_status = 'verified' then
    if new.user_id is distinct from old.user_id
       or new.document_type is distinct from old.document_type
       or new.storage_key is distinct from old.storage_key
       or new.document_number_ciphertext is distinct from old.document_number_ciphertext
       or new.document_number_hash is distinct from old.document_number_hash
       or new.document_number_last4 is distinct from old.document_number_last4
       or new.encryption_key_version is distinct from old.encryption_key_version
       or new.extracted_legal_name is distinct from old.extracted_legal_name
       or new.extracted_date_of_birth is distinct from old.extracted_date_of_birth
       or new.issuer is distinct from old.issuer
       or new.issued_at is distinct from old.issued_at
       or new.expires_at is distinct from old.expires_at
       or new.mime_type is distinct from old.mime_type
       or new.size_bytes is distinct from old.size_bytes
       or new.sha256 is distinct from old.sha256
       or new.verification_method is distinct from old.verification_method
       or new.verified_by is distinct from old.verified_by
       or new.verified_at is distinct from old.verified_at then
      raise exception 'Verified identity document contents are immutable';
    end if;

    if new.verification_status not in ('verified', 'superseded') then
      raise exception 'Verified identity document may only remain verified or become superseded';
    end if;
  elsif old.verification_status = 'superseded' and new is distinct from old then
    raise exception 'Superseded identity document is immutable';
  end if;

  return new;
end;
$$;

create trigger user_identity_documents_guard_v3_trg
before update or delete on public.user_identity_documents
for each row execute function public.guard_user_identity_document_mutation_v3();

create or replace function public.sync_verified_identity_to_user_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.verification_status = 'verified'
     and (tg_op = 'INSERT' or old.verification_status is distinct from 'verified') then
    update public.users
    set legal_name = new.extracted_legal_name,
        date_of_birth = new.extracted_date_of_birth,
        identity_verification_status = 'verified',
        identity_verified_at = coalesce(new.verified_at, now()),
        updated_at = now()
    where id = new.user_id;
  elsif tg_op = 'UPDATE'
        and old.verification_status = 'verified'
        and new.verification_status = 'superseded' then
    -- Do not leave a stale verified user after their sole verified document
    -- is invalidated. Verified users cannot change legal fields until here.
    update public.users
    set identity_verification_status = case
          when exists (
            select 1 from public.user_identity_documents d
            where d.user_id = new.user_id and d.verification_status = 'pending'
          ) then 'pending' else 'unverified' end,
        identity_verified_at = null,
        updated_at = now()
    where id = new.user_id;
  elsif new.verification_status = 'pending' then
    update public.users
    set identity_verification_status = case
          when identity_verification_status = 'unverified' then 'pending'
          else identity_verification_status
        end,
        updated_at = now()
    where id = new.user_id;
  end if;

  return new;
end;
$$;

create trigger user_identity_documents_sync_user_v3_trg
after insert or update of verification_status, extracted_legal_name, extracted_date_of_birth, verified_at
on public.user_identity_documents
for each row execute function public.sync_verified_identity_to_user_v3();

-- Move any legacy tutor identity_card rows to the generic identity table.
-- Legacy "verified" rows are deliberately re-opened as pending because V2 did not
-- require an extracted legal name, DOB, keyed fingerprint, or encryption key version.
insert into public.user_identity_documents (
  user_id,
  document_type,
  storage_key,
  document_number_ciphertext,
  document_number_last4,
  issuer,
  verification_status,
  rejection_reason,
  uploaded_at,
  created_at,
  updated_at
)
select
  tp.user_id,
  'identity_card',
  tvd.storage_key,
  tvd.document_number_ciphertext,
  tvd.document_number_last4,
  tvd.issuer,
  case when tvd.status = 'rejected' then 'rejected' else 'pending' end,
  tvd.rejection_reason,
  tvd.uploaded_at,
  tvd.created_at,
  tvd.updated_at
from public.tutor_verification_documents tvd
join public.tutor_profiles tp on tp.id = tvd.tutor_id
where tvd.document_type = 'identity_card';

delete from public.tutor_verification_documents
where document_type = 'identity_card';

-- Tutor verification documents now represent education/professional credentials.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.tutor_verification_documents'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%document_type%'
  loop
    execute format('alter table public.tutor_verification_documents drop constraint %I', c.conname);
  end loop;
end
$$;

alter table public.tutor_verification_documents
  add column issued_at date,
  add column expires_at date,
  add column mime_type varchar(120),
  add column size_bytes bigint,
  add column sha256 char(64),
  add column verification_method varchar(30),
  add column verified_at timestamptz,
  add column encryption_key_version integer,
  add constraint tutor_verification_documents_type_v3_ck
    check (document_type in ('student_card', 'degree', 'certificate', 'other')),
  add constraint tutor_verification_documents_dates_v3_ck
    check (expires_at is null or issued_at is null or expires_at > issued_at),
  add constraint tutor_verification_documents_size_v3_ck
    check (size_bytes is null or size_bytes > 0),
  add constraint tutor_verification_documents_verified_v3_ck
    check (
      (status = 'verified' and reviewed_at is not null)
      or status <> 'verified'
    );

update public.tutor_verification_documents
set verified_at = reviewed_at,
    verification_method = case when status = 'verified' then 'legacy_admin' else verification_method end
where status = 'verified';

alter table public.tutor_verification_documents
  add constraint tutor_verification_documents_verified_metadata_v3_ck
    check (
      status <> 'verified'
      or (verified_at is not null and reviewed_at is not null and verification_method is not null)
    ),
  add constraint tutor_verification_documents_encryption_key_v3_ck
    check (document_number_ciphertext is null or encryption_key_version is not null),
  add constraint tutor_verification_documents_file_metadata_v3_ck
    check (mime_type is not null and size_bytes is not null and sha256 is not null) not valid;

create or replace function public.guard_tutor_credential_mutation_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'verified' then
      raise exception 'Verified tutor credential is retained for audit and cannot be deleted';
    end if;
    return old;
  end if;

  if old.status = 'verified' then
    if new is distinct from old then
      raise exception 'Verified tutor credential is immutable; submit a new credential for re-verification';
    end if;
  end if;

  return new;
end;
$$;

create trigger tutor_verification_documents_guard_v3_trg
before update or delete on public.tutor_verification_documents
for each row execute function public.guard_tutor_credential_mutation_v3();

-- =========================================================
-- 3. Parent / guardian support without collecting unnecessary child IDs
-- =========================================================
create table public.learner_dependents (
  id uuid primary key default gen_random_uuid(),
  display_name varchar(150) not null,
  date_of_birth date,
  created_by_user_id uuid not null references public.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_of_birth is null or date_of_birth < current_date)
);

create table public.guardian_relationships (
  id uuid primary key default gen_random_uuid(),
  guardian_user_id uuid not null references public.users(id) on delete restrict,
  dependent_id uuid not null references public.learner_dependents(id) on delete restrict,
  relationship varchar(30) not null
    check (relationship in ('parent', 'guardian', 'other')),
  status varchar(20) not null default 'active'
    check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((status = 'active' and revoked_at is null) or status = 'revoked')
);

create unique index guardian_relationships_active_uq
  on public.guardian_relationships(guardian_user_id, dependent_id)
  where status = 'active';

create index guardian_relationships_dependent_idx
  on public.guardian_relationships(dependent_id, status);

create or replace function public.validate_guardian_relationship_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.learner_profiles lp
    where lp.user_id = new.guardian_user_id
      and lp.account_type = 'parent'
  ) then
    raise exception 'guardian_user_id must have learner_profiles.account_type = parent';
  end if;

  return new;
end;
$$;

create trigger guardian_relationships_validate_v3_trg
before insert or update of guardian_user_id, dependent_id, status
on public.guardian_relationships
for each row execute function public.validate_guardian_relationship_v3();

create trigger learner_dependents_updated_at_trg
before update on public.learner_dependents
for each row execute function public.set_updated_at();

alter table public.class_posts
  add column dependent_id uuid references public.learner_dependents(id) on delete restrict;

create or replace function public.validate_class_post_dependent_owner_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.dependent_id is not null
     and not exists (
       select 1
       from public.guardian_relationships gr
       where gr.guardian_user_id = new.learner_id
         and gr.dependent_id = new.dependent_id
         and gr.status = 'active'
     ) then
    raise exception 'class_posts.dependent_id must belong to an active dependent of learner_id';
  end if;

  return new;
end;
$$;

create trigger class_posts_dependent_owner_v3_trg
before insert or update of learner_id, dependent_id
on public.class_posts
for each row execute function public.validate_class_post_dependent_owner_v3();

-- Revoking an active guardian must not orphan an open/in-flight class.
create or replace function public.guard_guardian_revoke_with_active_class_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status = 'active' and new.status = 'revoked' then
    if exists (
      select 1 from public.class_posts cp
      where cp.learner_id = old.guardian_user_id
        and cp.dependent_id = old.dependent_id
        and cp.status in ('open', 'awaiting_deposit', 'matched')
    ) then
      raise exception 'Cannot revoke guardian while a dependent has an open/matched class; close or transfer first';
    end if;
    new.revoked_at := coalesce(new.revoked_at, now());
  end if;
  if tg_op = 'UPDATE' and old.status = 'revoked' and new is distinct from old then
    raise exception 'Revoked guardian relationship is immutable';
  end if;
  return new;
end;
$$;

create trigger guardian_relationships_revoke_guard_v3_trg
before update on public.guardian_relationships
for each row execute function public.guard_guardian_revoke_with_active_class_v3();

-- =========================================================
-- 4. Address model: multiple addresses + one explicit default pointer
--    (avoids Prisma treating partial-unique user_id as a one-to-one relation).
-- =========================================================
alter table public.users
  add column default_address_id uuid references public.user_addresses(id) on delete set null;

update public.users u
set default_address_id = ua.id
from public.user_addresses ua
where ua.user_id = u.id
  and ua.is_default = true;

drop index if exists public.user_addresses_one_default_uq;
alter table public.user_addresses drop column is_default;

create index user_addresses_user_v3_idx
  on public.user_addresses(user_id, created_at desc);

-- Address owner is a permanent identity. Otherwise a class can silently
-- point to an address that now belongs to someone else.
create or replace function public.guard_user_address_owner_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Address owner cannot change; create a new address record';
  end if;
  return new;
end;
$$;

create trigger user_addresses_owner_immutable_v3_trg
before update of user_id on public.user_addresses
for each row execute function public.guard_user_address_owner_v3();

create or replace function public.validate_user_default_address_owner_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.default_address_id is not null
     and not exists (
       select 1
       from public.user_addresses ua
       where ua.id = new.default_address_id
         and ua.user_id = new.id
     ) then
    raise exception 'users.default_address_id must reference an address owned by the same user';
  end if;

  return new;
end;
$$;

create trigger users_default_address_owner_v3_trg
before insert or update of id, default_address_id
on public.users
for each row execute function public.validate_user_default_address_owner_v3();

-- =========================================================
-- 5. Remove administrative location IDs completely.
--    Address text + exact coordinates remain private source data.
-- =========================================================

-- Preserve private address references for request/offer flows after area_id/location_id removal.
alter table public.tutoring_requests
  add column address_id uuid references public.user_addresses(id) on delete set null;

alter table public.commercial_offers
  add column address_id uuid references public.user_addresses(id) on delete set null;

update public.tutoring_requests tr
set address_id = cp.address_id
from public.class_posts cp
where tr.class_post_id = cp.id
  and tr.address_id is null
  and cp.address_id is not null;

update public.commercial_offers co
set address_id = cp.address_id
from public.class_posts cp
where co.class_post_id = cp.id
  and co.address_id is null
  and cp.address_id is not null;

create or replace function public.validate_private_address_owner_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
begin
  if new.address_id is null then
    return new;
  end if;

  select user_id into v_owner
  from public.user_addresses
  where id = new.address_id;

  if not found then
    raise exception 'Address does not exist';
  end if;

  if tg_table_name = 'class_posts' and v_owner is distinct from new.learner_id then
    raise exception 'class_posts.address_id must belong to learner_id';
  elsif tg_table_name = 'tutoring_requests' and v_owner is distinct from new.learner_id then
    raise exception 'tutoring_requests.address_id must belong to learner_id';
  elsif tg_table_name = 'commercial_offers' and v_owner is distinct from new.learner_user_id then
    raise exception 'commercial_offers.address_id must belong to learner_user_id';
  end if;

  return new;
end;
$$;

create trigger class_posts_address_owner_v3_trg
before insert or update of learner_id, address_id
on public.class_posts
for each row execute function public.validate_private_address_owner_v3();

create trigger tutoring_requests_address_owner_v3_trg
before insert or update of learner_id, address_id
on public.tutoring_requests
for each row execute function public.validate_private_address_owner_v3();

create trigger commercial_offers_address_owner_v3_trg
before insert or update of learner_user_id, address_id
on public.commercial_offers
for each row execute function public.validate_private_address_owner_v3();

-- Replace lesson/request validator before removing request_locations/location_id.
create or replace function public.validate_lesson_request_attributes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_request_discipline uuid;
  v_request_offering uuid;
begin
  select discipline_id, offering_id
  into v_request_discipline, v_request_offering
  from public.tutoring_requests
  where id = new.request_id;

  if not found then
    raise exception 'Lesson tutoring request does not exist';
  end if;

  if new.discipline_id is distinct from v_request_discipline then
    raise exception 'Lesson discipline must match tutoring request discipline';
  end if;

  if v_request_offering is not null
     and new.offering_id is distinct from v_request_offering then
    raise exception 'Lesson offering must match tutoring request offering';
  end if;

  if new.request_schedule_slot_id is not null
     and not exists (
       select 1
       from public.request_schedule_slots rss
       where rss.id = new.request_schedule_slot_id
         and rss.request_id = new.request_id
     ) then
    raise exception 'Lesson request_schedule_slot_id must belong to the same tutoring request';
  end if;

  if new.subject_id is not null
     and exists (select 1 from public.request_subjects rs where rs.request_id = new.request_id)
     and not exists (
       select 1
       from public.request_subjects rs
       where rs.request_id = new.request_id
         and rs.subject_id = new.subject_id
     ) then
    raise exception 'Lesson legacy subject must be one of the tutoring request subjects';
  end if;

  if exists (select 1 from public.request_levels rl where rl.request_id = new.request_id)
     and (
       new.education_level_id is null
       or not exists (
         select 1
         from public.request_levels rl
         where rl.request_id = new.request_id
           and rl.education_level_id = new.education_level_id
       )
     ) then
    raise exception 'Lesson education level must be one of the tutoring request levels';
  end if;

  if not exists (
    select 1
    from public.request_formats rf
    where rf.request_id = new.request_id
      and rf.format = new.format
  ) then
    raise exception 'Lesson format must be one of the tutoring request formats';
  end if;

  return new;
end;
$$;

drop trigger if exists lessons_request_attributes_trg on public.lessons;
create trigger lessons_request_attributes_trg
before insert or update of
  request_id,
  request_schedule_slot_id,
  subject_id,
  discipline_id,
  offering_id,
  education_level_id,
  format
on public.lessons
for each row execute function public.validate_lesson_request_attributes();

-- Replace immutable-offer guard so it no longer references area_id.
create or replace function public.guard_commercial_offer_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'pending' then
      raise exception 'Commercial offer % in final status % cannot be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  if old.status <> 'pending' then
    if new.status is distinct from old.status
       or new.source_message_id is distinct from old.source_message_id
       or new.conversation_id is distinct from old.conversation_id
       or new.tutor_user_id is distinct from old.tutor_user_id
       or new.learner_user_id is distinct from old.learner_user_id
       or new.class_post_id is distinct from old.class_post_id
       or new.subject_id is distinct from old.subject_id
       or new.education_level_id is distinct from old.education_level_id
       or new.discipline_id is distinct from old.discipline_id
       or new.offering_id is distinct from old.offering_id
       or new.sessions_count is distinct from old.sessions_count
       or new.fee_per_session_minor is distinct from old.fee_per_session_minor
       or new.currency is distinct from old.currency
       or new.format is distinct from old.format
       or new.address_id is distinct from old.address_id
       or new.schedule_note is distinct from old.schedule_note
       or new.expires_at is distinct from old.expires_at then
      raise exception 'Commercial offer % is immutable after leaving pending status', old.id;
    end if;
  end if;

  return new;
end;
$$;

-- Remove the old in-person class-post check that depends on area_id.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.class_posts'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%area_id%'
  loop
    execute format('alter table public.class_posts drop constraint %I', c.conname);
  end loop;
end
$$;

-- V3 class posts use only a private address reference. Do not keep duplicate exact
-- address/coordinate snapshots on publicly discoverable class-post records.
do $$
begin
  if exists (
    select 1
    from public.class_posts
    where format = 'in_person'
      and address_id is null
  ) then
    raise exception 'V3 location removal requires every existing in-person class post to have address_id before migration';
  end if;
end
$$;

drop table public.request_locations;
drop table public.tutor_service_areas;

alter table public.user_addresses drop column location_id;
alter table public.class_posts
  drop column area_id,
  drop column address_snapshot,
  drop column latitude,
  drop column longitude;
alter table public.commercial_offers drop column area_id;
alter table public.lessons drop column location_id;

alter table public.class_posts
  add constraint class_posts_in_person_address_v3_ck
  check (format = 'online' or (format = 'in_person' and address_id is not null));

-- For confirmed in-person lessons, require an address snapshot for new/updated rows.
alter table public.lessons
  add constraint lessons_in_person_address_v3_ck
  check (format = 'online' or address_snapshot is not null) not valid;

do $$
begin
  if not exists (
    select 1 from public.lessons
    where format = 'in_person' and address_snapshot is null
  ) then
    alter table public.lessons validate constraint lessons_in_person_address_v3_ck;
  end if;
end
$$;

drop table public.location_changes;
drop table public.location_versions;
drop table public.locations;

-- =========================================================
-- 6. RLS for new V3 tables
-- =========================================================
alter table public.user_identity_documents enable row level security;
alter table public.user_identity_fingerprints enable row level security;
alter table public.learner_dependents enable row level security;
alter table public.guardian_relationships enable row level security;

commit;
