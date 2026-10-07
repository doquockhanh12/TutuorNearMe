-- TutorNearMe Production Database Schema
-- Target: Supabase PostgreSQL
-- Architecture: backend-owned database access (Django/NestJS); browser must not connect directly to business tables.
-- Generated: 2026-10-06
--
-- IMPORTANT:
-- 1) Apply through Supabase migrations, not ad-hoc production edits.
-- 2) Keep DATABASE_URL / service role / secret keys server-side only.
-- 3) This migration enables RLS and removes anon/authenticated privileges from all application tables.
-- 4) Financial balances are derived from the double-entry ledger. Never mutate a "balance" column.

begin;

set search_path = public, extensions;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- =========================================================
-- Helpers
-- =========================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- =========================================================
-- 1. Identity & Accounts
-- =========================================================

create table public.users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  username varchar(50),
  email varchar(254),
  phone_e164 varchar(20),
  password_hash text,
  full_name varchar(150) not null,
  role varchar(20) not null check (role in ('learner', 'tutor', 'admin')),
  status varchar(20) not null default 'active'
    check (status in ('active', 'suspended', 'disabled', 'deactivated')),
  timezone varchar(64) not null default 'Asia/Ho_Chi_Minh',
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  last_login_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deactivated_at timestamptz,
  check (username is not null or email is not null or phone_e164 is not null or auth_user_id is not null)
);

create unique index users_username_ci_uq
  on public.users (lower(username))
  where username is not null;

create unique index users_email_ci_uq
  on public.users (lower(email))
  where email is not null;

create unique index users_phone_uq
  on public.users (phone_e164)
  where phone_e164 is not null;

create index users_role_status_idx on public.users (role, status);

create table public.auth_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  provider varchar(32) not null
    check (provider in ('password', 'google', 'facebook', 'phone', 'supabase')),
  provider_subject text not null,
  provider_email varchar(254),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (provider, provider_subject)
);

create index auth_identities_user_idx on public.auth_identities(user_id);

create table public.learner_profiles (
  user_id uuid primary key references public.users(id) on delete restrict,
  account_type varchar(16) not null default 'learner'
    check (account_type in ('learner', 'parent')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  label varchar(80),
  address_line text not null,
  location_id uuid,
  latitude numeric(9,6),
  longitude numeric(9,6),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

create unique index user_addresses_one_default_uq
  on public.user_addresses(user_id)
  where is_default;

create index user_addresses_user_idx on public.user_addresses(user_id);

-- =========================================================
-- 2. Catalog
-- =========================================================

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null,
  slug varchar(140) not null unique,
  category varchar(120),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index subjects_name_ci_uq on public.subjects(lower(name));
create index subjects_active_idx on public.subjects(is_active);

create table public.education_levels (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.education_levels(id) on delete restrict,
  code varchar(50) not null unique,
  name varchar(120) not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (id is distinct from parent_id)
);

create index education_levels_parent_idx on public.education_levels(parent_id);
create index education_levels_active_sort_idx on public.education_levels(is_active, sort_order);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.locations(id) on delete restrict,
  code varchar(80),
  type varchar(20) not null
    check (type in ('country', 'province', 'city', 'district', 'ward')),
  name varchar(160) not null,
  latitude numeric(9,6),
  longitude numeric(9,6),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (id is distinct from parent_id),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

create unique index locations_code_uq
  on public.locations(code)
  where code is not null;

create index locations_parent_idx on public.locations(parent_id);
create index locations_type_active_idx on public.locations(type, is_active);
create index locations_name_idx on public.locations(lower(name));

alter table public.user_addresses
  add constraint user_addresses_location_fk
  foreign key (location_id) references public.locations(id) on delete set null;

-- =========================================================
-- 3. Tutor
-- =========================================================

create table public.tutor_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete restrict,
  public_slug varchar(160) unique,
  university varchar(200),
  major varchar(200),
  bio text,
  teaching_approach text,
  experience_months integer not null default 0 check (experience_months >= 0),
  base_fee_minor bigint check (base_fee_minor is null or base_fee_minor >= 0),
  currency char(3) not null default 'VND',
  session_minutes smallint not null default 45 check (session_minutes in (45, 90)),
  moderation_status varchar(20) not null default 'pending'
    check (moderation_status in ('pending', 'approved', 'rejected')),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references public.users(id) on delete set null,
  rejected_at timestamptz,
  rejected_by uuid references public.users(id) on delete set null,
  rejection_reason text,
  verified_at timestamptz,
  featured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tutor_profiles_moderation_idx
  on public.tutor_profiles(moderation_status, created_at desc);

create index tutor_profiles_user_idx on public.tutor_profiles(user_id);

create table public.tutor_subjects (
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  fee_override_minor bigint check (fee_override_minor is null or fee_override_minor >= 0),
  created_at timestamptz not null default now(),
  primary key (tutor_id, subject_id)
);

create index tutor_subjects_subject_idx on public.tutor_subjects(subject_id, tutor_id);

create table public.tutor_levels (
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  education_level_id uuid not null references public.education_levels(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (tutor_id, education_level_id)
);

create index tutor_levels_level_idx on public.tutor_levels(education_level_id, tutor_id);

create table public.tutor_formats (
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  format varchar(20) not null check (format in ('online', 'in_person')),
  created_at timestamptz not null default now(),
  primary key (tutor_id, format)
);

create table public.tutor_service_areas (
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete restrict,
  radius_meters integer check (radius_meters is null or radius_meters > 0),
  created_at timestamptz not null default now(),
  primary key (tutor_id, location_id)
);

create index tutor_service_areas_location_idx
  on public.tutor_service_areas(location_id, tutor_id);

create table public.tutor_availability_slots (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status varchar(20) not null default 'available'
    check (status in ('available', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

alter table public.tutor_availability_slots
  add constraint tutor_availability_no_overlap
  exclude using gist (
    tutor_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status = 'available');

create index tutor_availability_tutor_start_idx
  on public.tutor_availability_slots(tutor_id, starts_at)
  where status = 'available';

create table public.tutor_verification_documents (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutor_profiles(id) on delete restrict,
  document_type varchar(40) not null
    check (document_type in ('student_card', 'identity_card', 'degree', 'certificate', 'other')),
  storage_key text not null,
  issuer varchar(200),
  document_number_ciphertext bytea,
  document_number_last4 varchar(8),
  status varchar(20) not null default 'pending'
    check (status in ('pending', 'verified', 'rejected')),
  uploaded_at timestamptz not null default now(),
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tutor_verification_pending_idx
  on public.tutor_verification_documents(status, uploaded_at desc);

create table public.saved_tutors (
  learner_id uuid not null references public.users(id) on delete cascade,
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (learner_id, tutor_id)
);

-- =========================================================
-- 4. Platform Configuration & Versioned Policies
-- =========================================================

create table public.platform_settings (
  key varchar(120) primary key,
  value jsonb not null,
  description text,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.policy_versions (
  id uuid primary key default gen_random_uuid(),
  policy_type varchar(80) not null,
  version integer not null check (version > 0),
  rules jsonb not null,
  effective_from timestamptz not null,
  effective_to timestamptz,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (policy_type, version),
  check (effective_to is null or effective_to > effective_from)
);

create index policy_versions_active_idx
  on public.policy_versions(policy_type, effective_from desc);

-- =========================================================
-- 5. Marketplace
-- =========================================================

create table public.class_posts (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.users(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  education_level_id uuid not null references public.education_levels(id) on delete restrict,
  format varchar(20) not null check (format in ('online', 'in_person')),
  area_id uuid references public.locations(id) on delete restrict,
  address_id uuid references public.user_addresses(id) on delete set null,
  address_snapshot text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  schedule_note text,
  learning_goal text not null,
  budget_mode varchar(20) not null
    check (budget_mode in ('fixed', 'range', 'max', 'negotiable')),
  budget_min_minor bigint,
  budget_max_minor bigint,
  currency char(3) not null default 'VND',
  allow_negotiation boolean not null default false,
  trial_lesson_requested boolean not null default false,
  trial_minutes smallint,
  status varchar(24) not null default 'open'
    check (status in ('open', 'awaiting_deposit', 'matched', 'closed', 'expired', 'cancelled')),
  moderation_status varchar(20) not null default 'pending'
    check (moderation_status in ('pending', 'approved', 'rejected')),
  selected_application_id uuid,
  moderated_by uuid references public.users(id) on delete set null,
  moderated_at timestamptz,
  moderation_note text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180),
  check (trial_minutes is null or trial_minutes between 15 and 180),
  check (
    (budget_mode = 'fixed'
      and budget_min_minor is not null
      and budget_max_minor is not null
      and budget_min_minor = budget_max_minor
      and budget_min_minor > 0)
    or
    (budget_mode = 'range'
      and budget_min_minor is not null
      and budget_max_minor is not null
      and budget_min_minor > 0
      and budget_max_minor >= budget_min_minor)
    or
    (budget_mode = 'max'
      and budget_max_minor is not null
      and budget_max_minor > 0
      and (budget_min_minor is null or budget_min_minor >= 0))
    or
    (budget_mode = 'negotiable'
      and (budget_min_minor is null or budget_min_minor >= 0)
      and (budget_max_minor is null or budget_max_minor >= 0))
  ),
  check (
    (format = 'online')
    or
    (format = 'in_person' and (area_id is not null or address_snapshot is not null))
  )
);

create index class_posts_discovery_idx
  on public.class_posts(moderation_status, status, subject_id, created_at desc);

create index class_posts_learner_idx
  on public.class_posts(learner_id, status, created_at desc);

create index class_posts_area_idx
  on public.class_posts(area_id, status)
  where area_id is not null;

create table public.class_post_schedule_slots (
  id uuid primary key default gen_random_uuid(),
  class_post_id uuid not null references public.class_posts(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index class_post_schedule_slots_post_idx
  on public.class_post_schedule_slots(class_post_id, starts_at);

create table public.class_applications (
  id uuid primary key default gen_random_uuid(),
  class_post_id uuid not null references public.class_posts(id) on delete restrict,
  tutor_id uuid not null references public.tutor_profiles(id) on delete restrict,
  proposed_fee_minor bigint not null check (proposed_fee_minor > 0),
  currency char(3) not null default 'VND',
  platform_fee_bps_snapshot integer not null
    check (platform_fee_bps_snapshot between 0 and 10000),
  cover_note text,
  status varchar(20) not null default 'submitted'
    check (status in ('submitted', 'selected', 'rejected', 'withdrawn', 'expired')),
  submitted_at timestamptz not null default now(),
  selected_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index class_applications_one_active_per_tutor_uq
  on public.class_applications(class_post_id, tutor_id)
  where status in ('submitted', 'selected');

create index class_applications_post_status_idx
  on public.class_applications(class_post_id, status, submitted_at);

create index class_applications_tutor_status_idx
  on public.class_applications(tutor_id, status, submitted_at desc);

alter table public.class_posts
  add constraint class_posts_selected_application_fk
  foreign key (selected_application_id)
  references public.class_applications(id)
  on delete set null;

-- =========================================================
-- 6. Chat & Commercial Offers
-- =========================================================

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind varchar(20) not null default 'tutoring'
    check (kind in ('tutoring', 'support')),
  class_post_id uuid references public.class_posts(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  closed_at timestamptz
);

create index conversations_last_message_idx
  on public.conversations(last_message_at desc nulls last);

create index conversations_class_post_idx
  on public.conversations(class_post_id)
  where class_post_id is not null;

create table public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete restrict,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);

create index conversation_participants_user_idx
  on public.conversation_participants(user_id, conversation_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references public.users(id) on delete set null,
  type varchar(20) not null default 'text'
    check (type in ('text', 'custom_offer', 'system')),
  body text,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  unique (id, conversation_id),
  check (type = 'system' or sender_id is not null)
);

create index messages_conversation_time_idx
  on public.messages(conversation_id, created_at);

create table public.commercial_offers (
  id uuid primary key default gen_random_uuid(),
  source_message_id uuid not null unique references public.messages(id) on delete restrict,
  conversation_id uuid not null references public.conversations(id) on delete restrict,
  tutor_user_id uuid not null references public.users(id) on delete restrict,
  learner_user_id uuid not null references public.users(id) on delete restrict,
  class_post_id uuid references public.class_posts(id) on delete set null,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  education_level_id uuid references public.education_levels(id) on delete restrict,
  sessions_count integer not null check (sessions_count > 0),
  fee_per_session_minor bigint not null check (fee_per_session_minor > 0),
  currency char(3) not null default 'VND',
  format varchar(20) check (format is null or format in ('online', 'in_person')),
  area_id uuid references public.locations(id) on delete restrict,
  schedule_note text,
  status varchar(20) not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  expires_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (tutor_user_id <> learner_user_id)
);

alter table public.commercial_offers
  add constraint commercial_offers_tutor_participant_fk
  foreign key (conversation_id, tutor_user_id)
  references public.conversation_participants(conversation_id, user_id)
  on delete restrict;

alter table public.commercial_offers
  add constraint commercial_offers_learner_participant_fk
  foreign key (conversation_id, learner_user_id)
  references public.conversation_participants(conversation_id, user_id)
  on delete restrict;

alter table public.commercial_offers
  add constraint commercial_offers_source_message_conversation_fk
  foreign key (source_message_id, conversation_id)
  references public.messages(id, conversation_id)
  on delete restrict;

create index commercial_offers_conversation_idx
  on public.commercial_offers(conversation_id, status, created_at desc);

create table public.offer_session_slots (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.commercial_offers(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index offer_session_slots_offer_idx
  on public.offer_session_slots(offer_id, starts_at);

-- =========================================================
-- 7. Tutoring Requests
-- =========================================================

create table public.tutoring_requests (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.users(id) on delete restrict,
  tutor_id uuid not null references public.tutor_profiles(id) on delete restrict,
  source_type varchar(24) not null
    check (source_type in ('direct', 'class_application', 'chat_offer')),
  class_post_id uuid references public.class_posts(id) on delete set null,
  class_application_id uuid references public.class_applications(id) on delete set null,
  commercial_offer_id uuid references public.commercial_offers(id) on delete set null,
  goal text,
  fee_per_session_minor bigint not null check (fee_per_session_minor > 0),
  currency char(3) not null default 'VND',
  status varchar(20) not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  rejected_at timestamptz,
  cancelled_at timestamptz,
  check (
    (source_type = 'direct' and class_application_id is null and commercial_offer_id is null)
    or
    (source_type = 'class_application' and class_application_id is not null)
    or
    (source_type = 'chat_offer' and commercial_offer_id is not null)
  )
);

create unique index tutoring_requests_offer_uq
  on public.tutoring_requests(commercial_offer_id)
  where commercial_offer_id is not null;

create index tutoring_requests_learner_status_idx
  on public.tutoring_requests(learner_id, status, created_at desc);

create index tutoring_requests_tutor_status_idx
  on public.tutoring_requests(tutor_id, status, created_at desc);

create table public.request_subjects (
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  primary key (request_id, subject_id)
);

create table public.request_levels (
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  education_level_id uuid not null references public.education_levels(id) on delete restrict,
  primary key (request_id, education_level_id)
);

create table public.request_formats (
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  format varchar(20) not null check (format in ('online', 'in_person')),
  primary key (request_id, format)
);

create table public.request_locations (
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete restrict,
  primary key (request_id, location_id)
);

create table public.request_schedule_slots (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status varchar(20) not null default 'proposed'
    check (status in ('proposed', 'confirmed', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index request_schedule_slots_request_idx
  on public.request_schedule_slots(request_id, starts_at);

-- =========================================================
-- 8. Lessons & Learning
-- =========================================================

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.tutoring_requests(id) on delete restrict,
  request_schedule_slot_id uuid references public.request_schedule_slots(id) on delete set null,
  tutor_id uuid not null references public.tutor_profiles(id) on delete restrict,
  learner_id uuid not null references public.users(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  education_level_id uuid references public.education_levels(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  format varchar(20) not null check (format in ('online', 'in_person')),
  location_id uuid references public.locations(id) on delete restrict,
  address_snapshot text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  meeting_url text,
  fee_per_session_minor bigint not null check (fee_per_session_minor > 0),
  currency char(3) not null default 'VND',
  status varchar(20) not null default 'scheduled'
    check (status in ('scheduled', 'in_progress', 'completed', 'cancelled', 'no_show')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

alter table public.lessons
  add constraint lessons_no_tutor_overlap
  exclude using gist (
    tutor_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status in ('scheduled', 'in_progress'));

alter table public.lessons
  add constraint lessons_no_learner_overlap
  exclude using gist (
    learner_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status in ('scheduled', 'in_progress'));

create index lessons_tutor_start_idx on public.lessons(tutor_id, starts_at);
create index lessons_learner_start_idx on public.lessons(learner_id, starts_at);
create index lessons_request_idx on public.lessons(request_id);
create index lessons_status_start_idx on public.lessons(status, starts_at);

-- Composite keys used to enforce participant consistency in child records.
alter table public.tutoring_requests
  add constraint tutoring_requests_participant_key
  unique (id, learner_id, tutor_id);

alter table public.lessons
  add constraint lessons_request_participants_fk
  foreign key (request_id, learner_id, tutor_id)
  references public.tutoring_requests(id, learner_id, tutor_id)
  on delete restrict;

alter table public.lessons
  add constraint lessons_tutor_identity_key
  unique (id, tutor_id);

alter table public.lessons
  add constraint lessons_learner_identity_key
  unique (id, learner_id);

create table public.lesson_reschedules (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete restrict,
  requested_by uuid not null references public.users(id) on delete restrict,
  old_starts_at timestamptz not null,
  old_ends_at timestamptz not null,
  new_starts_at timestamptz not null,
  new_ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default now(),
  check (old_ends_at > old_starts_at),
  check (new_ends_at > new_starts_at)
);

create index lesson_reschedules_lesson_idx
  on public.lesson_reschedules(lesson_id, created_at desc);

create table public.lesson_cancellations (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null unique references public.lessons(id) on delete restrict,
  cancelled_by_user_id uuid not null references public.users(id) on delete restrict,
  cancelled_by_role varchar(20) not null check (cancelled_by_role in ('learner', 'tutor', 'admin', 'system')),
  reason text,
  cancelled_at timestamptz not null default now(),
  hours_before_start numeric(10,2),
  refund_amount_minor bigint not null default 0 check (refund_amount_minor >= 0),
  tutor_compensation_minor bigint not null default 0 check (tutor_compensation_minor >= 0),
  policy_version_id uuid references public.policy_versions(id) on delete restrict,
  policy_snapshot jsonb not null default '{}'::jsonb
);

create table public.lesson_learning_records (
  lesson_id uuid primary key references public.lessons(id) on delete restrict,
  progress_summary text,
  tutor_notes text,
  homework_instructions text,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.lesson_materials (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete restrict,
  uploaded_by uuid not null references public.users(id) on delete restrict,
  kind varchar(30) not null
    check (kind in ('lesson_material', 'homework', 'reference')),
  storage_key text not null,
  original_name text not null,
  mime_type varchar(120) not null,
  size_bytes bigint not null check (size_bytes > 0),
  sha256 char(64),
  created_at timestamptz not null default now()
);

create index lesson_materials_lesson_idx
  on public.lesson_materials(lesson_id, created_at);

create table public.homework_submissions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete restrict,
  learner_id uuid not null references public.users(id) on delete restrict,
  storage_key text not null,
  original_name text not null,
  mime_type varchar(120) not null,
  size_bytes bigint not null check (size_bytes > 0),
  sha256 char(64),
  submitted_at timestamptz not null default now()
);

create index homework_submissions_lesson_idx
  on public.homework_submissions(lesson_id, submitted_at);

alter table public.homework_submissions
  add constraint homework_submissions_learner_matches_lesson_fk
  foreign key (lesson_id, learner_id)
  references public.lessons(id, learner_id)
  on delete restrict;

create table public.lesson_reviews (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete restrict,
  reviewer_id uuid not null references public.users(id) on delete restrict,
  reviewee_id uuid not null references public.users(id) on delete restrict,
  direction varchar(30) not null
    check (direction in ('learner_to_tutor', 'tutor_to_learner')),
  rating smallint not null check (rating between 1 and 5),
  attitude_rating smallint check (attitude_rating is null or attitude_rating between 1 and 5),
  punctuality_rating smallint check (punctuality_rating is null or punctuality_rating between 1 and 5),
  comment text,
  moderation_status varchar(20) not null default 'pending'
    check (moderation_status in ('pending', 'approved', 'hidden', 'rejected')),
  moderated_by uuid references public.users(id) on delete set null,
  moderated_at timestamptz,
  moderation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lesson_id, reviewer_id),
  check (reviewer_id <> reviewee_id)
);

create index lesson_reviews_reviewee_idx
  on public.lesson_reviews(reviewee_id, moderation_status, created_at desc);

create index lesson_reviews_moderation_idx
  on public.lesson_reviews(moderation_status, created_at);

-- =========================================================
-- 9. Finance: Double-entry Ledger
-- =========================================================

create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references public.users(id) on delete restrict,
  account_type varchar(32) not null
    check (account_type in (
      'user_available',
      'escrow_liability',
      'payout_pending',
      'platform_revenue',
      'payment_clearing'
    )),
  currency char(3) not null default 'VND',
  status varchar(20) not null default 'active'
    check (status in ('active', 'frozen', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (account_type = 'user_available' and owner_user_id is not null)
    or
    (account_type <> 'user_available' and owner_user_id is null)
  )
);

create unique index financial_accounts_user_available_uq
  on public.financial_accounts(owner_user_id, currency)
  where account_type = 'user_available';

create unique index financial_accounts_platform_type_uq
  on public.financial_accounts(account_type, currency)
  where owner_user_id is null;

create index financial_accounts_owner_idx
  on public.financial_accounts(owner_user_id)
  where owner_user_id is not null;

create table public.ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_type varchar(40) not null
    check (transaction_type in (
      'deposit',
      'escrow_hold',
      'lesson_settlement',
      'refund',
      'cancellation_compensation',
      'platform_fee',
      'payout_hold',
      'payout',
      'payout_reversal',
      'manual_adjustment'
    )),
  currency char(3) not null default 'VND',
  reference_type varchar(50),
  reference_id uuid,
  idempotency_key varchar(200) not null unique,
  status varchar(16) not null default 'pending'
    check (status in ('pending', 'posted', 'voided')),
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  posted_at timestamptz
);

create index ledger_transactions_reference_idx
  on public.ledger_transactions(reference_type, reference_id);

create index ledger_transactions_created_idx
  on public.ledger_transactions(created_at desc);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.ledger_transactions(id) on delete restrict,
  financial_account_id uuid not null references public.financial_accounts(id) on delete restrict,
  amount_minor bigint not null check (amount_minor <> 0),
  created_at timestamptz not null default now()
);

create index ledger_entries_transaction_idx
  on public.ledger_entries(transaction_id);

create index ledger_entries_account_time_idx
  on public.ledger_entries(financial_account_id, created_at);

create or replace function public.guard_ledger_entry_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tx_id uuid;
  v_status varchar(16);
  v_tx_currency char(3);
  v_account_currency char(3);
begin
  if tg_op = 'DELETE' then
    v_tx_id := old.transaction_id;
  else
    v_tx_id := new.transaction_id;
  end if;

  select status, currency
    into v_status, v_tx_currency
  from public.ledger_transactions
  where id = v_tx_id
  for update;

  if not found then
    raise exception 'Ledger transaction % does not exist', v_tx_id;
  end if;

  if v_status = 'posted' then
    raise exception 'Posted ledger transaction % is immutable', v_tx_id;
  end if;

  if tg_op <> 'DELETE' then
    select currency
      into v_account_currency
    from public.financial_accounts
    where id = new.financial_account_id;

    if not found then
      raise exception 'Financial account % does not exist', new.financial_account_id;
    end if;

    if v_account_currency is distinct from v_tx_currency then
      raise exception 'Ledger currency mismatch: transaction %, account %',
        v_tx_currency, v_account_currency;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger ledger_entries_guard_trg
before insert or update or delete on public.ledger_entries
for each row execute function public.guard_ledger_entry_mutation();

create or replace function public.guard_ledger_transaction_posting()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_sum bigint;
  v_count integer;
begin
  if tg_op = 'DELETE' then
    if old.status = 'posted' then
      raise exception 'Posted ledger transaction % cannot be deleted', old.id;
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'posted' then
      raise exception 'Insert ledger transaction as pending, add balanced entries, then post it';
    end if;
    return new;
  end if;

  -- UPDATE path from here onward.
  if old.status = 'posted' then
    if new.status <> old.status
       or new.transaction_type <> old.transaction_type
       or new.currency <> old.currency
       or new.reference_type is distinct from old.reference_type
       or new.reference_id is distinct from old.reference_id
       or new.idempotency_key <> old.idempotency_key then
      raise exception 'Posted ledger transaction % is immutable', old.id;
    end if;
    return new;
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

    new.posted_at := coalesce(new.posted_at, now());
  end if;

  return new;
end;
$$;

create trigger ledger_transactions_guard_trg
before insert or update or delete on public.ledger_transactions
for each row execute function public.guard_ledger_transaction_posting();

create table public.payment_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  provider varchar(40) not null,
  payment_method varchar(40) not null,
  provider_reference text,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'VND',
  status varchar(20) not null default 'created'
    check (status in ('created', 'pending', 'succeeded', 'failed', 'expired', 'refunded')),
  qr_payload text,
  provider_payload jsonb not null default '{}'::jsonb,
  idempotency_key varchar(200) not null unique,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index payment_intents_provider_reference_uq
  on public.payment_intents(provider, provider_reference)
  where provider_reference is not null;

create index payment_intents_user_status_idx
  on public.payment_intents(user_id, status, created_at desc);

create table public.escrows (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.users(id) on delete restrict,
  tutor_id uuid not null references public.users(id) on delete restrict,
  request_id uuid references public.tutoring_requests(id) on delete restrict,
  offer_id uuid references public.commercial_offers(id) on delete restrict,
  class_post_id uuid references public.class_posts(id) on delete set null,
  total_amount_minor bigint not null check (total_amount_minor > 0),
  currency char(3) not null default 'VND',
  platform_fee_bps integer not null check (platform_fee_bps between 0 and 10000),
  status varchar(24) not null default 'pending_funding'
    check (status in (
      'pending_funding',
      'held',
      'partially_settled',
      'settled',
      'refunded',
      'cancelled'
    )),
  funded_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (learner_id <> tutor_id)
);

create unique index escrows_request_uq
  on public.escrows(request_id)
  where request_id is not null;

create unique index escrows_offer_uq
  on public.escrows(offer_id)
  where offer_id is not null;

create index escrows_status_idx on public.escrows(status, created_at);

create table public.escrow_allocations (
  id uuid primary key default gen_random_uuid(),
  escrow_id uuid not null references public.escrows(id) on delete restrict,
  lesson_id uuid not null unique references public.lessons(id) on delete restrict,
  gross_amount_minor bigint not null check (gross_amount_minor > 0),
  refund_amount_minor bigint not null default 0 check (refund_amount_minor >= 0),
  platform_fee_minor bigint not null default 0 check (platform_fee_minor >= 0),
  tutor_net_amount_minor bigint not null default 0 check (tutor_net_amount_minor >= 0),
  status varchar(24) not null default 'held'
    check (status in ('held', 'disbursed', 'refunded', 'partially_refunded')),
  settlement_transaction_id uuid references public.ledger_transactions(id) on delete restrict,
  settled_at timestamptz,
  settlement_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    refund_amount_minor + platform_fee_minor + tutor_net_amount_minor
    <= gross_amount_minor
  ),
  check (
    status = 'held'
    or refund_amount_minor + platform_fee_minor + tutor_net_amount_minor = gross_amount_minor
  )
);

create index escrow_allocations_escrow_idx
  on public.escrow_allocations(escrow_id, status);

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  bank_code varchar(30),
  bank_name varchar(160) not null,
  account_number_ciphertext bytea not null,
  account_number_last4 varchar(8) not null,
  account_holder varchar(200) not null,
  verification_status varchar(20) not null default 'unverified'
    check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index bank_accounts_one_default_uq
  on public.bank_accounts(user_id)
  where is_default;

create index bank_accounts_user_idx on public.bank_accounts(user_id);

alter table public.bank_accounts
  add constraint bank_accounts_user_identity_key
  unique (id, user_id);

create table public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.users(id) on delete restrict,
  bank_account_id uuid not null references public.bank_accounts(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'VND',
  status varchar(20) not null default 'pending'
    check (status in ('pending', 'approved', 'processing', 'paid', 'rejected', 'failed')),
  hold_transaction_id uuid references public.ledger_transactions(id) on delete restrict,
  payout_transaction_id uuid references public.ledger_transactions(id) on delete restrict,
  provider_reference text,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  processed_at timestamptz,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payout_requests_tutor_status_idx
  on public.payout_requests(tutor_id, status, requested_at desc);

create index payout_requests_admin_queue_idx
  on public.payout_requests(status, requested_at)
  where status in ('pending', 'approved', 'processing');

alter table public.payout_requests
  add constraint payout_bank_account_owner_fk
  foreign key (bank_account_id, tutor_id)
  references public.bank_accounts(id, user_id)
  on delete restrict;

-- =========================================================
-- 10. Trust, Safety, Moderation & Appeals
-- =========================================================

create table public.issues (
  id uuid primary key default gen_random_uuid(),
  code varchar(40) not null unique,
  reporter_id uuid not null references public.users(id) on delete restrict,
  target_user_id uuid not null references public.users(id) on delete restrict,
  request_id uuid references public.tutoring_requests(id) on delete set null,
  lesson_id uuid references public.lessons(id) on delete set null,
  review_id uuid references public.lesson_reviews(id) on delete set null,
  category varchar(50) not null,
  priority varchar(16) not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  status varchar(20) not null default 'new'
    check (status in ('new', 'in_progress', 'resolved', 'dismissed')),
  description text not null,
  assigned_admin_id uuid references public.users(id) on delete set null,
  resolution_action varchar(80),
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.users(id) on delete set null,
  check (reporter_id <> target_user_id)
);

create index issues_queue_idx
  on public.issues(status, priority, created_at);

create index issues_target_idx
  on public.issues(target_user_id, created_at desc);

create table public.issue_evidence (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  submitted_by uuid not null references public.users(id) on delete restrict,
  kind varchar(16) not null check (kind in ('file', 'link')),
  storage_key text,
  external_url text,
  description text not null,
  mime_type varchar(120),
  size_bytes bigint check (size_bytes is null or size_bytes > 0),
  sha256 char(64),
  created_at timestamptz not null default now(),
  check (
    (kind = 'file' and storage_key is not null)
    or
    (kind = 'link' and external_url is not null)
  )
);

create index issue_evidence_issue_idx on public.issue_evidence(issue_id, created_at);

create table public.account_warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  issue_id uuid references public.issues(id) on delete set null,
  reason text not null,
  issued_by uuid references public.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  revoked_by uuid references public.users(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  check (revoked_at is null or revoked_at >= issued_at)
);

create index account_warnings_active_idx
  on public.account_warnings(user_id, issued_at desc)
  where revoked_at is null;

create table public.account_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  restriction_type varchar(40) not null
    check (restriction_type in (
      'full_suspension',
      'cannot_accept_classes',
      'cannot_post_classes',
      'appeal_only'
    )),
  reason text not null,
  source_issue_id uuid references public.issues(id) on delete set null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  lifted_by uuid references public.users(id) on delete set null,
  lifted_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  check (lifted_at is null or lifted_at >= starts_at)
);

create index account_restrictions_active_idx
  on public.account_restrictions(user_id, restriction_type, starts_at desc)
  where lifted_at is null;

create table public.appeals (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete restrict,
  appellant_id uuid not null references public.users(id) on delete restrict,
  reason varchar(40) not null
    check (reason in ('wrongful', 'misunderstanding', 'exceptional', 'other')),
  content text not null,
  truthful_declared boolean not null,
  status varchar(20) not null default 'pending'
    check (status in ('pending', 'in_review', 'accepted', 'rejected')),
  review_note text,
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (char_length(trim(content)) >= 20),
  check (truthful_declared = true)
);

create unique index appeals_one_active_per_issue_user_uq
  on public.appeals(issue_id, appellant_id)
  where status in ('pending', 'in_review');

create index appeals_queue_idx
  on public.appeals(status, created_at);

create table public.appeal_responses (
  id uuid primary key default gen_random_uuid(),
  appeal_id uuid not null references public.appeals(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete restrict,
  content text not null,
  truthful_declared boolean not null,
  created_at timestamptz not null default now(),
  unique (appeal_id, user_id),
  unique (id, appeal_id),
  check (char_length(trim(content)) >= 20),
  check (truthful_declared = true)
);

create index appeal_responses_appeal_idx
  on public.appeal_responses(appeal_id, created_at);

create table public.appeal_evidence (
  id uuid primary key default gen_random_uuid(),
  appeal_id uuid not null references public.appeals(id) on delete cascade,
  response_id uuid references public.appeal_responses(id) on delete cascade,
  submitted_by uuid not null references public.users(id) on delete restrict,
  kind varchar(16) not null check (kind in ('file', 'link')),
  storage_key text,
  external_url text,
  description text not null,
  mime_type varchar(120),
  size_bytes bigint check (size_bytes is null or size_bytes > 0),
  sha256 char(64),
  created_at timestamptz not null default now(),
  check (
    (kind = 'file' and storage_key is not null)
    or
    (kind = 'link' and external_url is not null)
  )
);

create index appeal_evidence_appeal_idx
  on public.appeal_evidence(appeal_id, created_at);

alter table public.appeal_evidence
  add constraint appeal_evidence_response_matches_appeal_fk
  foreign key (response_id, appeal_id)
  references public.appeal_responses(id, appeal_id)
  on delete cascade;

create table public.safety_events (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete restrict,
  tutor_id uuid not null references public.tutor_profiles(id) on delete restrict,
  event_type varchar(20) not null
    check (event_type in ('moving', 'checkin', 'checkout', 'sos')),
  latitude numeric(9,6),
  longitude numeric(9,6),
  location_text text,
  note text,
  emergency_contact varchar(100),
  created_at timestamptz not null default now(),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

alter table public.safety_events
  add constraint safety_events_tutor_matches_lesson_fk
  foreign key (lesson_id, tutor_id)
  references public.lessons(id, tutor_id)
  on delete restrict;

create index safety_events_lesson_idx
  on public.safety_events(lesson_id, created_at);

create index safety_events_sos_idx
  on public.safety_events(event_type, created_at desc)
  where event_type = 'sos';

create table public.safety_share_links (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete restrict,
  created_by uuid not null references public.users(id) on delete restrict,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create index safety_share_links_lesson_idx
  on public.safety_share_links(lesson_id, expires_at);

-- =========================================================
-- 11. Notifications & Audit
-- =========================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.users(id) on delete cascade,
  type varchar(50) not null,
  title varchar(200) not null,
  body text not null,
  action_url text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_recipient_unread_idx
  on public.notifications(recipient_id, created_at desc)
  where read_at is null;

create index notifications_recipient_time_idx
  on public.notifications(recipient_id, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.users(id) on delete set null,
  action varchar(100) not null,
  entity_type varchar(80),
  entity_id uuid,
  correlation_id uuid,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create index audit_logs_actor_time_idx
  on public.audit_logs(actor_user_id, created_at desc);

create index audit_logs_entity_idx
  on public.audit_logs(entity_type, entity_id, created_at desc);

create index audit_logs_correlation_idx
  on public.audit_logs(correlation_id)
  where correlation_id is not null;

-- =========================================================
-- 12. Domain integrity triggers
-- =========================================================

create or replace function public.enforce_domain_user_roles()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_role varchar(20);
begin
  if tg_table_name = 'learner_profiles' then
    select role into v_role from public.users where id = new.user_id;
    if v_role is distinct from 'learner' then
      raise exception 'learner_profiles.user_id must reference a learner user';
    end if;

  elsif tg_table_name = 'tutor_profiles' then
    select role into v_role from public.users where id = new.user_id;
    if v_role is distinct from 'tutor' then
      raise exception 'tutor_profiles.user_id must reference a tutor user';
    end if;

  elsif tg_table_name = 'class_posts' then
    select role into v_role from public.users where id = new.learner_id;
    if v_role is distinct from 'learner' then
      raise exception 'class_posts.learner_id must reference a learner user';
    end if;

  elsif tg_table_name = 'tutoring_requests' then
    select role into v_role from public.users where id = new.learner_id;
    if v_role is distinct from 'learner' then
      raise exception 'tutoring_requests.learner_id must reference a learner user';
    end if;

  elsif tg_table_name = 'commercial_offers' then
    select role into v_role from public.users where id = new.learner_user_id;
    if v_role is distinct from 'learner' then
      raise exception 'commercial_offers.learner_user_id must reference a learner user';
    end if;
    select role into v_role from public.users where id = new.tutor_user_id;
    if v_role is distinct from 'tutor' then
      raise exception 'commercial_offers.tutor_user_id must reference a tutor user';
    end if;

  elsif tg_table_name = 'payout_requests' then
    select role into v_role from public.users where id = new.tutor_id;
    if v_role is distinct from 'tutor' then
      raise exception 'payout_requests.tutor_id must reference a tutor user';
    end if;
  end if;

  return new;
end;
$$;

create trigger learner_profiles_role_trg
before insert or update of user_id on public.learner_profiles
for each row execute function public.enforce_domain_user_roles();

create trigger tutor_profiles_role_trg
before insert or update of user_id on public.tutor_profiles
for each row execute function public.enforce_domain_user_roles();

create trigger class_posts_role_trg
before insert or update of learner_id on public.class_posts
for each row execute function public.enforce_domain_user_roles();

create trigger tutoring_requests_role_trg
before insert or update of learner_id on public.tutoring_requests
for each row execute function public.enforce_domain_user_roles();

create trigger commercial_offers_role_trg
before insert or update of learner_user_id, tutor_user_id on public.commercial_offers
for each row execute function public.enforce_domain_user_roles();

create trigger payout_requests_role_trg
before insert or update of tutor_id on public.payout_requests
for each row execute function public.enforce_domain_user_roles();

create or replace function public.validate_selected_class_application()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.selected_application_id is not null
     and not exists (
       select 1
       from public.class_applications ca
       where ca.id = new.selected_application_id
         and ca.class_post_id = new.id
     ) then
    raise exception 'Selected class application must belong to the same class post';
  end if;
  return new;
end;
$$;

create trigger class_posts_selected_application_trg
before insert or update of selected_application_id on public.class_posts
for each row execute function public.validate_selected_class_application();

create or replace function public.validate_message_sender_participant()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.type <> 'system'
     and not exists (
       select 1
       from public.conversation_participants cp
       where cp.conversation_id = new.conversation_id
         and cp.user_id = new.sender_id
         and cp.left_at is null
     ) then
    raise exception 'Message sender must be an active conversation participant';
  end if;
  return new;
end;
$$;

create trigger messages_sender_participant_trg
before insert or update of conversation_id, sender_id, type on public.messages
for each row execute function public.validate_message_sender_participant();

create or replace function public.validate_offer_acceptance()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_slot_count integer;
  v_transitioning_to_accepted boolean := false;
  v_message_type varchar(20);
  v_message_sender uuid;
begin
  select type, sender_id
    into v_message_type, v_message_sender
  from public.messages
  where id = new.source_message_id
    and conversation_id = new.conversation_id;

  if not found
     or v_message_type <> 'custom_offer'
     or v_message_sender is distinct from new.tutor_user_id then
    raise exception 'Commercial offer must be backed by a custom_offer message sent by the tutor';
  end if;

  if tg_op = 'INSERT' then
    v_transitioning_to_accepted := (new.status = 'accepted');
  elsif tg_op = 'UPDATE' then
    v_transitioning_to_accepted := (new.status = 'accepted' and old.status is distinct from 'accepted');
  end if;

  if v_transitioning_to_accepted then
    select count(*)
      into v_slot_count
    from public.offer_session_slots
    where offer_id = new.id;

    if v_slot_count <> new.sessions_count then
      raise exception
        'Accepted commercial offer % requires exactly % session slots; found %',
        new.id, new.sessions_count, v_slot_count;
    end if;

    new.accepted_at := coalesce(new.accepted_at, now());
  end if;
  return new;
end;
$$;

create trigger commercial_offers_acceptance_trg
before insert or update of status on public.commercial_offers
for each row execute function public.validate_offer_acceptance();

create or replace function public.validate_lesson_review_participants()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_learner uuid;
  v_tutor_user uuid;
begin
  select l.learner_id, tp.user_id
    into v_learner, v_tutor_user
  from public.lessons l
  join public.tutor_profiles tp on tp.id = l.tutor_id
  where l.id = new.lesson_id;

  if not found then
    raise exception 'Lesson % does not exist', new.lesson_id;
  end if;

  if new.direction = 'learner_to_tutor' then
    if new.reviewer_id <> v_learner or new.reviewee_id <> v_tutor_user then
      raise exception 'learner_to_tutor review participants do not match lesson participants';
    end if;
  elsif new.direction = 'tutor_to_learner' then
    if new.reviewer_id <> v_tutor_user or new.reviewee_id <> v_learner then
      raise exception 'tutor_to_learner review participants do not match lesson participants';
    end if;
  end if;

  return new;
end;
$$;

create trigger lesson_reviews_participants_trg
before insert or update of lesson_id, reviewer_id, reviewee_id, direction
on public.lesson_reviews
for each row execute function public.validate_lesson_review_participants();

create or replace function public.validate_appeal_actor()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_target uuid;
  v_reporter uuid;
begin
  select target_user_id, reporter_id
    into v_target, v_reporter
  from public.issues
  where id = new.issue_id;

  if not found then
    raise exception 'Issue % does not exist', new.issue_id;
  end if;

  if tg_table_name = 'appeals' then
    if new.appellant_id <> v_target then
      raise exception 'Only the reported/target user may open an appeal';
    end if;
  elsif tg_table_name = 'appeal_responses' then
    if new.user_id not in (v_target, v_reporter) then
      raise exception 'Appeal response user must be a party to the issue';
    end if;
  end if;

  return new;
end;
$$;

create trigger appeals_actor_trg
before insert or update of issue_id, appellant_id on public.appeals
for each row execute function public.validate_appeal_actor();

create or replace function public.validate_appeal_response_actor()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_issue uuid;
  v_target uuid;
  v_reporter uuid;
begin
  select a.issue_id
    into v_issue
  from public.appeals a
  where a.id = new.appeal_id;

  if not found then
    raise exception 'Appeal % does not exist', new.appeal_id;
  end if;

  select target_user_id, reporter_id
    into v_target, v_reporter
  from public.issues
  where id = v_issue;

  if new.user_id not in (v_target, v_reporter) then
    raise exception 'Appeal response user must be a party to the issue';
  end if;

  return new;
end;
$$;

create trigger appeal_responses_actor_trg
before insert or update of appeal_id, user_id on public.appeal_responses
for each row execute function public.validate_appeal_response_actor();

create or replace function public.validate_escrow_participants()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_learner uuid;
  v_tutor_user uuid;
begin
  if new.request_id is not null then
    select tr.learner_id, tp.user_id
      into v_learner, v_tutor_user
    from public.tutoring_requests tr
    join public.tutor_profiles tp on tp.id = tr.tutor_id
    where tr.id = new.request_id;

    if not found
       or new.learner_id <> v_learner
       or new.tutor_id <> v_tutor_user then
      raise exception 'Escrow participants must match tutoring request participants';
    end if;
  end if;

  if new.offer_id is not null then
    select co.learner_user_id, co.tutor_user_id
      into v_learner, v_tutor_user
    from public.commercial_offers co
    where co.id = new.offer_id;

    if not found
       or new.learner_id <> v_learner
       or new.tutor_id <> v_tutor_user then
      raise exception 'Escrow participants must match commercial offer participants';
    end if;
  end if;

  return new;
end;
$$;

create trigger escrows_participants_trg
before insert or update of learner_id, tutor_id, request_id, offer_id
on public.escrows
for each row execute function public.validate_escrow_participants();

create or replace function public.validate_escrow_allocation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_request uuid;
  v_escrow_request uuid;
begin
  select request_id into v_request
  from public.lessons
  where id = new.lesson_id;

  select request_id into v_escrow_request
  from public.escrows
  where id = new.escrow_id;

  if v_escrow_request is not null and v_request is distinct from v_escrow_request then
    raise exception 'Escrow allocation lesson must belong to escrow tutoring request';
  end if;

  return new;
end;
$$;

create trigger escrow_allocations_link_trg
before insert or update of escrow_id, lesson_id
on public.escrow_allocations
for each row execute function public.validate_escrow_allocation();

create or replace function public.assert_escrow_allocation_total()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_escrow_id uuid;
  v_total bigint;
  v_allocated bigint;
  v_status varchar(24);
begin
  if tg_op = 'DELETE' then
    v_escrow_id := old.escrow_id;
  else
    v_escrow_id := new.escrow_id;
  end if;

  select total_amount_minor, status
    into v_total, v_status
  from public.escrows
  where id = v_escrow_id;

  if not found or v_status = 'pending_funding' then
    return null;
  end if;

  select coalesce(sum(gross_amount_minor), 0)
    into v_allocated
  from public.escrow_allocations
  where escrow_id = v_escrow_id;

  if v_allocated <> v_total then
    raise exception
      'Escrow % allocations total % does not equal escrow total %',
      v_escrow_id, v_allocated, v_total;
  end if;

  return null;
end;
$$;

create constraint trigger escrow_allocations_total_trg
after insert or update or delete on public.escrow_allocations
deferrable initially deferred
for each row execute function public.assert_escrow_allocation_total();

create or replace function public.assert_escrow_has_complete_allocations()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_allocated bigint;
  v_needs_check boolean := false;
begin
  if tg_op = 'INSERT' then
    v_needs_check := (new.status <> 'pending_funding');
  elsif tg_op = 'UPDATE' then
    v_needs_check := (
      new.status <> 'pending_funding'
      and (
        old.status is distinct from new.status
        or old.total_amount_minor is distinct from new.total_amount_minor
      )
    );
  end if;

  if v_needs_check then
    select coalesce(sum(gross_amount_minor), 0)
      into v_allocated
    from public.escrow_allocations
    where escrow_id = new.id;

    if v_allocated <> new.total_amount_minor then
      raise exception
        'Escrow % cannot enter status % until allocations equal total amount',
        new.id, new.status;
    end if;
  end if;

  return null;
end;
$$;

create constraint trigger escrows_allocation_total_trg
after insert or update on public.escrows
deferrable initially deferred
for each row execute function public.assert_escrow_has_complete_allocations();

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'audit_logs are append-only';
end;
$$;

create trigger audit_logs_immutable_trg
before update or delete on public.audit_logs
for each row execute function public.prevent_audit_log_mutation();

-- =========================================================
-- 13. updated_at triggers
-- =========================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'users',
    'learner_profiles',
    'user_addresses',
    'subjects',
    'education_levels',
    'locations',
    'tutor_profiles',
    'tutor_availability_slots',
    'tutor_verification_documents',
    'class_posts',
    'class_applications',
    'commercial_offers',
    'tutoring_requests',
    'lessons',
    'lesson_reviews',
    'financial_accounts',
    'payment_intents',
    'escrows',
    'escrow_allocations',
    'bank_accounts',
    'payout_requests',
    'issues',
    'appeals'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at_trg',
      t
    );
  end loop;
end
$$;

-- =========================================================
-- 14. Optional helper views for backend reporting
--    Security-invoker: permissions/RLS are evaluated as caller.
-- =========================================================

create view public.financial_account_balances
with (security_invoker = true)
as
select
  fa.id as financial_account_id,
  fa.owner_user_id,
  fa.account_type,
  fa.currency,
  coalesce(sum(le.amount_minor) filter (where lt.status = 'posted'), 0)::bigint as balance_minor
from public.financial_accounts fa
left join public.ledger_entries le
  on le.financial_account_id = fa.id
left join public.ledger_transactions lt
  on lt.id = le.transaction_id
group by fa.id, fa.owner_user_id, fa.account_type, fa.currency;

create view public.tutor_review_metrics
with (security_invoker = true)
as
select
  tp.id as tutor_id,
  count(lr.id) filter (
    where lr.direction = 'learner_to_tutor'
      and lr.moderation_status = 'approved'
  )::bigint as review_count,
  avg(lr.rating) filter (
    where lr.direction = 'learner_to_tutor'
      and lr.moderation_status = 'approved'
  )::numeric(4,2) as average_rating
from public.tutor_profiles tp
left join public.users u on u.id = tp.user_id
left join public.lesson_reviews lr on lr.reviewee_id = u.id
group by tp.id;

-- =========================================================
-- 15. Supabase security posture: backend-only business DB
-- =========================================================
-- public is an exposed schema in Supabase Data API. We keep RLS enabled
-- and remove anon/authenticated table privileges. service_role/postgres
-- remains server-side only.

do $$
declare
  t text;
begin
  foreach t in array array[
    'users',
    'auth_identities',
    'learner_profiles',
    'user_addresses',
    'subjects',
    'education_levels',
    'locations',
    'tutor_profiles',
    'tutor_subjects',
    'tutor_levels',
    'tutor_formats',
    'tutor_service_areas',
    'tutor_availability_slots',
    'tutor_verification_documents',
    'saved_tutors',
    'platform_settings',
    'policy_versions',
    'class_posts',
    'class_post_schedule_slots',
    'class_applications',
    'conversations',
    'conversation_participants',
    'messages',
    'commercial_offers',
    'offer_session_slots',
    'tutoring_requests',
    'request_subjects',
    'request_levels',
    'request_formats',
    'request_locations',
    'request_schedule_slots',
    'lessons',
    'lesson_reschedules',
    'lesson_cancellations',
    'lesson_learning_records',
    'lesson_materials',
    'homework_submissions',
    'lesson_reviews',
    'financial_accounts',
    'ledger_transactions',
    'ledger_entries',
    'payment_intents',
    'escrows',
    'escrow_allocations',
    'bank_accounts',
    'payout_requests',
    'issues',
    'issue_evidence',
    'account_warnings',
    'account_restrictions',
    'appeals',
    'appeal_responses',
    'appeal_evidence',
    'safety_events',
    'safety_share_links',
    'notifications',
    'audit_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all privileges on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end
$$;

revoke all privileges on table public.financial_account_balances from anon, authenticated;
revoke all privileges on table public.tutor_review_metrics from anon, authenticated;
grant select on public.financial_account_balances to service_role;
grant select on public.tutor_review_metrics to service_role;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

-- Future objects created by postgres in public should not become browser-accessible.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;

alter default privileges for role postgres in schema public
  grant execute on functions to service_role;

commit;
