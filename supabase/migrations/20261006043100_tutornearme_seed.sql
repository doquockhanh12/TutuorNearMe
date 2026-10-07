-- TutorNearMe baseline seed/config
-- Apply after 001_tutornearme_schema.sql

begin;

set search_path = public, extensions;

-- =========================================================
-- Platform settings
-- =========================================================

insert into public.platform_settings (key, value, description)
values
  ('platform_fee_bps', '1000'::jsonb, 'Default platform fee in basis points: 1000 = 10%'),
  ('top_rated_fee_bps', '700'::jsonb, 'Top-Rated tutor platform fee in basis points: 700 = 7%'),
  ('auto_suspend_threshold', '3'::jsonb, 'Active warning threshold before suspension workflow'),
  ('allowed_session_minutes', '[45,90]'::jsonb, 'Allowed tutoring session durations'),
  ('default_session_minutes', '45'::jsonb, 'Default tutoring session duration'),
  ('max_start_time', '"22:00"'::jsonb, 'Latest allowed lesson start time'),
  ('operating_hours', '{"start":"06:00","end":"24:00"}'::jsonb, 'Product scheduling operating window')
on conflict (key) do update
set value = excluded.value,
    description = excluded.description,
    updated_at = now();

-- =========================================================
-- Versioned business policies
-- =========================================================

insert into public.policy_versions (
  policy_type,
  version,
  rules,
  effective_from
)
values
(
  'lesson_cancellation',
  1,
  '{
    "learner": [
      {"min_hours_before": 24, "refund_bps": 10000, "tutor_compensation_bps": 0},
      {"min_hours_before": 2, "max_hours_before": 24, "refund_bps": 5000, "tutor_compensation_bps": 5000},
      {"min_hours_before": 0, "max_hours_before": 2, "refund_bps": 0, "tutor_compensation_bps": 10000}
    ],
    "tutor": {
      "refund_bps": 10000,
      "warning_increment": 1,
      "suspend_if_cancelled_within_hours": 2
    }
  }'::jsonb,
  '2026-10-06T00:00:00+07:00'::timestamptz
),
(
  'tutor_tier',
  1,
  '{
    "active": {"platform_fee_bps": 1000},
    "pro": {"min_completed_lessons": 10, "min_rating": 4.8, "min_punctuality_percent": 95, "platform_fee_bps": 1000},
    "top_rated": {"min_completed_lessons": 30, "min_rating": 4.9, "min_punctuality_percent": 99, "platform_fee_bps": 700}
  }'::jsonb,
  '2026-10-06T00:00:00+07:00'::timestamptz
)
on conflict (policy_type, version) do nothing;

-- =========================================================
-- Subjects from current Gemini domain
-- =========================================================

insert into public.subjects (name, slug, category)
values
  ('Toán', 'toan', 'Khoa học tự nhiên'),
  ('Ngữ văn', 'ngu-van', 'Khoa học xã hội'),
  ('Tiếng Anh', 'tieng-anh', 'Ngoại ngữ'),
  ('Vật lý', 'vat-ly', 'Khoa học tự nhiên'),
  ('Hóa học', 'hoa-hoc', 'Khoa học tự nhiên'),
  ('Sinh học', 'sinh-hoc', 'Khoa học tự nhiên'),
  ('Lịch sử', 'lich-su', 'Khoa học xã hội'),
  ('Địa lý', 'dia-ly', 'Khoa học xã hội'),
  ('Tin học', 'tin-hoc', 'Công nghệ'),
  ('IELTS', 'ielts', 'Chứng chỉ ngoại ngữ'),
  ('TOEIC', 'toeic', 'Chứng chỉ ngoại ngữ'),
  ('Lập trình Python', 'lap-trinh-python', 'Công nghệ')
on conflict (slug) do nothing;

-- =========================================================
-- Education level hierarchy
-- =========================================================

insert into public.education_levels (code, name, sort_order)
values
  ('PRESCHOOL', 'Mầm non', 10),
  ('PRIMARY', 'Tiểu học', 20),
  ('MIDDLE', 'THCS', 30),
  ('HIGH', 'THPT', 40),
  ('UNIVERSITY', 'Đại học', 50),
  ('WORKING_ADULT', 'Người đi làm', 60)
on conflict (code) do nothing;

insert into public.education_levels (parent_id, code, name, sort_order)
select p.id, v.code, v.name, v.sort_order
from public.education_levels p
cross join (
  values
    ('GRADE_1', 'Lớp 1', 21),
    ('GRADE_2', 'Lớp 2', 22),
    ('GRADE_3', 'Lớp 3', 23),
    ('GRADE_4', 'Lớp 4', 24),
    ('GRADE_5', 'Lớp 5', 25)
) as v(code, name, sort_order)
where p.code = 'PRIMARY'
on conflict (code) do nothing;

insert into public.education_levels (parent_id, code, name, sort_order)
select p.id, v.code, v.name, v.sort_order
from public.education_levels p
cross join (
  values
    ('GRADE_6', 'Lớp 6', 31),
    ('GRADE_7', 'Lớp 7', 32),
    ('GRADE_8', 'Lớp 8', 33),
    ('GRADE_9', 'Lớp 9', 34)
) as v(code, name, sort_order)
where p.code = 'MIDDLE'
on conflict (code) do nothing;

insert into public.education_levels (parent_id, code, name, sort_order)
select p.id, v.code, v.name, v.sort_order
from public.education_levels p
cross join (
  values
    ('GRADE_10', 'Lớp 10', 41),
    ('GRADE_11', 'Lớp 11', 42),
    ('GRADE_12', 'Lớp 12', 43)
) as v(code, name, sort_order)
where p.code = 'HIGH'
on conflict (code) do nothing;

-- =========================================================
-- Minimal location catalog from current Gemini demo.
-- Production can import official administrative codes later.
-- =========================================================

insert into public.locations (code, type, name)
values
  ('VN', 'country', 'Việt Nam')
on conflict (code) where code is not null do nothing;

insert into public.locations (parent_id, code, type, name)
select p.id, v.code, 'city', v.name
from public.locations p
cross join (
  values
    ('HCM', 'TP. Hồ Chí Minh'),
    ('HN', 'Hà Nội')
) as v(code, name)
where p.code = 'VN'
on conflict (code) where code is not null do nothing;

insert into public.locations (parent_id, code, type, name)
select p.id, v.code, 'district', v.name
from public.locations p
cross join (
  values
    ('HCM-Q1', 'Quận 1'),
    ('HCM-Q3', 'Quận 3'),
    ('HCM-Q5', 'Quận 5'),
    ('HCM-Q7', 'Quận 7'),
    ('HCM-Q10', 'Quận 10'),
    ('HCM-BINHTHANH', 'Bình Thạnh'),
    ('HCM-PHUNHUAN', 'Phú Nhuận'),
    ('HCM-THUDUC', 'TP. Thủ Đức')
) as v(code, name)
where p.code = 'HCM'
on conflict (code) where code is not null do nothing;

insert into public.locations (parent_id, code, type, name)
select p.id, v.code, 'district', v.name
from public.locations p
cross join (
  values
    ('HN-CAUGIAY', 'Cầu Giấy'),
    ('HN-DONGDA', 'Đống Đa')
) as v(code, name)
where p.code = 'HN'
on conflict (code) where code is not null do nothing;

commit;
