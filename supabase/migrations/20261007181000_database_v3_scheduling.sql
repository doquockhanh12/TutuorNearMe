-- TutorNearMe Database V3.0 / 02 - Scheduling, arbitrary session duration, and concurrency safety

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
    'tutor_profiles', 'tutor_offerings', 'tutor_availability_slots',
    'class_posts', 'class_post_schedule_slots', 'class_applications',
    'tutoring_requests', 'request_schedule_slots', 'lessons'
  ] loop
    if to_regclass('public.' || t) is null then
      raise exception 'V3 scheduling preflight failed: missing public.%', t;
    end if;
  end loop;

  if to_regclass('public.confirmed_schedule_slots') is not null then
    raise exception 'V3 scheduling objects already exist; do not re-run this migration';
  end if;

  if exists (select 1 from public.tutoring_requests where status = 'accepted') then
    raise exception 'V3 scheduling requires explicit backfill/migration of existing accepted tutoring requests before applying this release';
  end if;
  if exists (select 1 from public.lessons where status in ('scheduled', 'in_progress')) then
    raise exception 'V3 scheduling cannot safely migrate active legacy lessons without confirmed schedule backfill';
  end if;
end
$$;

-- =========================================================
-- 1. Arbitrary session duration (not hard-coded 45/90)
-- =========================================================

-- Drop only CHECK constraints that mention session_minutes on these tables.
do $$
declare
  c record;
  rel regclass;
begin
  foreach rel in array array[
    'public.tutor_profiles'::regclass,
    'public.tutor_offerings'::regclass
  ] loop
    for c in
      select conname
      from pg_constraint
      where conrelid = rel
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%session_minutes%'
    loop
      execute format('alter table %s drop constraint %I', rel, c.conname);
    end loop;
  end loop;
end
$$;

alter table public.tutor_profiles
  add constraint tutor_profiles_session_minutes_v3_ck
  check (session_minutes between 15 and 480);

alter table public.tutor_offerings
  add constraint tutor_offerings_session_minutes_v3_ck
  check (session_minutes is null or session_minutes between 15 and 480);

-- Learner/class side gets the same arbitrary duration concept.
alter table public.class_posts
  add column session_minutes smallint;

-- Backfill from class schedule slots only when all slots for a class have one
-- consistent whole-minute duration inside the supported technical range.
with slot_durations as (
  select
    cpss.class_post_id,
    min(extract(epoch from (cpss.ends_at - cpss.starts_at)) / 60.0) as min_minutes,
    max(extract(epoch from (cpss.ends_at - cpss.starts_at)) / 60.0) as max_minutes,
    count(*) as slot_count
  from public.class_post_schedule_slots cpss
  group by cpss.class_post_id
), usable as (
  select class_post_id, min_minutes::smallint as minutes
  from slot_durations
  where slot_count > 0
    and min_minutes = max_minutes
    and min_minutes = trunc(min_minutes)
    and min_minutes between 15 and 480
)
update public.class_posts cp
set session_minutes = u.minutes
from usable u
where cp.id = u.class_post_id
  and cp.session_minutes is null;

-- Do not silently invent durations for legacy rows.
do $$
begin
  if exists (select 1 from public.class_posts where session_minutes is null) then
    raise exception
      'V3 scheduling requires class_posts.session_minutes. Populate legacy class posts with their real duration before re-running the migration.';
  end if;
end
$$;

alter table public.class_posts
  alter column session_minutes set not null,
  add constraint class_posts_session_minutes_v3_ck
    check (session_minutes between 15 and 480);

-- =========================================================
-- 2. Tutor availability remains tutor-created concrete sessions
-- =========================================================

alter table public.tutor_availability_slots
  add column session_minutes_snapshot smallint,
  add column invalidated_at timestamptz,
  add column invalidated_reason varchar(40),
  add column invalidated_by_request_id uuid references public.tutoring_requests(id) on delete set null;

-- Existing slots must already represent usable whole-minute sessions.
do $$
begin
  if exists (
    select 1
    from public.tutor_availability_slots
    where extract(epoch from (ends_at - starts_at)) / 60.0 <> trunc(extract(epoch from (ends_at - starts_at)) / 60.0)
       or extract(epoch from (ends_at - starts_at)) / 60.0 not between 15 and 480
  ) then
    raise exception 'Existing tutor availability contains non-whole-minute or out-of-range durations';
  end if;
end
$$;

update public.tutor_availability_slots
set session_minutes_snapshot = (extract(epoch from (ends_at - starts_at)) / 60)::smallint
where session_minutes_snapshot is null;

alter table public.tutor_availability_slots
  alter column session_minutes_snapshot set not null,
  add constraint tutor_availability_session_minutes_v3_ck
    check (session_minutes_snapshot between 15 and 480),
  add constraint tutor_availability_invalidation_v3_ck
    check (
      (status = 'invalidated' and invalidated_at is not null and invalidated_reason is not null)
      or status <> 'invalidated'
    );

-- Expand status to include invalidated.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.tutor_availability_slots'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%available%cancelled%'
  loop
    execute format('alter table public.tutor_availability_slots drop constraint %I', c.conname);
  end loop;
end
$$;

alter table public.tutor_availability_slots
  add constraint tutor_availability_status_v3_ck
  check (status in ('available', 'cancelled', 'invalidated'));

create or replace function public.validate_tutor_availability_duration_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_profile_minutes smallint;
  v_actual_minutes numeric;
begin
  v_actual_minutes := extract(epoch from (new.ends_at - new.starts_at)) / 60.0;

  if new.ends_at <= new.starts_at then
    raise exception 'Availability ends_at must be later than starts_at';
  end if;

  if v_actual_minutes <> trunc(v_actual_minutes)
     or v_actual_minutes not between 15 and 480 then
    raise exception 'Availability duration must be a whole number of minutes between 15 and 480';
  end if;

  if tg_op = 'INSERT' and new.session_minutes_snapshot is null then
    select session_minutes
      into v_profile_minutes
    from public.tutor_profiles
    where id = new.tutor_id;

    if not found then
      raise exception 'Tutor profile does not exist';
    end if;

    new.session_minutes_snapshot := v_profile_minutes;
  end if;

  if new.session_minutes_snapshot is distinct from v_actual_minutes::smallint then
    raise exception 'Tutor availability duration must equal its session_minutes_snapshot';
  end if;

  if tg_op = 'INSERT' and new.status = 'available' then
    select session_minutes
      into v_profile_minutes
    from public.tutor_profiles
    where id = new.tutor_id;

    if new.session_minutes_snapshot is distinct from v_profile_minutes then
      raise exception 'New tutor availability must use the tutor current profile session_minutes';
    end if;
  end if;

  return new;
end;
$$;

create trigger tutor_availability_duration_v3_trg
before insert or update of tutor_id, starts_at, ends_at, session_minutes_snapshot, status
on public.tutor_availability_slots
for each row execute function public.validate_tutor_availability_duration_v3();

-- =========================================================
-- 3. Class schedule slots must equal the learner-selected duration
-- =========================================================
create or replace function public.validate_class_post_schedule_duration_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_minutes smallint;
  v_actual numeric;
begin
  if new.ends_at <= new.starts_at then
    raise exception 'Class schedule ends_at must be later than starts_at';
  end if;

  select session_minutes into v_minutes
  from public.class_posts
  where id = new.class_post_id;

  if not found then
    raise exception 'Class post does not exist';
  end if;

  v_actual := extract(epoch from (new.ends_at - new.starts_at)) / 60.0;

  if v_actual <> trunc(v_actual)
     or v_actual::smallint is distinct from v_minutes then
    raise exception 'Class schedule slot duration must equal class_posts.session_minutes';
  end if;

  return new;
end;
$$;

create trigger class_post_schedule_duration_v3_trg
before insert or update of class_post_id, starts_at, ends_at
on public.class_post_schedule_slots
for each row execute function public.validate_class_post_schedule_duration_v3();

create or replace function public.guard_class_schedule_after_selection_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_class_post_id uuid;
begin
  v_class_post_id := case when tg_op = 'DELETE' then old.class_post_id else new.class_post_id end;

  if exists (
    select 1 from public.class_applications ca
    where ca.class_post_id = v_class_post_id
      and ca.status = 'selected'
  )
  or exists (
    select 1 from public.tutoring_requests tr
    where tr.class_post_id = v_class_post_id
      and tr.status = 'accepted'
  ) then
    raise exception 'Class schedule is immutable after a tutor is selected/accepted; use the reschedule workflow';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger class_post_schedule_guard_v3_trg
before insert or update or delete on public.class_post_schedule_slots
for each row execute function public.guard_class_schedule_after_selection_v3();

create or replace function public.guard_class_post_session_minutes_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.session_minutes is distinct from old.session_minutes then
    if exists (
      select 1 from public.class_applications ca
      where ca.class_post_id = new.id and ca.status = 'selected'
    )
    or exists (
      select 1 from public.tutoring_requests tr
      where tr.class_post_id = new.id and tr.status = 'accepted'
    ) then
      raise exception 'Class session duration is immutable after a tutor is selected/accepted; use the reschedule workflow';
    end if;

    if exists (
      select 1
      from public.class_post_schedule_slots s
      where s.class_post_id = new.id
        and (extract(epoch from (s.ends_at - s.starts_at)) / 60)::smallint <> new.session_minutes
    ) then
      raise exception 'Update or recreate class schedule slots before changing class_posts.session_minutes';
    end if;
  end if;

  return new;
end;
$$;

create trigger class_posts_session_minutes_guard_v3_trg
before update of session_minutes on public.class_posts
for each row execute function public.guard_class_post_session_minutes_v3();

-- Validate any existing class schedule rows against the newly backfilled duration.
do $$
begin
  if exists (
    select 1
    from public.class_post_schedule_slots s
    join public.class_posts cp on cp.id = s.class_post_id
    where extract(epoch from (s.ends_at - s.starts_at)) / 60.0 <> trunc(extract(epoch from (s.ends_at - s.starts_at)) / 60.0)
       or (extract(epoch from (s.ends_at - s.starts_at)) / 60)::smallint <> cp.session_minutes
  ) then
    raise exception 'Existing class schedule slot duration does not match class_posts.session_minutes';
  end if;
end
$$;

alter table public.class_post_schedule_slots
  add constraint class_post_schedule_no_overlap_v3
  exclude using gist (
    class_post_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  );

-- =========================================================
-- 4. Schedule provenance: who is searching determines the source of truth
-- =========================================================
alter table public.request_schedule_slots
  add column source_tutor_availability_slot_id uuid references public.tutor_availability_slots(id) on delete set null,
  add column source_class_post_schedule_slot_id uuid references public.class_post_schedule_slots(id) on delete set null,
  add column source_offer_session_slot_id uuid references public.offer_session_slots(id) on delete set null;

-- Backfill provenance for active legacy pending requests only when the source can
-- be derived exactly; never invent a schedule source.
update public.request_schedule_slots rss
set source_tutor_availability_slot_id = tas.id
from public.tutoring_requests tr
join public.tutor_availability_slots tas
  on tas.tutor_id = tr.tutor_id
 and tas.status = 'available'
where rss.request_id = tr.id
  and tr.status = 'pending'
  and tr.source_type = 'direct'
  and tas.starts_at = rss.starts_at
  and tas.ends_at = rss.ends_at
  and rss.source_tutor_availability_slot_id is null;

update public.request_schedule_slots rss
set source_class_post_schedule_slot_id = cpss.id
from public.tutoring_requests tr
join public.class_post_schedule_slots cpss
  on cpss.class_post_id = tr.class_post_id
where rss.request_id = tr.id
  and tr.status = 'pending'
  and tr.source_type = 'class_application'
  and cpss.starts_at = rss.starts_at
  and cpss.ends_at = rss.ends_at
  and rss.source_class_post_schedule_slot_id is null;

update public.request_schedule_slots rss
set source_offer_session_slot_id = oss.id
from public.tutoring_requests tr
join public.offer_session_slots oss
  on oss.offer_id = tr.commercial_offer_id
where rss.request_id = tr.id
  and tr.status = 'pending'
  and tr.source_type = 'chat_offer'
  and oss.starts_at = rss.starts_at
  and oss.ends_at = rss.ends_at
  and rss.source_offer_session_slot_id is null;

do $$
begin
  if exists (
    select 1
    from public.request_schedule_slots rss
    join public.tutoring_requests tr on tr.id = rss.request_id
    where tr.status = 'pending'
      and (
        (tr.source_type = 'direct' and rss.source_tutor_availability_slot_id is null)
        or (tr.source_type = 'class_application' and rss.source_class_post_schedule_slot_id is null)
        or (tr.source_type = 'chat_offer' and rss.source_offer_session_slot_id is null)
      )
  ) then
    raise exception 'V3 scheduling cannot infer an exact source slot for one or more pending request schedules; resolve those requests before migration';
  end if;
end
$$;

create or replace function public.validate_request_schedule_source_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_request record;
  v_source record;
begin
  select tr.source_type, tr.tutor_id, tr.class_post_id, tr.commercial_offer_id
  into v_request
  from public.tutoring_requests tr
  where tr.id = new.request_id;

  if not found then
    raise exception 'Request schedule tutoring request does not exist';
  end if;

  if v_request.source_type = 'direct' then
    if new.source_tutor_availability_slot_id is null
       or new.source_class_post_schedule_slot_id is not null
       or new.source_offer_session_slot_id is not null then
      raise exception 'Direct learner request must reference exactly one tutor availability slot';
    end if;

    select tutor_id, starts_at, ends_at, status
    into v_source
    from public.tutor_availability_slots
    where id = new.source_tutor_availability_slot_id;

    if not found
       or v_source.tutor_id is distinct from v_request.tutor_id
       or v_source.status <> 'available'
       or v_source.starts_at is distinct from new.starts_at
       or v_source.ends_at is distinct from new.ends_at then
      raise exception 'Direct request schedule must exactly match an available tutor-created session';
    end if;

  elsif v_request.source_type = 'class_application' then
    if new.source_class_post_schedule_slot_id is null
       or new.source_tutor_availability_slot_id is not null
       or new.source_offer_session_slot_id is not null then
      raise exception 'Class-application request must reference exactly one class schedule slot';
    end if;

    select class_post_id, starts_at, ends_at
    into v_source
    from public.class_post_schedule_slots
    where id = new.source_class_post_schedule_slot_id;

    if not found
       or v_source.class_post_id is distinct from v_request.class_post_id
       or v_source.starts_at is distinct from new.starts_at
       or v_source.ends_at is distinct from new.ends_at then
      raise exception 'Class-application request schedule must exactly match the class schedule';
    end if;

  elsif v_request.source_type = 'chat_offer' then
    if new.source_offer_session_slot_id is null
       or new.source_tutor_availability_slot_id is not null
       or new.source_class_post_schedule_slot_id is not null then
      raise exception 'Chat-offer request must reference exactly one offer session slot';
    end if;

    select offer_id, starts_at, ends_at
    into v_source
    from public.offer_session_slots
    where id = new.source_offer_session_slot_id;

    if not found
       or v_source.offer_id is distinct from v_request.commercial_offer_id
       or v_source.starts_at is distinct from new.starts_at
       or v_source.ends_at is distinct from new.ends_at then
      raise exception 'Chat-offer request schedule must exactly match the accepted offer session slot';
    end if;
  end if;

  return new;
end;
$$;

create trigger request_schedule_source_v3_trg
before insert or update of
  request_id, starts_at, ends_at,
  source_tutor_availability_slot_id,
  source_class_post_schedule_slot_id,
  source_offer_session_slot_id
on public.request_schedule_slots
for each row execute function public.validate_request_schedule_source_v3();

-- No in-place edits or deletes of a request slot that has already been booked.
create or replace function public.guard_booked_request_schedule_slot_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.confirmed_schedule_slots css
    where css.source_request_schedule_slot_id = old.id
  ) then
    if tg_op = 'DELETE' then
      raise exception 'Booked source request schedule cannot be deleted';
    end if;
    if new.starts_at is distinct from old.starts_at
       or new.ends_at is distinct from old.ends_at
       or new.request_id is distinct from old.request_id
       or new.source_tutor_availability_slot_id is distinct from old.source_tutor_availability_slot_id
       or new.source_class_post_schedule_slot_id is distinct from old.source_class_post_schedule_slot_id
       or new.source_offer_session_slot_id is distinct from old.source_offer_session_slot_id
       or new.status is distinct from old.status then
      raise exception 'Booked source request schedule cannot be modified';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- This trigger is installed AFTER confirmed_schedule_slots is defined below.
create or replace function public.class_schedule_fits_tutor_availability_v3(
  p_class_post_id uuid,
  p_tutor_id uuid
)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select
    exists (
      select 1
      from public.class_post_schedule_slots cpss
      where cpss.class_post_id = p_class_post_id
    )
    and not exists (
      select 1
      from public.class_post_schedule_slots cpss
      where cpss.class_post_id = p_class_post_id
        and not exists (
          select 1
          from public.tutor_availability_slots tas
          where tas.tutor_id = p_tutor_id
            and tas.status = 'available'
            and tas.starts_at <= cpss.starts_at
            and tas.ends_at >= cpss.ends_at
        )
    );
$$;

create or replace function public.validate_class_application_schedule_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status in ('submitted', 'selected')
     and not public.class_schedule_fits_tutor_availability_v3(new.class_post_id, new.tutor_id) then
    raise exception 'Tutor availability does not fully cover every required class schedule slot';
  end if;

  return new;
end;
$$;

create trigger class_applications_schedule_v3_trg
before insert or update of class_post_id, tutor_id, status
on public.class_applications
for each row execute function public.validate_class_application_schedule_v3();

-- =========================================================
-- 5. Confirmed schedule is the single booking authority
--    Pending requests/applications DO NOT occupy time.
-- =========================================================
create table public.confirmed_schedule_slots (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.tutoring_requests(id) on delete restrict,
  tutor_id uuid not null references public.tutor_profiles(id) on delete restrict,
  learner_id uuid not null references public.users(id) on delete restrict,
  source_type varchar(24) not null
    check (source_type in ('direct', 'class_application', 'chat_offer')),
  source_tutor_availability_slot_id uuid references public.tutor_availability_slots(id) on delete set null,
  source_class_post_schedule_slot_id uuid references public.class_post_schedule_slots(id) on delete set null,
  source_request_schedule_slot_id uuid references public.request_schedule_slots(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  session_minutes_snapshot smallint not null,
  status varchar(20) not null default 'confirmed'
    check (status in ('confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancellation_reason text,
  check (ends_at > starts_at),
  check (session_minutes_snapshot between 15 and 480),
  check (
    (status = 'confirmed' and cancelled_at is null)
    or (status = 'cancelled' and cancelled_at is not null)
  )
);

alter table public.confirmed_schedule_slots
  add constraint confirmed_schedule_no_tutor_overlap
  exclude using gist (
    tutor_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status = 'confirmed');

alter table public.confirmed_schedule_slots
  add constraint confirmed_schedule_no_learner_overlap
  exclude using gist (
    learner_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status = 'confirmed');

-- A request slot can produce at most one confirmed booking, including history.
create unique index confirmed_schedule_source_request_slot_v3_uq
  on public.confirmed_schedule_slots(source_request_schedule_slot_id)
  where source_request_schedule_slot_id is not null;

create index confirmed_schedule_request_idx
  on public.confirmed_schedule_slots(request_id, starts_at);

create index confirmed_schedule_tutor_idx
  on public.confirmed_schedule_slots(tutor_id, starts_at)
  where status = 'confirmed';

create index confirmed_schedule_learner_idx
  on public.confirmed_schedule_slots(learner_id, starts_at)
  where status = 'confirmed';

create or replace function public.validate_confirmed_schedule_slot_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_request record;
  v_slot record;
  v_tutor_slot record;
  v_actual numeric;
begin
  select tr.learner_id, tr.tutor_id, tr.source_type, tr.class_post_id,
         tr.status, tr.commercial_offer_id
  into v_request
  from public.tutoring_requests tr
  where tr.id = new.request_id;

  if not found then
    raise exception 'Tutoring request does not exist';
  end if;

  -- Prevent a caller creating bookings unrelated to a pending acceptance.
  if tg_op = 'INSERT' and v_request.status <> 'pending' then
    raise exception 'Confirmed schedule can only be created while its tutoring request is pending';
  end if;
  if tg_op = 'INSERT' and new.status <> 'confirmed' then
    raise exception 'New booking must start in confirmed state';
  end if;

  if new.learner_id is distinct from v_request.learner_id
     or new.tutor_id is distinct from v_request.tutor_id
     or new.source_type is distinct from v_request.source_type then
    raise exception 'Confirmed schedule participants/source must match tutoring request';
  end if;

  v_actual := extract(epoch from (new.ends_at - new.starts_at)) / 60.0;
  if v_actual <> trunc(v_actual)
     or v_actual::smallint is distinct from new.session_minutes_snapshot then
    raise exception 'Confirmed schedule duration snapshot must equal the slot time interval';
  end if;

  if new.source_request_schedule_slot_id is null then
    raise exception 'Every confirmed slot must reference a request_schedule_slot';
  end if;

  select request_id, starts_at, ends_at, status,
         source_tutor_availability_slot_id,
         source_class_post_schedule_slot_id,
         source_offer_session_slot_id
  into v_slot
  from public.request_schedule_slots
  where id = new.source_request_schedule_slot_id;

  if not found or v_slot.request_id is distinct from new.request_id
     or v_slot.status not in ('proposed', 'confirmed')
     or v_slot.starts_at is distinct from new.starts_at
     or v_slot.ends_at is distinct from new.ends_at then
    raise exception 'Confirmed interval must EXACTLY match an active source request slot';
  end if;

  if v_request.source_type = 'direct' then
    if new.source_tutor_availability_slot_id is null
       or new.source_class_post_schedule_slot_id is not null
       or new.source_tutor_availability_slot_id is distinct from v_slot.source_tutor_availability_slot_id then
      raise exception 'Direct confirmation requires the exact tutor availability chosen by learner';
    end if;
    select tutor_id, starts_at, ends_at, status into v_tutor_slot
    from public.tutor_availability_slots
    where id = new.source_tutor_availability_slot_id;
    if not found or v_tutor_slot.tutor_id is distinct from new.tutor_id
       or v_tutor_slot.starts_at is distinct from new.starts_at
       or v_tutor_slot.ends_at is distinct from new.ends_at
       or v_tutor_slot.status <> 'available' then
      raise exception 'Direct confirmation source tutor slot is no longer available';
    end if;
  elsif v_request.source_type = 'class_application' then
    if new.source_class_post_schedule_slot_id is null
       or new.source_tutor_availability_slot_id is not null
       or new.source_class_post_schedule_slot_id is distinct from v_slot.source_class_post_schedule_slot_id then
      raise exception 'Class confirmation requires the exact source class slot';
    end if;
    if not exists (
      select 1 from public.class_post_schedule_slots c
      where c.id = new.source_class_post_schedule_slot_id
        and c.class_post_id = v_request.class_post_id
        and c.starts_at = new.starts_at and c.ends_at = new.ends_at
    ) then
      raise exception 'Confirmed class slot differs from learner class schedule';
    end if;
    -- Check coverage once, before the first insert invalidates availability.
    -- All other slots in THIS request must be inserted inside the same transaction
    -- before status can become accepted (full-set validator below).
    if not exists (
      select 1 from public.confirmed_schedule_slots c
      where c.request_id = new.request_id and c.status = 'confirmed'
    ) and not public.class_schedule_fits_tutor_availability_v3(v_request.class_post_id, new.tutor_id) then
      raise exception 'Tutor no longer covers the full learner class schedule';
    end if;
  elsif v_request.source_type = 'chat_offer' then
    if new.source_tutor_availability_slot_id is not null
       or new.source_class_post_schedule_slot_id is not null
       or v_slot.source_offer_session_slot_id is null then
      raise exception 'Chat offer confirmation requires an offer session as request source';
    end if;
    if not exists (
      select 1 from public.offer_session_slots o
      where o.id = v_slot.source_offer_session_slot_id
        and o.offer_id = v_request.commercial_offer_id
        and o.starts_at = new.starts_at and o.ends_at = new.ends_at
    ) then
      raise exception 'Confirmed chat-offer slot must match a source offer session';
    end if;
  else
    raise exception 'Unknown source_type %', v_request.source_type;
  end if;

  -- Lock one tutor row to serialize acceptance with availability edits and
  -- application validation. EXCLUDE constraints remain the final race barrier.
  perform 1 from public.tutor_profiles where id = new.tutor_id for update;
  return new;
end;
$$;

create trigger request_schedule_booked_immutable_v3_trg
before update or delete on public.request_schedule_slots
for each row execute function public.guard_booked_request_schedule_slot_v3();

create trigger confirmed_schedule_validate_v3_trg
before insert or update of
  request_id, tutor_id, learner_id, source_type,
  source_tutor_availability_slot_id,
  source_class_post_schedule_slot_id,
  source_request_schedule_slot_id,
  starts_at, ends_at, session_minutes_snapshot, status
on public.confirmed_schedule_slots
for each row execute function public.validate_confirmed_schedule_slot_v3();

create or replace function public.guard_confirmed_schedule_mutation_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Confirmed schedule rows are historical records and cannot be deleted';
  end if;

  if old.status = 'confirmed' then
    if new.request_id is distinct from old.request_id
       or new.tutor_id is distinct from old.tutor_id
       or new.learner_id is distinct from old.learner_id
       or new.source_type is distinct from old.source_type
       or new.source_tutor_availability_slot_id is distinct from old.source_tutor_availability_slot_id
       or new.source_class_post_schedule_slot_id is distinct from old.source_class_post_schedule_slot_id
       or new.source_request_schedule_slot_id is distinct from old.source_request_schedule_slot_id
       or new.starts_at is distinct from old.starts_at
       or new.ends_at is distinct from old.ends_at
       or new.session_minutes_snapshot is distinct from old.session_minutes_snapshot then
      raise exception 'Confirmed schedule identity/time is immutable; cancel and create a new schedule row for rescheduling';
    end if;

    if new.status not in ('confirmed', 'cancelled') then
      raise exception 'Invalid confirmed schedule status transition';
    end if;
    if new.status = 'cancelled' and old.status <> 'cancelled' then
      if nullif(btrim(new.cancellation_reason), '') is null or new.cancelled_at is null then
        raise exception 'Cancelling a confirmed schedule requires timestamp and reason';
      end if;
      if exists (
        select 1 from public.tutoring_requests tr
        where tr.id = new.request_id and tr.status = 'accepted'
      ) then
        raise exception 'Cancel tutoring request before cancelling confirmed schedule';
      end if;
      if exists (
        select 1 from public.lessons l
        where l.confirmed_schedule_slot_id = new.id
          and l.status in ('scheduled','in_progress')
      ) then
        raise exception 'Active lesson must be cancelled/rescheduled before booking slot can be cancelled';
      end if;
    end if;
  elsif old.status = 'cancelled' and new is distinct from old then
    raise exception 'Cancelled confirmed schedule row is immutable';
  end if;

  return new;
end;
$$;

create trigger confirmed_schedule_guard_v3_trg
before update or delete on public.confirmed_schedule_slots
for each row execute function public.guard_confirmed_schedule_mutation_v3();

-- =========================================================
-- 6. Accepting a schedule invalidates the WHOLE overlapping tutor slot.
--    It never auto-splits or restores leftover availability.
-- =========================================================
create or replace function public.invalidate_overlapping_tutor_availability_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = 'confirmed'
     and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') then
    update public.tutor_availability_slots tas
    set status = 'invalidated',
        invalidated_at = now(),
        invalidated_reason = 'accepted_schedule_overlap',
        invalidated_by_request_id = new.request_id,
        updated_at = now()
    where tas.tutor_id = new.tutor_id
      and tas.status = 'available'
      and tstzrange(tas.starts_at, tas.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)');
  end if;

  return new;
end;
$$;

create trigger confirmed_schedule_invalidate_availability_v3_trg
after insert or update of status
on public.confirmed_schedule_slots
for each row execute function public.invalidate_overlapping_tutor_availability_v3();

-- =========================================================
-- 7. Pending items remain allowed to overlap; once another schedule wins,
--    overlapping pending items become schedule_conflict.
-- =========================================================

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.tutoring_requests'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%pending%accepted%rejected%cancelled%'
  loop
    execute format('alter table public.tutoring_requests drop constraint %I', c.conname);
  end loop;

  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.class_applications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%submitted%selected%rejected%withdrawn%expired%'
  loop
    execute format('alter table public.class_applications drop constraint %I', c.conname);
  end loop;
end
$$;

alter table public.tutoring_requests
  add constraint tutoring_requests_status_v3_ck
  check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'schedule_conflict'));

alter table public.class_applications
  add constraint class_applications_status_v3_ck
  check (status in ('submitted', 'selected', 'rejected', 'withdrawn', 'expired', 'schedule_conflict'));

create or replace function public.reconcile_pending_schedule_after_availability_change_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- Direct learner requests point to a concrete tutor-created availability slot.
  update public.tutoring_requests tr
  set status = 'schedule_conflict',
      updated_at = now()
  where tr.tutor_id = new.tutor_id
    and tr.source_type = 'direct'
    and tr.status = 'pending'
    and (new.invalidated_by_request_id is null or tr.id <> new.invalidated_by_request_id)
    and exists (
      select 1
      from public.request_schedule_slots rss
      where rss.request_id = tr.id
        and rss.source_tutor_availability_slot_id = new.id
        and (
          new.status <> 'available'
          or rss.starts_at is distinct from new.starts_at
          or rss.ends_at is distinct from new.ends_at
        )
    );

  -- A submitted class application remains viable only while all class slots are
  -- fully covered by some currently available tutor sessions.
  update public.class_applications ca
  set status = 'schedule_conflict',
      updated_at = now()
  where ca.tutor_id = new.tutor_id
    and ca.status = 'submitted'
    and (
      new.invalidated_by_request_id is null
      or not exists (
        select 1
        from public.tutoring_requests tr
        where tr.id = new.invalidated_by_request_id
          and tr.class_application_id = ca.id
      )
    )
    and not public.class_schedule_fits_tutor_availability_v3(ca.class_post_id, ca.tutor_id);

  return new;
end;
$$;

create trigger tutor_availability_reconcile_pending_v3_trg
after update of status, starts_at, ends_at
on public.tutor_availability_slots
for each row execute function public.reconcile_pending_schedule_after_availability_change_v3();

create or replace function public.reconcile_class_applications_after_class_schedule_change_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_class_post_id uuid;
begin
  v_class_post_id := case when tg_op = 'DELETE' then old.class_post_id else new.class_post_id end;

  update public.class_applications ca
  set status = 'schedule_conflict',
      updated_at = now()
  where ca.class_post_id = v_class_post_id
    and ca.status = 'submitted'
    and not public.class_schedule_fits_tutor_availability_v3(ca.class_post_id, ca.tutor_id);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger class_post_schedule_reconcile_applications_v3_trg
after insert or update or delete on public.class_post_schedule_slots
for each row execute function public.reconcile_class_applications_after_class_schedule_change_v3();

create or replace function public.mark_overlapping_pending_schedule_conflicts_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status <> 'confirmed' then
    return new;
  end if;

  -- Direct/chat tutoring requests whose proposed schedule overlaps the newly confirmed time.
  update public.tutoring_requests tr
  set status = 'schedule_conflict',
      updated_at = now()
  where tr.tutor_id = new.tutor_id
    and tr.id <> new.request_id
    and tr.status = 'pending'
    and exists (
      select 1
      from public.request_schedule_slots rss
      where rss.request_id = tr.id
        and rss.status in ('proposed', 'confirmed')
        and tstzrange(rss.starts_at, rss.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
    );

  -- Tutor applications to classes whose required class schedule overlaps.
  update public.class_applications ca
  set status = 'schedule_conflict',
      updated_at = now()
  where ca.tutor_id = new.tutor_id
    and ca.status = 'submitted'
    and not exists (
      select 1
      from public.tutoring_requests tr
      where tr.id = new.request_id
        and tr.class_application_id = ca.id
    )
    and exists (
      select 1
      from public.class_post_schedule_slots cpss
      where cpss.class_post_id = ca.class_post_id
        and tstzrange(cpss.starts_at, cpss.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
    );

  return new;
end;
$$;

create trigger confirmed_schedule_mark_conflicts_v3_trg
after insert or update of status
on public.confirmed_schedule_slots
for each row execute function public.mark_overlapping_pending_schedule_conflicts_v3();

-- An accepted request must already have at least one confirmed schedule row.
create or replace function public.require_schedule_before_request_accept_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    -- EXACT set equality. Every requested slot must be confirmed once,
    -- and no confirmed slot may come from outside that request slot set.
    if not exists (select 1 from public.request_schedule_slots rss where rss.request_id = new.id)
       or exists (
         select 1 from public.request_schedule_slots rss
         where rss.request_id = new.id
           and rss.status not in ('proposed', 'confirmed')
       )
       or exists (
         select 1 from public.request_schedule_slots rss
         where rss.request_id = new.id and rss.status in ('proposed', 'confirmed')
           and not exists (
             select 1 from public.confirmed_schedule_slots css
             where css.source_request_schedule_slot_id = rss.id
               and css.request_id = new.id and css.status = 'confirmed'
           )
       )
       or exists (
         select 1 from public.confirmed_schedule_slots css
         where css.request_id = new.id and css.status = 'confirmed'
           and not exists (
             select 1 from public.request_schedule_slots rss
             where rss.id = css.source_request_schedule_slot_id
               and rss.request_id = new.id and rss.status in ('proposed', 'confirmed')
           )
       ) then
      raise exception 'Accept requires exactly one confirmed slot for EVERY active request schedule slot';
    end if;
    if new.source_type = 'class_application' and exists (
      select 1 from public.class_post_schedule_slots cpss
      where cpss.class_post_id = new.class_post_id
        and not exists (
          select 1 from public.confirmed_schedule_slots css
          where css.request_id = new.id and css.status = 'confirmed'
            and css.source_class_post_schedule_slot_id = cpss.id
        )
    ) then
      raise exception 'All class schedule slots must be confirmed before acceptance';
    end if;
  end if;

  return new;
end;
$$;

create trigger tutoring_requests_require_schedule_v3_trg
before update of status on public.tutoring_requests
for each row execute function public.require_schedule_before_request_accept_v3();

-- =========================================================
-- 8. Lessons must fit a confirmed schedule for the same request.
--    Existing lesson overlap constraints remain in place as a second barrier.
-- =========================================================
alter table public.lessons
  add column confirmed_schedule_slot_id uuid references public.confirmed_schedule_slots(id) on delete restrict;

create unique index lessons_confirmed_schedule_slot_uq
  on public.lessons(confirmed_schedule_slot_id)
  where confirmed_schedule_slot_id is not null;

create or replace function public.validate_lesson_confirmed_schedule_v3()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_slot record;
begin
  if new.confirmed_schedule_slot_id is null then
    if new.status in ('scheduled', 'in_progress') or tg_op = 'INSERT' then
      raise exception 'Every new or active lesson must reference a confirmed schedule slot';
    end if;
    -- Completed/cancelled/no-show legacy lessons retain historic rows.
    return new;
  end if;

  select request_id, tutor_id, learner_id, starts_at, ends_at, status
  into v_slot
  from public.confirmed_schedule_slots
  where id = new.confirmed_schedule_slot_id;

  if not found
     or v_slot.status <> 'confirmed'
     or v_slot.request_id is distinct from new.request_id
     or v_slot.tutor_id is distinct from new.tutor_id
     or v_slot.learner_id is distinct from new.learner_id
     or v_slot.starts_at is distinct from new.starts_at
     or v_slot.ends_at is distinct from new.ends_at then
    raise exception 'Lesson must exactly match its confirmed schedule slot';
  end if;

  return new;
end;
$$;

-- Re-check when status changes from cancelled to active on legacy lessons.
drop trigger if exists lessons_confirmed_schedule_v3_trg on public.lessons;
create trigger lessons_confirmed_schedule_v3_trg
before insert or update of confirmed_schedule_slot_id, request_id, tutor_id, learner_id,
  starts_at, ends_at, status
on public.lessons
for each row execute function public.validate_lesson_confirmed_schedule_v3();

alter table public.confirmed_schedule_slots enable row level security;

commit;
