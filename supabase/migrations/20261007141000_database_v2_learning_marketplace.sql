-- TutorNearMe Database v2: structured learning marketplace
-- Prerequisites:
--   20261006043000_tutornearme_schema.sql
--   20261006043100_tutornearme_seed.sql
--   20261007085702_database_v1_hardening.sql
--
-- Design goals:
--   1) Replace an ever-growing exact-subject catalog with bounded disciplines.
--   2) Keep tutor-facing offering titles free-form while search/filter data stays structured.
--   3) Support academic levels, skill levels, learner age, formats, distance, and curated topics.
--   4) Make tutor offerings and learner class posts structurally symmetric for matching.
--   5) Keep exact addresses/coordinates private; expose distance only through backend APIs.
--   6) Keep administrative locations stable across renames/re-codes/merges/splits.
--   7) Remain safe for Prisma introspection: only standard PostgreSQL scalar column types,
--      simple PK/FK relations, and no new PostGIS/custom column types in this migration.
--
-- V1 subject tables/columns remain as nullable legacy compatibility fields. New API code
-- should use discipline/topic/level/offering fields instead.

begin;

set search_path = public, extensions;

-- =========================================================
-- 0. Preflight
-- =========================================================

do $$
declare
  required_table text;
begin
  foreach required_table in array array[
    'users',
    'user_addresses',
    'subjects',
    'education_levels',
    'locations',
    'tutor_profiles',
    'class_posts',
    'class_applications',
    'commercial_offers',
    'tutoring_requests',
    'request_subjects',
    'request_levels',
    'request_formats',
    'request_locations',
    'lessons'
  ]
  loop
    if to_regclass('public.' || required_table) is null then
      raise exception 'Database v2 preflight failed: missing public.%', required_table;
    end if;
  end loop;

  if to_regclass('public.disciplines') is not null
     or to_regclass('public.tutor_offerings') is not null then
    raise exception 'Database v2 objects already exist; do not re-run this migration';
  end if;
end
$$;

-- =========================================================
-- 1. Controlled taxonomy: disciplines + curated topics
-- =========================================================

create table public.disciplines (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null,
  slug varchar(140) not null unique,
  level_scheme varchar(20) not null
    check (level_scheme in ('academic', 'skill', 'mixed', 'none')),
  supports_age_filter boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index disciplines_active_sort_idx
  on public.disciplines(is_active, sort_order, name);

create table public.discipline_topics (
  id uuid primary key default gen_random_uuid(),
  discipline_id uuid not null references public.disciplines(id) on delete restrict,
  name varchar(140) not null,
  slug varchar(160) not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (discipline_id, slug)
);

create index discipline_topics_discovery_idx
  on public.discipline_topics(discipline_id, is_active, sort_order, name);

insert into public.disciplines
  (name, slug, level_scheme, supports_age_filter, sort_order)
values
  ('Toán học', 'toan-hoc', 'academic', false, 10),
  ('Vật lý', 'vat-ly', 'academic', false, 20),
  ('Hóa học', 'hoa-hoc', 'academic', false, 30),
  ('Sinh học', 'sinh-hoc', 'academic', false, 40),
  ('Ngữ văn', 'ngu-van', 'academic', false, 50),
  ('Lịch sử', 'lich-su', 'academic', false, 60),
  ('Địa lý', 'dia-ly', 'academic', false, 70),
  ('Ngoại ngữ', 'ngoai-ngu', 'mixed', true, 80),
  ('Tin học & Lập trình', 'tin-hoc-lap-trinh', 'mixed', true, 90),
  ('Kinh tế & Kinh doanh', 'kinh-te-kinh-doanh', 'mixed', true, 100),
  ('Âm nhạc', 'am-nhac', 'skill', true, 110),
  ('Hội họa & Mỹ thuật', 'hoi-hoa-my-thuat', 'skill', true, 120),
  ('Nhảy & Múa', 'nhay-mua', 'skill', true, 130),
  ('Thể thao', 'the-thao', 'skill', true, 140),
  ('Cờ & Tư duy', 'co-tu-duy', 'skill', true, 150),
  ('Kỹ năng học tập', 'ky-nang-hoc-tap', 'skill', true, 160),
  ('Kỹ năng mềm', 'ky-nang-mem', 'skill', true, 170),
  ('Thiết kế & Sáng tạo', 'thiet-ke-sang-tao', 'skill', true, 180),
  ('Nhiếp ảnh & Video', 'nhiep-anh-video', 'skill', true, 190)
on conflict (slug) do nothing;

-- Curated topics are intentionally bounded search facets, not free-form course titles.
insert into public.discipline_topics (discipline_id, name, slug, sort_order)
select d.id, v.name, v.slug, v.sort_order
from public.disciplines d
join (
  values
    ('toan-hoc', 'Toán phổ thông', 'toan-pho-thong', 10),
    ('toan-hoc', 'Toán tư duy', 'toan-tu-duy', 20),
    ('toan-hoc', 'Toán tính nhanh', 'toan-tinh-nhanh', 30),
    ('toan-hoc', 'Đại số', 'dai-so', 40),
    ('toan-hoc', 'Hình học', 'hinh-hoc', 50),
    ('toan-hoc', 'Giải tích', 'giai-tich', 60),
    ('toan-hoc', 'Xác suất & Thống kê', 'xac-suat-thong-ke', 70),

    ('vat-ly', 'Vật lý phổ thông', 'vat-ly-pho-thong', 10),
    ('vat-ly', 'Cơ học', 'co-hoc', 20),
    ('vat-ly', 'Điện & Điện tử', 'dien-dien-tu', 30),
    ('vat-ly', 'Nhiệt học', 'nhiet-hoc', 40),
    ('vat-ly', 'Quang học', 'quang-hoc', 50),
    ('vat-ly', 'Vật lý hiện đại', 'vat-ly-hien-dai', 60),

    ('hoa-hoc', 'Hóa học phổ thông', 'hoa-hoc-pho-thong', 10),
    ('hoa-hoc', 'Hóa đại cương', 'hoa-dai-cuong', 20),
    ('hoa-hoc', 'Hóa hữu cơ', 'hoa-huu-co', 30),
    ('hoa-hoc', 'Hóa vô cơ', 'hoa-vo-co', 40),
    ('hoa-hoc', 'Hóa phân tích', 'hoa-phan-tich', 50),

    ('sinh-hoc', 'Sinh học phổ thông', 'sinh-hoc-pho-thong', 10),
    ('sinh-hoc', 'Sinh học tế bào', 'sinh-hoc-te-bao', 20),
    ('sinh-hoc', 'Di truyền học', 'di-truyen-hoc', 30),
    ('sinh-hoc', 'Giải phẫu & Sinh lý', 'giai-phau-sinh-ly', 40),

    ('ngu-van', 'Ngữ văn phổ thông', 'ngu-van-pho-thong', 10),
    ('ngu-van', 'Đọc hiểu', 'doc-hieu', 20),
    ('ngu-van', 'Viết', 'viet', 30),
    ('ngu-van', 'Phân tích văn học', 'phan-tich-van-hoc', 40),

    ('lich-su', 'Lịch sử Việt Nam', 'lich-su-viet-nam', 10),
    ('lich-su', 'Lịch sử thế giới', 'lich-su-the-gioi', 20),
    ('lich-su', 'Lịch sử phổ thông', 'lich-su-pho-thong', 30),

    ('dia-ly', 'Địa lý tự nhiên', 'dia-ly-tu-nhien', 10),
    ('dia-ly', 'Địa lý kinh tế', 'dia-ly-kinh-te', 20),
    ('dia-ly', 'Địa lý phổ thông', 'dia-ly-pho-thong', 30),

    ('ngoai-ngu', 'Tiếng Anh', 'tieng-anh', 10),
    ('ngoai-ngu', 'Tiếng Trung', 'tieng-trung', 20),
    ('ngoai-ngu', 'Tiếng Nhật', 'tieng-nhat', 30),
    ('ngoai-ngu', 'Tiếng Hàn', 'tieng-han', 40),
    ('ngoai-ngu', 'Tiếng Pháp', 'tieng-phap', 50),
    ('ngoai-ngu', 'Tiếng Đức', 'tieng-duc', 60),
    ('ngoai-ngu', 'IELTS', 'ielts', 70),
    ('ngoai-ngu', 'TOEIC', 'toeic', 80),
    ('ngoai-ngu', 'TOEFL', 'toefl', 90),
    ('ngoai-ngu', 'HSK', 'hsk', 100),
    ('ngoai-ngu', 'JLPT', 'jlpt', 110),
    ('ngoai-ngu', 'TOPIK', 'topik', 120),

    ('tin-hoc-lap-trinh', 'Tin học cơ bản', 'tin-hoc-co-ban', 10),
    ('tin-hoc-lap-trinh', 'Nhập môn lập trình', 'nhap-mon-lap-trinh', 20),
    ('tin-hoc-lap-trinh', 'Python', 'python', 30),
    ('tin-hoc-lap-trinh', 'JavaScript', 'javascript', 40),
    ('tin-hoc-lap-trinh', 'Java', 'java', 50),
    ('tin-hoc-lap-trinh', 'C/C++', 'c-cpp', 60),
    ('tin-hoc-lap-trinh', 'Lập trình Web', 'lap-trinh-web', 70),
    ('tin-hoc-lap-trinh', 'Cơ sở dữ liệu & SQL', 'co-so-du-lieu-sql', 80),
    ('tin-hoc-lap-trinh', 'Cấu trúc dữ liệu & Giải thuật', 'cau-truc-du-lieu-giai-thuat', 90),

    ('kinh-te-kinh-doanh', 'Kinh tế vi mô', 'kinh-te-vi-mo', 10),
    ('kinh-te-kinh-doanh', 'Kinh tế vĩ mô', 'kinh-te-vi-mo-macro', 20),
    ('kinh-te-kinh-doanh', 'Kế toán', 'ke-toan', 30),
    ('kinh-te-kinh-doanh', 'Tài chính', 'tai-chinh', 40),
    ('kinh-te-kinh-doanh', 'Marketing', 'marketing', 50),

    ('am-nhac', 'Piano', 'piano', 10),
    ('am-nhac', 'Guitar', 'guitar', 20),
    ('am-nhac', 'Violin', 'violin', 30),
    ('am-nhac', 'Ukulele', 'ukulele', 40),
    ('am-nhac', 'Thanh nhạc', 'thanh-nhac', 50),
    ('am-nhac', 'Nhạc lý', 'nhac-ly', 60),

    ('hoi-hoa-my-thuat', 'Vẽ cơ bản', 've-co-ban', 10),
    ('hoi-hoa-my-thuat', 'Màu nước', 'mau-nuoc', 20),
    ('hoi-hoa-my-thuat', 'Sơn dầu', 'son-dau', 30),
    ('hoi-hoa-my-thuat', 'Digital Art', 'digital-art', 40),
    ('hoi-hoa-my-thuat', 'Manga & Anime', 'manga-anime', 50),
    ('hoi-hoa-my-thuat', 'Ký họa', 'ky-hoa', 60),

    ('nhay-mua', 'Hip Hop', 'hip-hop', 10),
    ('nhay-mua', 'Ballet', 'ballet', 20),
    ('nhay-mua', 'Contemporary', 'contemporary', 30),
    ('nhay-mua', 'K-Pop Dance', 'kpop-dance', 40),
    ('nhay-mua', 'Khiêu vũ', 'khieu-vu', 50),

    ('the-thao', 'Bơi', 'boi', 10),
    ('the-thao', 'Cầu lông', 'cau-long', 20),
    ('the-thao', 'Tennis', 'tennis', 30),
    ('the-thao', 'Bóng đá', 'bong-da', 40),
    ('the-thao', 'Bóng rổ', 'bong-ro', 50),
    ('the-thao', 'Võ thuật', 'vo-thuat', 60),

    ('co-tu-duy', 'Cờ vua', 'co-vua', 10),
    ('co-tu-duy', 'Cờ vây', 'co-vay', 20),
    ('co-tu-duy', 'Tư duy logic', 'tu-duy-logic', 30),

    ('ky-nang-hoc-tap', 'Phương pháp học', 'phuong-phap-hoc', 10),
    ('ky-nang-hoc-tap', 'Luyện thi', 'luyen-thi', 20),
    ('ky-nang-hoc-tap', 'Quản lý thời gian', 'quan-ly-thoi-gian', 30),

    ('ky-nang-mem', 'Giao tiếp', 'giao-tiep', 10),
    ('ky-nang-mem', 'Thuyết trình', 'thuyet-trinh', 20),
    ('ky-nang-mem', 'Nói trước công chúng', 'noi-truoc-cong-chung', 30),

    ('thiet-ke-sang-tao', 'Thiết kế đồ họa', 'thiet-ke-do-hoa', 10),
    ('thiet-ke-sang-tao', 'UI/UX', 'ui-ux', 20),
    ('thiet-ke-sang-tao', '3D', '3d', 30),

    ('nhiep-anh-video', 'Nhiếp ảnh', 'nhiep-anh', 10),
    ('nhiep-anh-video', 'Quay phim', 'quay-phim', 20),
    ('nhiep-anh-video', 'Dựng video', 'dung-video', 30)
) as v(discipline_slug, name, slug, sort_order)
  on v.discipline_slug = d.slug
on conflict (discipline_id, slug) do nothing;

-- =========================================================
-- 2. Skill levels + atomic education levels
-- =========================================================

create table public.skill_levels (
  id uuid primary key default gen_random_uuid(),
  code varchar(40) not null unique,
  name varchar(100) not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.skill_levels (code, name, sort_order)
values
  ('INTRO', 'Nhập môn', 10),
  ('BASIC', 'Cơ bản', 20),
  ('INTERMEDIATE', 'Trung cấp', 30),
  ('ADVANCED', 'Nâng cao', 40)
on conflict (code) do nothing;

alter table public.education_levels
  add column is_selectable boolean not null default true;

update public.education_levels
set is_selectable = false
where code in ('PRIMARY', 'MIDDLE', 'HIGH', 'UNIVERSITY');

update public.education_levels
set is_selectable = true
where code in ('PRESCHOOL', 'WORKING_ADULT')
   or code like 'GRADE\_%' escape '\';

insert into public.education_levels (parent_id, code, name, sort_order, is_selectable)
select p.id, v.code, v.name, v.sort_order, true
from public.education_levels p
cross join (
  values
    ('UNIVERSITY_YEAR_1', 'Năm 1', 51),
    ('UNIVERSITY_YEAR_2', 'Năm 2', 52),
    ('UNIVERSITY_YEAR_3', 'Năm 3', 53),
    ('UNIVERSITY_YEAR_4', 'Năm 4', 54)
) as v(code, name, sort_order)
where p.code = 'UNIVERSITY'
on conflict (code) do nothing;

create index education_levels_selectable_idx
  on public.education_levels(is_selectable, sort_order)
  where is_active;

-- =========================================================
-- 3. Classify legacy subjects under disciplines
-- =========================================================

alter table public.subjects
  add column discipline_id uuid references public.disciplines(id) on delete restrict;

update public.subjects s
set discipline_id = d.id
from public.disciplines d
where d.slug = case s.slug
  when 'toan' then 'toan-hoc'
  when 'ngu-van' then 'ngu-van'
  when 'tieng-anh' then 'ngoai-ngu'
  when 'vat-ly' then 'vat-ly'
  when 'hoa-hoc' then 'hoa-hoc'
  when 'sinh-hoc' then 'sinh-hoc'
  when 'lich-su' then 'lich-su'
  when 'dia-ly' then 'dia-ly'
  when 'tin-hoc' then 'tin-hoc-lap-trinh'
  when 'ielts' then 'ngoai-ngu'
  when 'toeic' then 'ngoai-ngu'
  when 'lap-trinh-python' then 'tin-hoc-lap-trinh'
  else null
end;

create index subjects_discipline_idx
  on public.subjects(discipline_id, is_active)
  where discipline_id is not null;

-- =========================================================
-- 4. Tutor offerings: free-form title + structured matching facets
-- =========================================================

create table public.tutor_offerings (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  discipline_id uuid not null references public.disciplines(id) on delete restrict,
  title varchar(180) not null,
  description text,
  fee_minor bigint check (fee_minor is null or fee_minor >= 0),
  currency char(3) not null default 'VND',
  session_minutes smallint check (session_minutes is null or session_minutes in (45, 90)),
  min_age smallint check (min_age is null or min_age between 1 and 120),
  max_age smallint check (max_age is null or max_age between 1 and 120),
  status varchar(20) not null default 'draft'
    check (status in ('draft', 'active', 'paused', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (max_age is null or min_age is null or max_age >= min_age)
);

create index tutor_offerings_discovery_idx
  on public.tutor_offerings(discipline_id, status, tutor_id);

create index tutor_offerings_age_idx
  on public.tutor_offerings(discipline_id, status, min_age, max_age)
  where status = 'active';

create table public.tutor_offering_topics (
  offering_id uuid not null references public.tutor_offerings(id) on delete cascade,
  topic_id uuid not null references public.discipline_topics(id) on delete restrict,
  primary key (offering_id, topic_id)
);

create index tutor_offering_topics_topic_idx
  on public.tutor_offering_topics(topic_id, offering_id);

create table public.tutor_offering_education_levels (
  offering_id uuid not null references public.tutor_offerings(id) on delete cascade,
  education_level_id uuid not null references public.education_levels(id) on delete restrict,
  primary key (offering_id, education_level_id)
);

create index tutor_offering_education_levels_level_idx
  on public.tutor_offering_education_levels(education_level_id, offering_id);

create table public.tutor_offering_skill_levels (
  offering_id uuid not null references public.tutor_offerings(id) on delete cascade,
  skill_level_id uuid not null references public.skill_levels(id) on delete restrict,
  primary key (offering_id, skill_level_id)
);

create index tutor_offering_skill_levels_level_idx
  on public.tutor_offering_skill_levels(skill_level_id, offering_id);

create table public.tutor_offering_formats (
  offering_id uuid not null references public.tutor_offerings(id) on delete cascade,
  format varchar(20) not null check (format in ('online', 'in_person')),
  primary key (offering_id, format)
);

create index tutor_offering_formats_format_idx
  on public.tutor_offering_formats(format, offering_id);

-- =========================================================
-- 5. Exact tutor base address remains private; radius is searchable
-- =========================================================

alter table public.tutor_profiles
  add column base_address_id uuid references public.user_addresses(id) on delete set null,
  add column max_travel_distance_meters integer
    check (max_travel_distance_meters is null or max_travel_distance_meters > 0);

create index tutor_profiles_base_address_idx
  on public.tutor_profiles(base_address_id)
  where base_address_id is not null;

create or replace function public.validate_tutor_base_address_owner()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.base_address_id is not null
     and not exists (
       select 1
       from public.user_addresses ua
       where ua.id = new.base_address_id
         and ua.user_id = new.user_id
     ) then
    raise exception 'tutor_profiles.base_address_id must belong to tutor_profiles.user_id';
  end if;

  return new;
end;
$$;

create trigger tutor_profiles_base_address_owner_trg
before insert or update of user_id, base_address_id
on public.tutor_profiles
for each row execute function public.validate_tutor_base_address_owner();

-- =========================================================
-- 6. Learner class posts become the symmetric demand-side model
-- =========================================================

alter table public.class_posts
  add column discipline_id uuid references public.disciplines(id) on delete restrict,
  add column title varchar(180),
  add column learner_age smallint
    check (learner_age is null or learner_age between 1 and 120);

update public.class_posts cp
set discipline_id = s.discipline_id
from public.subjects s
where s.id = cp.subject_id
  and cp.discipline_id is null;

update public.class_posts cp
set title = left(
  coalesce(
    nullif(trim(cp.learning_goal), ''),
    'Nhu cầu học ' || coalesce(s.name, 'chưa đặt tên')
  ),
  180
)
from public.subjects s
where s.id = cp.subject_id
  and cp.title is null;

-- Handle the theoretical case of a legacy row whose subject disappeared.
update public.class_posts
set title = left(coalesce(nullif(trim(learning_goal), ''), 'Nhu cầu học'), 180)
where title is null;

do $$
begin
  if exists (
    select 1
    from public.class_posts
    where discipline_id is null
  ) then
    raise exception
      'Database v2 cannot backfill class_posts.discipline_id. Map all legacy subjects used by class_posts to disciplines first.';
  end if;
end
$$;

alter table public.class_posts
  alter column discipline_id set not null,
  alter column title set not null,
  alter column subject_id drop not null,
  alter column education_level_id drop not null;

create index class_posts_v2_discovery_idx
  on public.class_posts(moderation_status, status, discipline_id, created_at desc);

create index class_posts_age_idx
  on public.class_posts(discipline_id, learner_age, status)
  where learner_age is not null;

create table public.class_post_topics (
  class_post_id uuid not null references public.class_posts(id) on delete cascade,
  topic_id uuid not null references public.discipline_topics(id) on delete restrict,
  primary key (class_post_id, topic_id)
);

create index class_post_topics_topic_idx
  on public.class_post_topics(topic_id, class_post_id);

create table public.class_post_education_levels (
  class_post_id uuid not null references public.class_posts(id) on delete cascade,
  education_level_id uuid not null references public.education_levels(id) on delete restrict,
  primary key (class_post_id, education_level_id)
);

create index class_post_education_levels_level_idx
  on public.class_post_education_levels(education_level_id, class_post_id);

create table public.class_post_skill_levels (
  class_post_id uuid not null references public.class_posts(id) on delete cascade,
  skill_level_id uuid not null references public.skill_levels(id) on delete restrict,
  primary key (class_post_id, skill_level_id)
);

create index class_post_skill_levels_level_idx
  on public.class_post_skill_levels(skill_level_id, class_post_id);

insert into public.class_post_education_levels (class_post_id, education_level_id)
select id, education_level_id
from public.class_posts
where education_level_id is not null
on conflict do nothing;

-- =========================================================
-- 7. Link applications/offers/requests/lessons to v2 concepts
-- =========================================================

alter table public.class_applications
  add column offering_id uuid references public.tutor_offerings(id) on delete set null;

create index class_applications_offering_idx
  on public.class_applications(offering_id)
  where offering_id is not null;

alter table public.commercial_offers
  add column discipline_id uuid references public.disciplines(id) on delete restrict,
  add column offering_id uuid references public.tutor_offerings(id) on delete set null;

update public.commercial_offers co
set discipline_id = s.discipline_id
from public.subjects s
where s.id = co.subject_id
  and co.discipline_id is null;

alter table public.tutoring_requests
  add column discipline_id uuid references public.disciplines(id) on delete restrict,
  add column offering_id uuid references public.tutor_offerings(id) on delete set null;

-- Prefer class post, then accepted offer, then legacy request subject.
update public.tutoring_requests tr
set discipline_id = cp.discipline_id
from public.class_posts cp
where cp.id = tr.class_post_id
  and tr.discipline_id is null;

update public.tutoring_requests tr
set discipline_id = co.discipline_id,
    offering_id = co.offering_id
from public.commercial_offers co
where co.id = tr.commercial_offer_id
  and tr.discipline_id is null;

update public.tutoring_requests tr
set discipline_id = x.discipline_id
from (
  select rs.request_id, min(s.discipline_id::text)::uuid as discipline_id
  from public.request_subjects rs
  join public.subjects s on s.id = rs.subject_id
  where s.discipline_id is not null
  group by rs.request_id
  having count(distinct s.discipline_id) = 1
) x
where x.request_id = tr.id
  and tr.discipline_id is null;

alter table public.lessons
  add column discipline_id uuid references public.disciplines(id) on delete restrict,
  add column offering_id uuid references public.tutor_offerings(id) on delete set null,
  add column learning_title_snapshot varchar(180);

update public.lessons l
set discipline_id = tr.discipline_id,
    offering_id = tr.offering_id
from public.tutoring_requests tr
where tr.id = l.request_id
  and l.discipline_id is null;

update public.lessons l
set discipline_id = s.discipline_id
from public.subjects s
where s.id = l.subject_id
  and l.discipline_id is null;

update public.lessons l
set learning_title_snapshot = left(
  coalesce(
    (
      select cp.title
      from public.tutoring_requests tr
      join public.class_posts cp on cp.id = tr.class_post_id
      where tr.id = l.request_id
    ),
    (select s.name from public.subjects s where s.id = l.subject_id),
    'Buổi học'
  ),
  180
)
where l.learning_title_snapshot is null;

-- V2 requires a discipline on all persisted marketplace/lesson records.
do $$
begin
  if exists (select 1 from public.commercial_offers where discipline_id is null) then
    raise exception 'Database v2 cannot backfill commercial_offers.discipline_id';
  end if;

  if exists (select 1 from public.tutoring_requests where discipline_id is null) then
    raise exception 'Database v2 cannot backfill tutoring_requests.discipline_id';
  end if;

  if exists (select 1 from public.lessons where discipline_id is null) then
    raise exception 'Database v2 cannot backfill lessons.discipline_id';
  end if;
end
$$;

alter table public.commercial_offers
  alter column discipline_id set not null,
  alter column subject_id drop not null;

alter table public.tutoring_requests
  alter column discipline_id set not null;

alter table public.lessons
  alter column discipline_id set not null,
  alter column subject_id drop not null;

create index commercial_offers_discipline_idx
  on public.commercial_offers(discipline_id, status, created_at desc);

create index tutoring_requests_discipline_idx
  on public.tutoring_requests(discipline_id, status, created_at desc);

create index lessons_discipline_idx
  on public.lessons(discipline_id, starts_at);

create table public.request_topics (
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  topic_id uuid not null references public.discipline_topics(id) on delete restrict,
  primary key (request_id, topic_id)
);

create index request_topics_topic_idx
  on public.request_topics(topic_id, request_id);

create table public.request_skill_levels (
  request_id uuid not null references public.tutoring_requests(id) on delete cascade,
  skill_level_id uuid not null references public.skill_levels(id) on delete restrict,
  primary key (request_id, skill_level_id)
);

create index request_skill_levels_level_idx
  on public.request_skill_levels(skill_level_id, request_id);

-- =========================================================
-- 8. Structured facet integrity
-- =========================================================

create or replace function public.validate_topic_matches_parent_discipline()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_parent_discipline uuid;
  v_topic_discipline uuid;
begin
  select discipline_id into v_topic_discipline
  from public.discipline_topics
  where id = new.topic_id;

  if tg_table_name = 'tutor_offering_topics' then
    select discipline_id into v_parent_discipline
    from public.tutor_offerings
    where id = new.offering_id;
  elsif tg_table_name = 'class_post_topics' then
    select discipline_id into v_parent_discipline
    from public.class_posts
    where id = new.class_post_id;
  elsif tg_table_name = 'request_topics' then
    select discipline_id into v_parent_discipline
    from public.tutoring_requests
    where id = new.request_id;
  else
    raise exception 'Unsupported table % for topic validation', tg_table_name;
  end if;

  if v_parent_discipline is null
     or v_topic_discipline is null
     or v_parent_discipline is distinct from v_topic_discipline then
    raise exception 'Topic discipline must match parent discipline';
  end if;

  return new;
end;
$$;

create trigger tutor_offering_topics_discipline_trg
before insert or update on public.tutor_offering_topics
for each row execute function public.validate_topic_matches_parent_discipline();

create trigger class_post_topics_discipline_trg
before insert or update on public.class_post_topics
for each row execute function public.validate_topic_matches_parent_discipline();

create trigger request_topics_discipline_trg
before insert or update on public.request_topics
for each row execute function public.validate_topic_matches_parent_discipline();

create or replace function public.validate_level_selection()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_discipline uuid;
  v_scheme varchar(20);
  v_selectable boolean;
begin
  if tg_table_name = 'tutor_offering_education_levels' then
    select discipline_id into v_discipline
    from public.tutor_offerings where id = new.offering_id;
  elsif tg_table_name = 'class_post_education_levels' then
    select discipline_id into v_discipline
    from public.class_posts where id = new.class_post_id;
  elsif tg_table_name = 'request_levels' then
    select discipline_id into v_discipline
    from public.tutoring_requests where id = new.request_id;
  elsif tg_table_name = 'tutor_offering_skill_levels' then
    select discipline_id into v_discipline
    from public.tutor_offerings where id = new.offering_id;
  elsif tg_table_name = 'class_post_skill_levels' then
    select discipline_id into v_discipline
    from public.class_posts where id = new.class_post_id;
  elsif tg_table_name = 'request_skill_levels' then
    select discipline_id into v_discipline
    from public.tutoring_requests where id = new.request_id;
  else
    raise exception 'Unsupported table % for level validation', tg_table_name;
  end if;

  select level_scheme into v_scheme
  from public.disciplines where id = v_discipline;

  if tg_table_name in (
    'tutor_offering_education_levels',
    'class_post_education_levels',
    'request_levels'
  ) then
    select is_selectable into v_selectable
    from public.education_levels
    where id = new.education_level_id;

    if v_selectable is distinct from true then
      raise exception 'Only selectable atomic education levels may be persisted';
    end if;

    if v_scheme not in ('academic', 'mixed') then
      raise exception 'Discipline level scheme % does not accept academic levels', v_scheme;
    end if;
  else
    if v_scheme not in ('skill', 'mixed') then
      raise exception 'Discipline level scheme % does not accept skill levels', v_scheme;
    end if;
  end if;

  return new;
end;
$$;

create trigger tutor_offering_education_levels_validate_trg
before insert or update on public.tutor_offering_education_levels
for each row execute function public.validate_level_selection();

create trigger class_post_education_levels_validate_trg
before insert or update on public.class_post_education_levels
for each row execute function public.validate_level_selection();

-- Existing request_levels now follows the same atomic-level rule.
create trigger request_levels_validate_trg
before insert or update on public.request_levels
for each row execute function public.validate_level_selection();

create trigger tutor_offering_skill_levels_validate_trg
before insert or update on public.tutor_offering_skill_levels
for each row execute function public.validate_level_selection();

create trigger class_post_skill_levels_validate_trg
before insert or update on public.class_post_skill_levels
for each row execute function public.validate_level_selection();

create trigger request_skill_levels_validate_trg
before insert or update on public.request_skill_levels
for each row execute function public.validate_level_selection();

-- Validate existing request_levels before the trigger begins governing future writes.
do $$
begin
  if exists (
    select 1
    from public.request_levels rl
    join public.education_levels el on el.id = rl.education_level_id
    join public.tutoring_requests tr on tr.id = rl.request_id
    join public.disciplines d on d.id = tr.discipline_id
    where el.is_selectable is not true
       or d.level_scheme not in ('academic', 'mixed')
  ) then
    raise exception 'Existing request_levels contain non-atomic or incompatible education levels';
  end if;
end
$$;

create or replace function public.validate_offering_application()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_offering_tutor uuid;
  v_offering_discipline uuid;
  v_post_discipline uuid;
begin
  if new.offering_id is null then
    return new;
  end if;

  select tutor_id, discipline_id
  into v_offering_tutor, v_offering_discipline
  from public.tutor_offerings
  where id = new.offering_id;

  select discipline_id
  into v_post_discipline
  from public.class_posts
  where id = new.class_post_id;

  if not found
     or v_offering_tutor is distinct from new.tutor_id
     or v_offering_discipline is distinct from v_post_discipline then
    raise exception 'Class application offering must belong to tutor and match class-post discipline';
  end if;

  return new;
end;
$$;

create trigger class_applications_offering_validate_trg
before insert or update of class_post_id, tutor_id, offering_id
on public.class_applications
for each row execute function public.validate_offering_application();

create or replace function public.validate_commercial_offer_v2()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tutor_profile uuid;
  v_offering_discipline uuid;
  v_post_discipline uuid;
begin
  if new.class_post_id is not null then
    select discipline_id into v_post_discipline
    from public.class_posts where id = new.class_post_id;

    if v_post_discipline is distinct from new.discipline_id then
      raise exception 'Commercial offer discipline must match class-post discipline';
    end if;
  end if;

  if new.offering_id is not null then
    select tp.id, o.discipline_id
    into v_tutor_profile, v_offering_discipline
    from public.tutor_offerings o
    join public.tutor_profiles tp on tp.id = o.tutor_id
    where o.id = new.offering_id
      and tp.user_id = new.tutor_user_id;

    if not found
       or v_offering_discipline is distinct from new.discipline_id then
      raise exception 'Commercial offer offering must belong to tutor and match discipline';
    end if;
  end if;

  return new;
end;
$$;

create trigger commercial_offers_v2_validate_trg
before insert or update of tutor_user_id, class_post_id, discipline_id, offering_id
on public.commercial_offers
for each row execute function public.validate_commercial_offer_v2();

create or replace function public.guard_commercial_offer_v2_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status <> 'pending'
     and (
       new.discipline_id is distinct from old.discipline_id
       or new.offering_id is distinct from old.offering_id
     ) then
    raise exception 'Commercial offer v2 matching fields are immutable after leaving pending status';
  end if;

  return new;
end;
$$;

create trigger commercial_offers_v2_guard_trg
before update of discipline_id, offering_id
on public.commercial_offers
for each row execute function public.guard_commercial_offer_v2_mutation();

create or replace function public.validate_tutoring_request_v2()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tutor uuid;
  v_offering_discipline uuid;
  v_post_discipline uuid;
  v_application_offering uuid;
  v_offer_offering uuid;
  v_offer_discipline uuid;
begin
  if new.class_post_id is not null then
    select discipline_id into v_post_discipline
    from public.class_posts where id = new.class_post_id;

    if v_post_discipline is distinct from new.discipline_id then
      raise exception 'Tutoring request discipline must match class-post discipline';
    end if;
  end if;

  if new.offering_id is not null then
    select tutor_id, discipline_id
    into v_tutor, v_offering_discipline
    from public.tutor_offerings
    where id = new.offering_id;

    if not found
       or v_tutor is distinct from new.tutor_id
       or v_offering_discipline is distinct from new.discipline_id then
      raise exception 'Tutoring request offering must belong to tutor and match discipline';
    end if;
  end if;

  if new.class_application_id is not null then
    select offering_id into v_application_offering
    from public.class_applications
    where id = new.class_application_id;

    if v_application_offering is not null
       and new.offering_id is distinct from v_application_offering then
      raise exception 'Tutoring request offering must match selected class application offering';
    end if;
  end if;

  if new.commercial_offer_id is not null then
    select offering_id, discipline_id
    into v_offer_offering, v_offer_discipline
    from public.commercial_offers
    where id = new.commercial_offer_id;

    if v_offer_discipline is distinct from new.discipline_id
       or (
         v_offer_offering is not null
         and new.offering_id is distinct from v_offer_offering
       ) then
      raise exception 'Tutoring request must match accepted commercial offer v2 fields';
    end if;
  end if;

  return new;
end;
$$;

create trigger tutoring_requests_v2_validate_trg
before insert or update of
  class_post_id,
  class_application_id,
  commercial_offer_id,
  tutor_id,
  discipline_id,
  offering_id
on public.tutoring_requests
for each row execute function public.validate_tutoring_request_v2();

-- Replace the v1 lesson/request validator so v2 lessons no longer require a legacy subject.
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

  -- Legacy compatibility: only validate a subject when a v1 subject is actually stored.
  if new.subject_id is not null
     and exists (
       select 1 from public.request_subjects rs where rs.request_id = new.request_id
     )
     and not exists (
       select 1
       from public.request_subjects rs
       where rs.request_id = new.request_id
         and rs.subject_id = new.subject_id
     ) then
    raise exception 'Lesson legacy subject must be one of the tutoring request subjects';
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
    raise exception 'Lesson location must be one of the tutoring request locations';
  end if;

  return new;
end;
$$;

-- Existing trigger keeps its name but must react to v2 columns too.
drop trigger if exists lessons_request_attributes_trg on public.lessons;

create trigger lessons_request_attributes_trg
before insert or update of
  request_id,
  request_schedule_slot_id,
  subject_id,
  discipline_id,
  offering_id,
  education_level_id,
  format,
  location_id
on public.lessons
for each row execute function public.validate_lesson_request_attributes();

-- =========================================================
-- 9. Stable administrative locations with version history
-- =========================================================

create table public.location_versions (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations(id) on delete restrict,
  official_code varchar(40),
  name varchar(160) not null,
  type varchar(30) not null,
  parent_location_id uuid references public.locations(id) on delete restrict,
  valid_from date not null,
  valid_to date,
  source_name varchar(160),
  source_ref text,
  created_at timestamptz not null default now(),
  unique (location_id, valid_from),
  check (valid_to is null or valid_to > valid_from),
  check (location_id is distinct from parent_location_id)
);

create unique index location_versions_one_current_uq
  on public.location_versions(location_id)
  where valid_to is null;

create index location_versions_official_code_idx
  on public.location_versions(official_code, valid_from desc)
  where official_code is not null;

create index location_versions_parent_idx
  on public.location_versions(parent_location_id, valid_from desc)
  where parent_location_id is not null;

create table public.location_changes (
  id uuid primary key default gen_random_uuid(),
  from_location_id uuid not null references public.locations(id) on delete restrict,
  to_location_id uuid not null references public.locations(id) on delete restrict,
  change_type varchar(24) not null
    check (change_type in ('merged_into', 'split_into', 'reclassified', 'replaced_by')),
  effective_date date not null,
  source_name varchar(160),
  source_ref text,
  created_at timestamptz not null default now(),
  unique (from_location_id, to_location_id, change_type, effective_date),
  check (from_location_id <> to_location_id)
);

create index location_changes_from_idx
  on public.location_changes(from_location_id, effective_date desc);

create index location_changes_to_idx
  on public.location_changes(to_location_id, effective_date desc);

-- Existing seed locations become initial snapshots only. Their old `code` values are
-- retained as source_ref; they are not treated as official government identifiers.
insert into public.location_versions (
  location_id,
  official_code,
  name,
  type,
  parent_location_id,
  valid_from,
  source_name,
  source_ref
)
select
  l.id,
  null,
  l.name,
  l.type,
  l.parent_id,
  date '1970-01-01',
  'legacy_seed',
  l.code
from public.locations l
on conflict (location_id, valid_from) do nothing;

-- =========================================================
-- 10. Private coordinate search helper (no PostGIS column type in v2)
-- =========================================================

create index user_addresses_lat_lon_idx
  on public.user_addresses(latitude, longitude)
  where latitude is not null and longitude is not null;

create or replace function public.haversine_distance_meters(
  lat1 numeric,
  lon1 numeric,
  lat2 numeric,
  lon2 numeric
)
returns double precision
language sql
immutable
strict
set search_path = pg_catalog
as $$
  select 2.0 * 6371000.0 * asin(
    least(
      1.0,
      sqrt(
        power(sin(radians((lat2 - lat1)::double precision) / 2.0), 2)
        + cos(radians(lat1::double precision))
        * cos(radians(lat2::double precision))
        * power(sin(radians((lon2 - lon1)::double precision) / 2.0), 2)
      )
    )
  );
$$;

-- =========================================================
-- 11. Updated-at triggers
-- =========================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'disciplines',
    'discipline_topics',
    'skill_levels',
    'tutor_offerings'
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
-- 12. RLS / backend-only access for all new v2 tables
-- =========================================================

do $$
declare
  t text;
begin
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
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all privileges on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end
$$;

revoke execute on function public.validate_tutor_base_address_owner() from public, anon, authenticated;
revoke execute on function public.validate_topic_matches_parent_discipline() from public, anon, authenticated;
revoke execute on function public.validate_level_selection() from public, anon, authenticated;
revoke execute on function public.validate_offering_application() from public, anon, authenticated;
revoke execute on function public.validate_commercial_offer_v2() from public, anon, authenticated;
revoke execute on function public.guard_commercial_offer_v2_mutation() from public, anon, authenticated;
revoke execute on function public.validate_tutoring_request_v2() from public, anon, authenticated;
revoke execute on function public.haversine_distance_meters(numeric, numeric, numeric, numeric) from public, anon, authenticated;

grant execute on function public.validate_tutor_base_address_owner() to service_role;
grant execute on function public.validate_topic_matches_parent_discipline() to service_role;
grant execute on function public.validate_level_selection() to service_role;
grant execute on function public.validate_offering_application() to service_role;
grant execute on function public.validate_commercial_offer_v2() to service_role;
grant execute on function public.guard_commercial_offer_v2_mutation() to service_role;
grant execute on function public.validate_tutoring_request_v2() to service_role;
grant execute on function public.haversine_distance_meters(numeric, numeric, numeric, numeric) to service_role;

commit;
