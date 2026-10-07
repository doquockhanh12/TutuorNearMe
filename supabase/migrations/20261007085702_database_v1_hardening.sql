-- TutorNearMe Database v1 hardening
-- Apply only after:
--   20261006043000_tutornearme_schema.sql
--   20261006043100_tutornearme_seed.sql
--
-- Goals:
--   1) Make Supabase Auth the only authentication source of truth.
--   2) Close structural/domain integrity gaps before NestJS writes production data.
--   3) Keep SQL migrations as the database source of truth.
--   4) Make the schema safe for Prisma introspection.

begin;

set search_path = public, extensions;

-- =========================================================
-- 0. Preflight: this project has not started production auth yet.
--    Abort rather than silently deleting legacy credential data.
-- =========================================================

do $$
begin
  if exists (
    select 1
    from public.auth_identities
    limit 1
  ) then
    raise exception
      'Database v1 hardening aborted: public.auth_identities contains data. Migrate identities before switching fully to Supabase Auth.';
  end if;

  if exists (
    select 1
    from public.users
    where password_hash is not null
    limit 1
  ) then
    raise exception
      'Database v1 hardening aborted: public.users.password_hash contains data. Migrate credentials before switching fully to Supabase Auth.';
  end if;

  if exists (
    select 1
    from public.users
    where auth_user_id is null
    limit 1
  ) then
    raise exception
      'Database v1 hardening aborted: every public.users row must have auth_user_id before Supabase Auth becomes authoritative.';
  end if;
end
$$;

-- =========================================================
-- 1. Authentication ownership
--    Supabase Auth owns credentials/provider identities.
--    public.users owns TutorNearMe domain/profile data.
-- =========================================================

drop table public.auth_identities;

alter table public.users
  drop column password_hash;

alter table public.users
  drop constraint if exists users_auth_user_id_fkey;

alter table public.users
  alter column auth_user_id set not null;

alter table public.users
  add constraint users_auth_user_id_fkey
  foreign key (auth_user_id)
  references auth.users(id)
  on delete restrict;

-- =========================================================
-- 2. Missing updated_at triggers
-- =========================================================

drop trigger if exists platform_settings_set_updated_at_trg
  on public.platform_settings;

create trigger platform_settings_set_updated_at_trg
before update on public.platform_settings
for each row execute function public.set_updated_at();

drop trigger if exists lesson_learning_records_set_updated_at_trg
  on public.lesson_learning_records;

create trigger lesson_learning_records_set_updated_at_trg
before update on public.lesson_learning_records
for each row execute function public.set_updated_at();

-- =========================================================
-- 3. Versioned policy integrity
--    The same policy type must never have overlapping effective windows.
-- =========================================================

alter table public.policy_versions
  add constraint policy_versions_no_overlap
  exclude using gist (
    policy_type with =,
    tstzrange(effective_from, effective_to, '[)') with &&
  );

-- =========================================================
-- 4. Class-post address ownership
-- =========================================================

create or replace function public.validate_class_post_address_owner()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.address_id is not null
     and not exists (
       select 1
       from public.user_addresses ua
       where ua.id = new.address_id
         and ua.user_id = new.learner_id
     ) then
    raise exception
      'class_posts.address_id must belong to class_posts.learner_id';
  end if;

  return new;
end;
$$;

drop trigger if exists class_posts_address_owner_trg
  on public.class_posts;

create trigger class_posts_address_owner_trg
before insert or update of learner_id, address_id
on public.class_posts
for each row execute function public.validate_class_post_address_owner();

-- =========================================================
-- 5. Commercial offers
-- =========================================================

-- Prisma requires the full defining side of this composite 1:1 relation
-- to be unique.
alter table public.commercial_offers
  add constraint commercial_offers_source_message_conversation_uq
  unique (source_message_id, conversation_id);

-- Session slots belonging to the same offer must not overlap.
alter table public.offer_session_slots
  add constraint offer_session_slots_no_overlap
  exclude using gist (
    offer_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  );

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
  v_conversation_kind varchar(20);
  v_conversation_class_post uuid;
begin
  select
    m.type,
    m.sender_id,
    c.kind,
    c.class_post_id
  into
    v_message_type,
    v_message_sender,
    v_conversation_kind,
    v_conversation_class_post
  from public.messages m
  join public.conversations c
    on c.id = m.conversation_id
  where m.id = new.source_message_id
    and m.conversation_id = new.conversation_id;

  if not found
     or v_message_type <> 'custom_offer'
     or v_message_sender is distinct from new.tutor_user_id then
    raise exception
      'Commercial offer must be backed by a custom_offer message sent by the tutor in the same conversation';
  end if;

  if v_conversation_kind <> 'tutoring' then
    raise exception
      'Commercial offers are only allowed in tutoring conversations';
  end if;

  if new.class_post_id is distinct from v_conversation_class_post then
    raise exception
      'Commercial offer class_post_id must match the conversation class_post_id';
  end if;

  if tg_op = 'INSERT' then
    v_transitioning_to_accepted := (new.status = 'accepted');
  elsif tg_op = 'UPDATE' then
    v_transitioning_to_accepted :=
      (new.status = 'accepted' and old.status is distinct from 'accepted');
  end if;

  if v_transitioning_to_accepted then
    select count(*)
    into v_slot_count
    from public.offer_session_slots
    where offer_id = new.id;

    if v_slot_count <> new.sessions_count then
      raise exception
        'Accepted commercial offer % requires exactly % session slots; found %',
        new.id,
        new.sessions_count,
        v_slot_count;
    end if;

    new.accepted_at := coalesce(new.accepted_at, now());
  end if;

  if new.status = 'declined' and new.declined_at is null then
    new.declined_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists commercial_offers_acceptance_trg
  on public.commercial_offers;

create trigger commercial_offers_acceptance_trg
before insert or update of
  status,
  source_message_id,
  conversation_id,
  tutor_user_id,
  class_post_id,
  sessions_count
on public.commercial_offers
for each row execute function public.validate_offer_acceptance();

create or replace function public.guard_commercial_offer_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'pending' then
      raise exception
        'Commercial offer % in final status % cannot be deleted',
        old.id,
        old.status;
    end if;

    return old;
  end if;

  -- Final states are immutable. Pending offers may still be edited/withdrawn.
  if old.status <> 'pending' then
    if new.status is distinct from old.status
       or new.source_message_id is distinct from old.source_message_id
       or new.conversation_id is distinct from old.conversation_id
       or new.tutor_user_id is distinct from old.tutor_user_id
       or new.learner_user_id is distinct from old.learner_user_id
       or new.class_post_id is distinct from old.class_post_id
       or new.subject_id is distinct from old.subject_id
       or new.education_level_id is distinct from old.education_level_id
       or new.sessions_count is distinct from old.sessions_count
       or new.fee_per_session_minor is distinct from old.fee_per_session_minor
       or new.currency is distinct from old.currency
       or new.format is distinct from old.format
       or new.area_id is distinct from old.area_id
       or new.schedule_note is distinct from old.schedule_note
       or new.expires_at is distinct from old.expires_at then
      raise exception
        'Commercial offer % is immutable after leaving pending status',
        old.id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists commercial_offers_guard_trg
  on public.commercial_offers;

create trigger commercial_offers_guard_trg
before update or delete on public.commercial_offers
for each row execute function public.guard_commercial_offer_mutation();

create or replace function public.guard_offer_session_slot_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_offer_id uuid;
  v_offer_status varchar(20);
begin
  if tg_op = 'UPDATE' and new.offer_id is distinct from old.offer_id then
    raise exception
      'offer_session_slots.offer_id is immutable';
  end if;

  if tg_op = 'DELETE' then
    v_offer_id := old.offer_id;
  else
    v_offer_id := new.offer_id;
  end if;

  select status
  into v_offer_status
  from public.commercial_offers
  where id = v_offer_id;

  if not found then
    raise exception
      'Commercial offer % does not exist',
      v_offer_id;
  end if;

  if v_offer_status <> 'pending' then
    raise exception
      'Session slots for commercial offer % cannot change after the offer leaves pending status',
      v_offer_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists offer_session_slots_guard_trg
  on public.offer_session_slots;

create trigger offer_session_slots_guard_trg
before insert or update or delete on public.offer_session_slots
for each row execute function public.guard_offer_session_slot_mutation();

-- =========================================================
-- 6. Tutoring request source integrity
-- =========================================================

alter table public.tutoring_requests
  add constraint tutoring_requests_source_exact_ck
  check (
    (
      source_type = 'direct'
      and class_application_id is null
      and commercial_offer_id is null
    )
    or
    (
      source_type = 'class_application'
      and class_application_id is not null
      and commercial_offer_id is null
      and class_post_id is not null
    )
    or
    (
      source_type = 'chat_offer'
      and commercial_offer_id is not null
      and class_application_id is null
    )
  );

create unique index tutoring_requests_application_uq
  on public.tutoring_requests(class_application_id)
  where class_application_id is not null;

create or replace function public.validate_tutoring_request_source()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_application_post uuid;
  v_application_tutor uuid;
  v_application_fee bigint;
  v_application_currency char(3);
  v_application_status varchar(20);
  v_selected_application uuid;
  v_post_learner uuid;

  v_offer_learner uuid;
  v_offer_tutor_user uuid;
  v_offer_class_post uuid;
  v_offer_fee bigint;
  v_offer_currency char(3);
  v_offer_status varchar(20);
  v_request_tutor_user uuid;
begin
  if new.source_type = 'direct' then
    return new;
  end if;

  if new.source_type = 'class_application' then
    select
      ca.class_post_id,
      ca.tutor_id,
      ca.proposed_fee_minor,
      ca.currency,
      ca.status,
      cp.selected_application_id,
      cp.learner_id
    into
      v_application_post,
      v_application_tutor,
      v_application_fee,
      v_application_currency,
      v_application_status,
      v_selected_application,
      v_post_learner
    from public.class_applications ca
    join public.class_posts cp
      on cp.id = ca.class_post_id
    where ca.id = new.class_application_id;

    if not found
       or v_application_status <> 'selected'
       or v_selected_application is distinct from new.class_application_id
       or v_application_post is distinct from new.class_post_id
       or v_application_tutor is distinct from new.tutor_id
       or v_post_learner is distinct from new.learner_id
       or v_application_fee is distinct from new.fee_per_session_minor
       or v_application_currency is distinct from new.currency then
      raise exception
        'class_application tutoring request must match the selected application, learner, tutor, class post, fee, and currency';
    end if;

    return new;
  end if;

  if new.source_type = 'chat_offer' then
    select
      co.learner_user_id,
      co.tutor_user_id,
      co.class_post_id,
      co.fee_per_session_minor,
      co.currency,
      co.status,
      tp.user_id
    into
      v_offer_learner,
      v_offer_tutor_user,
      v_offer_class_post,
      v_offer_fee,
      v_offer_currency,
      v_offer_status,
      v_request_tutor_user
    from public.commercial_offers co
    join public.tutor_profiles tp
      on tp.id = new.tutor_id
    where co.id = new.commercial_offer_id;

    if not found
       or v_offer_status <> 'accepted'
       or v_offer_learner is distinct from new.learner_id
       or v_offer_tutor_user is distinct from v_request_tutor_user
       or v_offer_class_post is distinct from new.class_post_id
       or v_offer_fee is distinct from new.fee_per_session_minor
       or v_offer_currency is distinct from new.currency then
      raise exception
        'chat_offer tutoring request must match the accepted offer, learner, tutor, class post, fee, and currency';
    end if;

    return new;
  end if;

  raise exception
    'Unsupported tutoring request source_type %',
    new.source_type;
end;
$$;

drop trigger if exists tutoring_requests_source_integrity_trg
  on public.tutoring_requests;

create trigger tutoring_requests_source_integrity_trg
before insert or update of
  source_type,
  class_post_id,
  class_application_id,
  commercial_offer_id,
  learner_id,
  tutor_id,
  fee_per_session_minor,
  currency
on public.tutoring_requests
for each row execute function public.validate_tutoring_request_source();

-- Once a selected application has produced a request, its source facts become
-- historical and must not be rewritten.
create or replace function public.guard_selected_application_source()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
    from public.tutoring_requests tr
    where tr.class_application_id = old.id
  ) then
    if tg_op = 'DELETE' then
      raise exception
        'Selected class application % is referenced by a tutoring request and cannot be deleted',
        old.id;
    end if;

    if new.class_post_id is distinct from old.class_post_id
       or new.tutor_id is distinct from old.tutor_id
       or new.proposed_fee_minor is distinct from old.proposed_fee_minor
       or new.currency is distinct from old.currency
       or new.status is distinct from old.status then
      raise exception
        'Selected class application % is immutable after a tutoring request is created',
        old.id;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists class_applications_source_guard_trg
  on public.class_applications;

create trigger class_applications_source_guard_trg
before update or delete on public.class_applications
for each row execute function public.guard_selected_application_source();

-- =========================================================
-- 7. Lesson/request consistency
-- =========================================================

create or replace function public.validate_lesson_request_attributes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.request_schedule_slot_id is not null
     and not exists (
       select 1
       from public.request_schedule_slots rss
       where rss.id = new.request_schedule_slot_id
         and rss.request_id = new.request_id
     ) then
    raise exception
      'Lesson request_schedule_slot_id must belong to the same tutoring request';
  end if;

  if not exists (
    select 1
    from public.request_subjects rs
    where rs.request_id = new.request_id
      and rs.subject_id = new.subject_id
  ) then
    raise exception
      'Lesson subject must be one of the tutoring request subjects';
  end if;

  if exists (
    select 1
    from public.request_levels rl
    where rl.request_id = new.request_id
  )
  and (
    new.education_level_id is null
    or not exists (
      select 1
      from public.request_levels rl
      where rl.request_id = new.request_id
        and rl.education_level_id = new.education_level_id
    )
  ) then
    raise exception
      'Lesson education level must be one of the tutoring request levels';
  end if;

  if not exists (
    select 1
    from public.request_formats rf
    where rf.request_id = new.request_id
      and rf.format = new.format
  ) then
    raise exception
      'Lesson format must be one of the tutoring request formats';
  end if;

  if new.location_id is not null
     and exists (
       select 1
       from public.request_locations rl
       where rl.request_id = new.request_id
     )
     and not exists (
       select 1
       from public.request_locations rl
       where rl.request_id = new.request_id
         and rl.location_id = new.location_id
     ) then
    raise exception
      'Lesson location must be one of the tutoring request locations';
  end if;

  return new;
end;
$$;

drop trigger if exists lessons_request_attributes_trg
  on public.lessons;

create trigger lessons_request_attributes_trg
before insert or update of
  request_id,
  request_schedule_slot_id,
  subject_id,
  education_level_id,
  format,
  location_id
on public.lessons
for each row execute function public.validate_lesson_request_attributes();

-- =========================================================
-- 8. Lesson cancellation and review integrity
-- =========================================================

alter table public.lesson_cancellations
  alter column cancelled_by_user_id drop not null;

alter table public.lesson_cancellations
  add column cancellation_code varchar(40) not null default 'other';

alter table public.lesson_cancellations
  add constraint lesson_cancellations_code_ck
  check (
    cancellation_code in (
      'learner_cancelled',
      'tutor_cancelled',
      'learner_no_show',
      'tutor_no_show',
      'admin_cancelled',
      'system_cancelled',
      'other'
    )
  );

alter table public.lesson_cancellations
  add constraint lesson_cancellations_actor_presence_ck
  check (
    (
      cancelled_by_role = 'system'
      and cancelled_by_user_id is null
    )
    or
    (
      cancelled_by_role <> 'system'
      and cancelled_by_user_id is not null
    )
  );

create or replace function public.validate_lesson_cancellation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_learner uuid;
  v_tutor_user uuid;
  v_fee bigint;
  v_user_role varchar(20);
begin
  select
    l.learner_id,
    tp.user_id,
    l.fee_per_session_minor
  into
    v_learner,
    v_tutor_user,
    v_fee
  from public.lessons l
  join public.tutor_profiles tp
    on tp.id = l.tutor_id
  where l.id = new.lesson_id;

  if not found then
    raise exception
      'Lesson % does not exist',
      new.lesson_id;
  end if;

  if new.refund_amount_minor + new.tutor_compensation_minor > v_fee then
    raise exception
      'Cancellation refund + tutor compensation cannot exceed lesson fee';
  end if;

  if new.cancelled_by_role = 'learner'
     and new.cancelled_by_user_id is distinct from v_learner then
    raise exception
      'Learner cancellation actor must be the lesson learner';
  end if;

  if new.cancelled_by_role = 'tutor'
     and new.cancelled_by_user_id is distinct from v_tutor_user then
    raise exception
      'Tutor cancellation actor must be the lesson tutor';
  end if;

  if new.cancelled_by_role = 'admin' then
    select role
    into v_user_role
    from public.users
    where id = new.cancelled_by_user_id;

    if v_user_role is distinct from 'admin' then
      raise exception
        'Admin cancellation actor must reference an admin user';
    end if;
  end if;

  if new.cancelled_by_role = 'system'
     and new.cancelled_by_user_id is not null then
    raise exception
      'System cancellation must not reference a user';
  end if;

  return new;
end;
$$;

drop trigger if exists lesson_cancellations_integrity_trg
  on public.lesson_cancellations;

create trigger lesson_cancellations_integrity_trg
before insert or update on public.lesson_cancellations
for each row execute function public.validate_lesson_cancellation();

create or replace function public.validate_lesson_review_participants()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_learner uuid;
  v_tutor_user uuid;
  v_lesson_status varchar(20);
begin
  select
    l.learner_id,
    tp.user_id,
    l.status
  into
    v_learner,
    v_tutor_user,
    v_lesson_status
  from public.lessons l
  join public.tutor_profiles tp
    on tp.id = l.tutor_id
  where l.id = new.lesson_id;

  if not found then
    raise exception
      'Lesson % does not exist',
      new.lesson_id;
  end if;

  if v_lesson_status <> 'completed' then
    raise exception
      'Only completed lessons may be reviewed';
  end if;

  if new.direction = 'learner_to_tutor' then
    if new.reviewer_id <> v_learner
       or new.reviewee_id <> v_tutor_user then
      raise exception
        'learner_to_tutor review participants do not match lesson participants';
    end if;
  elsif new.direction = 'tutor_to_learner' then
    if new.reviewer_id <> v_tutor_user
       or new.reviewee_id <> v_learner then
      raise exception
        'tutor_to_learner review participants do not match lesson participants';
    end if;
  end if;

  return new;
end;
$$;

-- Existing trigger already points at this function. Recreate explicitly so the
-- final migration is self-documenting.
drop trigger if exists lesson_reviews_participants_trg
  on public.lesson_reviews;

create trigger lesson_reviews_participants_trg
before insert or update of
  lesson_id,
  reviewer_id,
  reviewee_id,
  direction
on public.lesson_reviews
for each row execute function public.validate_lesson_review_participants();

-- =========================================================
-- 9. Double-entry ledger hardening
-- =========================================================

alter table public.ledger_transactions
  add constraint ledger_transactions_posted_at_ck
  check (
    (status = 'posted' and posted_at is not null)
    or
    (status <> 'posted' and posted_at is null)
  );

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
  if tg_op = 'UPDATE'
     and new.transaction_id is distinct from old.transaction_id then
    raise exception
      'Ledger entries cannot be moved between transactions';
  end if;

  if tg_op = 'DELETE' then
    v_tx_id := old.transaction_id;
  else
    v_tx_id := new.transaction_id;
  end if;

  select
    status,
    currency
  into
    v_status,
    v_tx_currency
  from public.ledger_transactions
  where id = v_tx_id
  for update;

  if not found then
    raise exception
      'Ledger transaction % does not exist',
      v_tx_id;
  end if;

  if v_status in ('posted', 'voided') then
    raise exception
      'Ledger transaction % in status % is immutable',
      v_tx_id,
      v_status;
  end if;

  if tg_op <> 'DELETE' then
    select currency
    into v_account_currency
    from public.financial_accounts
    where id = new.financial_account_id;

    if not found then
      raise exception
        'Financial account % does not exist',
        new.financial_account_id;
    end if;

    if v_account_currency is distinct from v_tx_currency then
      raise exception
        'Ledger currency mismatch: transaction %, account %',
        v_tx_currency,
        v_account_currency;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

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
    if old.status in ('posted', 'voided') then
      raise exception
        'Ledger transaction % in status % cannot be deleted',
        old.id,
        old.status;
    end if;

    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception
        'Insert ledger transaction as pending, add balanced entries, then post or void it';
    end if;

    if new.posted_at is not null then
      raise exception
        'Pending ledger transaction cannot have posted_at';
    end if;

    return new;
  end if;

  if new.id is distinct from old.id
     or new.idempotency_key is distinct from old.idempotency_key
     or new.created_at is distinct from old.created_at then
    raise exception
      'Ledger transaction identity fields are immutable';
  end if;

  if old.status in ('posted', 'voided') then
    if new is distinct from old then
      raise exception
        'Ledger transaction % in status % is immutable',
        old.id,
        old.status;
    end if;

    return new;
  end if;

  if new.currency is distinct from old.currency
     and exists (
       select 1
       from public.ledger_entries le
       where le.transaction_id = new.id
     ) then
    raise exception
      'Ledger transaction currency cannot change after entries are added';
  end if;

  if new.status = 'posted' then
    select
      coalesce(sum(amount_minor), 0),
      count(*)
    into
      v_sum,
      v_count
    from public.ledger_entries
    where transaction_id = new.id;

    if v_count < 2 then
      raise exception
        'Ledger transaction % needs at least two entries before posting',
        new.id;
    end if;

    if v_sum <> 0 then
      raise exception
        'Ledger transaction % is not balanced; sum=%',
        new.id,
        v_sum;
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

-- Existing trigger names remain valid, but recreate them to make ordering and
-- ownership explicit.
drop trigger if exists ledger_entries_guard_trg
  on public.ledger_entries;

create trigger ledger_entries_guard_trg
before insert or update or delete on public.ledger_entries
for each row execute function public.guard_ledger_entry_mutation();

drop trigger if exists ledger_transactions_guard_trg
  on public.ledger_transactions;

create trigger ledger_transactions_guard_trg
before insert or update or delete on public.ledger_transactions
for each row execute function public.guard_ledger_transaction_posting();

-- =========================================================
-- 10. Escrow consistency
-- =========================================================

create or replace function public.validate_escrow_participants()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_request_learner uuid;
  v_request_tutor_user uuid;
  v_request_offer uuid;
  v_request_class_post uuid;
  v_request_currency char(3);

  v_offer_learner uuid;
  v_offer_tutor uuid;
  v_offer_class_post uuid;
  v_offer_currency char(3);
  v_offer_status varchar(20);
begin
  if new.request_id is not null then
    select
      tr.learner_id,
      tp.user_id,
      tr.commercial_offer_id,
      tr.class_post_id,
      tr.currency
    into
      v_request_learner,
      v_request_tutor_user,
      v_request_offer,
      v_request_class_post,
      v_request_currency
    from public.tutoring_requests tr
    join public.tutor_profiles tp
      on tp.id = tr.tutor_id
    where tr.id = new.request_id;

    if not found
       or new.learner_id is distinct from v_request_learner
       or new.tutor_id is distinct from v_request_tutor_user
       or new.class_post_id is distinct from v_request_class_post
       or new.currency is distinct from v_request_currency then
      raise exception
        'Escrow must match tutoring request participants, class post, and currency';
    end if;
  end if;

  if new.offer_id is not null then
    select
      co.learner_user_id,
      co.tutor_user_id,
      co.class_post_id,
      co.currency,
      co.status
    into
      v_offer_learner,
      v_offer_tutor,
      v_offer_class_post,
      v_offer_currency,
      v_offer_status
    from public.commercial_offers co
    where co.id = new.offer_id;

    if not found
       or v_offer_status <> 'accepted'
       or new.learner_id is distinct from v_offer_learner
       or new.tutor_id is distinct from v_offer_tutor
       or new.class_post_id is distinct from v_offer_class_post
       or new.currency is distinct from v_offer_currency then
      raise exception
        'Escrow must match an accepted commercial offer participants, class post, and currency';
    end if;
  end if;

  if new.request_id is not null
     and new.offer_id is not null
     and v_request_offer is distinct from new.offer_id then
    raise exception
      'Escrow request_id and offer_id must represent the same tutoring flow';
  end if;

  return new;
end;
$$;

drop trigger if exists escrows_participants_trg
  on public.escrows;

create trigger escrows_participants_trg
before insert or update of
  learner_id,
  tutor_id,
  request_id,
  offer_id,
  class_post_id,
  currency
on public.escrows
for each row execute function public.validate_escrow_participants();

create or replace function public.validate_escrow_allocation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_lesson_request uuid;
  v_lesson_fee bigint;
  v_lesson_currency char(3);

  v_escrow_request uuid;
  v_escrow_currency char(3);

  v_tx_status varchar(16);
  v_tx_currency char(3);
begin
  select
    request_id,
    fee_per_session_minor,
    currency
  into
    v_lesson_request,
    v_lesson_fee,
    v_lesson_currency
  from public.lessons
  where id = new.lesson_id;

  if not found then
    raise exception
      'Lesson % does not exist',
      new.lesson_id;
  end if;

  select
    request_id,
    currency
  into
    v_escrow_request,
    v_escrow_currency
  from public.escrows
  where id = new.escrow_id;

  if not found then
    raise exception
      'Escrow % does not exist',
      new.escrow_id;
  end if;

  if v_escrow_request is not null
     and v_lesson_request is distinct from v_escrow_request then
    raise exception
      'Escrow allocation lesson must belong to escrow tutoring request';
  end if;

  if new.gross_amount_minor is distinct from v_lesson_fee then
    raise exception
      'Escrow allocation gross amount must equal the lesson fee';
  end if;

  if v_lesson_currency is distinct from v_escrow_currency then
    raise exception
      'Escrow allocation lesson currency must match escrow currency';
  end if;

  if new.settlement_transaction_id is not null then
    select
      status,
      currency
    into
      v_tx_status,
      v_tx_currency
    from public.ledger_transactions
    where id = new.settlement_transaction_id;

    if not found
       or v_tx_status <> 'posted'
       or v_tx_currency is distinct from v_escrow_currency then
      raise exception
        'Escrow settlement transaction must be posted and use the escrow currency';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists escrow_allocations_link_trg
  on public.escrow_allocations;

create trigger escrow_allocations_link_trg
before insert or update of
  escrow_id,
  lesson_id,
  gross_amount_minor,
  settlement_transaction_id
on public.escrow_allocations
for each row execute function public.validate_escrow_allocation();

-- =========================================================
-- 11. Evidence storage shape
-- =========================================================

alter table public.issue_evidence
  add constraint issue_evidence_source_exact_ck
  check (
    (
      kind = 'file'
      and storage_key is not null
      and external_url is null
    )
    or
    (
      kind = 'link'
      and external_url is not null
      and storage_key is null
    )
  );

alter table public.appeal_evidence
  add constraint appeal_evidence_source_exact_ck
  check (
    (
      kind = 'file'
      and storage_key is not null
      and external_url is null
    )
    or
    (
      kind = 'link'
      and external_url is not null
      and storage_key is null
    )
  );

-- =========================================================
-- 12. Admin-reference integrity
--     System-owned actions remain represented by NULL.
-- =========================================================

create or replace function public.enforce_admin_actor_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_column text;
  v_actor uuid;
  v_role varchar(20);
begin
  foreach v_column in array tg_argv
  loop
    v_actor := nullif(to_jsonb(new) ->> v_column, '')::uuid;

    if v_actor is not null then
      select role
      into v_role
      from public.users
      where id = v_actor;

      if v_role is distinct from 'admin' then
        raise exception
          'Column % on %.% must reference an admin user',
          v_column,
          tg_table_schema,
          tg_table_name;
      end if;
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists tutor_profiles_admin_actor_trg
  on public.tutor_profiles;

create trigger tutor_profiles_admin_actor_trg
before insert or update of approved_by, rejected_by
on public.tutor_profiles
for each row execute function public.enforce_admin_actor_columns(
  'approved_by',
  'rejected_by'
);

drop trigger if exists class_posts_admin_actor_trg
  on public.class_posts;

create trigger class_posts_admin_actor_trg
before insert or update of moderated_by
on public.class_posts
for each row execute function public.enforce_admin_actor_columns(
  'moderated_by'
);

drop trigger if exists lesson_reviews_admin_actor_trg
  on public.lesson_reviews;

create trigger lesson_reviews_admin_actor_trg
before insert or update of moderated_by
on public.lesson_reviews
for each row execute function public.enforce_admin_actor_columns(
  'moderated_by'
);

drop trigger if exists payout_requests_admin_actor_trg
  on public.payout_requests;

create trigger payout_requests_admin_actor_trg
before insert or update of reviewed_by
on public.payout_requests
for each row execute function public.enforce_admin_actor_columns(
  'reviewed_by'
);

drop trigger if exists issues_admin_actor_trg
  on public.issues;

create trigger issues_admin_actor_trg
before insert or update of assigned_admin_id, resolved_by
on public.issues
for each row execute function public.enforce_admin_actor_columns(
  'assigned_admin_id',
  'resolved_by'
);

drop trigger if exists appeals_admin_actor_trg
  on public.appeals;

create trigger appeals_admin_actor_trg
before insert or update of reviewed_by
on public.appeals
for each row execute function public.enforce_admin_actor_columns(
  'reviewed_by'
);

drop trigger if exists platform_settings_admin_actor_trg
  on public.platform_settings;

create trigger platform_settings_admin_actor_trg
before insert or update of updated_by
on public.platform_settings
for each row execute function public.enforce_admin_actor_columns(
  'updated_by'
);

-- =========================================================
-- 13. Security posture after dropping auth_identities
-- =========================================================

revoke all privileges on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

commit;
