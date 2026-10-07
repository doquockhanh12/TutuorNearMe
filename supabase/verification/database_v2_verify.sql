-- TutorNearMe Database v2 structural verification
-- Run after applying 20261007141000_database_v2_learning_marketplace.sql

begin;
set search_path = public, extensions;

do $$
declare
  t text;
  v_count integer;
begin
  -- Required v2 tables.
  foreach t in array array[
    'disciplines',
    'discipline_topics',
    'skill_levels',
    'tutor_offerings',
    'tutor_offering_topics',
    'tutor_offering_education_levels',
    'tutor_offering_skill_levels',
    'tutor_offering_formats',
    'class_post_topics',
    'class_post_education_levels',
    'class_post_skill_levels',
    'request_topics',
    'request_skill_levels',
    'location_versions',
    'location_changes'
  ]
  loop
    if to_regclass('public.' || t) is null then
      raise exception 'VERIFY: missing public.%', t;
    end if;
  end loop;

  -- New source-of-truth columns.
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'class_posts'
      and column_name = 'discipline_id' and is_nullable = 'NO'
  ) then
    raise exception 'VERIFY: class_posts.discipline_id must exist and be NOT NULL';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'commercial_offers'
      and column_name = 'discipline_id' and is_nullable = 'NO'
  ) then
    raise exception 'VERIFY: commercial_offers.discipline_id must exist and be NOT NULL';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tutoring_requests'
      and column_name = 'discipline_id' and is_nullable = 'NO'
  ) then
    raise exception 'VERIFY: tutoring_requests.discipline_id must exist and be NOT NULL';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'lessons'
      and column_name = 'discipline_id' and is_nullable = 'NO'
  ) then
    raise exception 'VERIFY: lessons.discipline_id must exist and be NOT NULL';
  end if;

  -- Legacy exact subject fields must be nullable on new flows.
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name in ('class_posts', 'commercial_offers', 'lessons')
      and column_name = 'subject_id' and is_nullable = 'NO'
  ) then
    raise exception 'VERIFY: legacy subject_id is still NOT NULL on a v2 flow table';
  end if;

  -- Seed sanity.
  select count(*) into v_count from public.disciplines where is_active;
  if v_count < 15 then
    raise exception 'VERIFY: expected at least 15 active disciplines, found %', v_count;
  end if;

  select count(*) into v_count from public.skill_levels where is_active;
  if v_count <> 4 then
    raise exception 'VERIFY: expected 4 active skill levels, found %', v_count;
  end if;

  -- Atomic education levels: parent groups must not be selectable.
  if exists (
    select 1 from public.education_levels
    where code in ('PRIMARY', 'MIDDLE', 'HIGH', 'UNIVERSITY')
      and is_selectable
  ) then
    raise exception 'VERIFY: academic parent groups must not be selectable';
  end if;

  if exists (
    select 1 from public.education_levels
    where code in ('UNIVERSITY_YEAR_1','UNIVERSITY_YEAR_2','UNIVERSITY_YEAR_3','UNIVERSITY_YEAR_4')
      and not is_selectable
  ) then
    raise exception 'VERIFY: university year leaves must be selectable';
  end if;

  -- No persisted topic may cross discipline boundaries.
  if exists (
    select 1
    from public.tutor_offering_topics x
    join public.tutor_offerings o on o.id = x.offering_id
    join public.discipline_topics dt on dt.id = x.topic_id
    where o.discipline_id <> dt.discipline_id
  ) then
    raise exception 'VERIFY: tutor offering topic discipline mismatch';
  end if;

  if exists (
    select 1
    from public.class_post_topics x
    join public.class_posts cp on cp.id = x.class_post_id
    join public.discipline_topics dt on dt.id = x.topic_id
    where cp.discipline_id <> dt.discipline_id
  ) then
    raise exception 'VERIFY: class-post topic discipline mismatch';
  end if;

  -- Exactly one current location version per seeded location.
  if exists (
    select location_id
    from public.location_versions
    where valid_to is null
    group by location_id
    having count(*) <> 1
  ) then
    raise exception 'VERIFY: location current-version uniqueness failed';
  end if;

  -- New v2 tables must have RLS enabled.
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = any(array[
        'disciplines','discipline_topics','skill_levels','tutor_offerings',
        'tutor_offering_topics','tutor_offering_education_levels',
        'tutor_offering_skill_levels','tutor_offering_formats',
        'class_post_topics','class_post_education_levels','class_post_skill_levels',
        'request_topics','request_skill_levels','location_versions','location_changes'
      ])
      and c.relrowsecurity is not true
  ) then
    raise exception 'VERIFY: one or more v2 tables do not have RLS enabled';
  end if;

  -- Prisma-risk guard: no v2 table introduces custom/extension column types.
  if exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = any(array[
        'disciplines','discipline_topics','skill_levels','tutor_offerings',
        'tutor_offering_topics','tutor_offering_education_levels',
        'tutor_offering_skill_levels','tutor_offering_formats',
        'class_post_topics','class_post_education_levels','class_post_skill_levels',
        'request_topics','request_skill_levels','location_versions','location_changes'
      ])
      and c.data_type = 'USER-DEFINED'
  ) then
    raise exception 'VERIFY: v2 introduced a user-defined/custom column type that may require Prisma Unsupported()';
  end if;
end
$$;

rollback;
