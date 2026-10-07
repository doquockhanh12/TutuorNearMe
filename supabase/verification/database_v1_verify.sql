-- TutorNearMe Database v1 structural verification
-- Run after the hardening migration.
-- This script raises immediately when a required invariant is missing.

do $$
declare
  v_count integer;
begin
  -- public business table count after removing public.auth_identities
  select count(*)
  into v_count
  from pg_catalog.pg_tables
  where schemaname = 'public'
    and tablename in (
      'users','learner_profiles','user_addresses','subjects','education_levels',
      'locations','tutor_profiles','tutor_subjects','tutor_levels','tutor_formats',
      'tutor_service_areas','tutor_availability_slots','tutor_verification_documents',
      'saved_tutors','platform_settings','policy_versions','class_posts',
      'class_post_schedule_slots','class_applications','conversations',
      'conversation_participants','messages','commercial_offers','offer_session_slots',
      'tutoring_requests','request_subjects','request_levels','request_formats',
      'request_locations','request_schedule_slots','lessons','lesson_reschedules',
      'lesson_cancellations','lesson_learning_records','lesson_materials',
      'homework_submissions','lesson_reviews','financial_accounts',
      'ledger_transactions','ledger_entries','payment_intents','escrows',
      'escrow_allocations','bank_accounts','payout_requests','issues','issue_evidence',
      'account_warnings','account_restrictions','appeals','appeal_responses',
      'appeal_evidence','safety_events','safety_share_links','notifications','audit_logs'
    );

  if v_count <> 56 then
    raise exception
      'Expected 56 TutorNearMe public tables after auth cleanup; found %',
      v_count;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'users'
      and column_name = 'password_hash'
  ) then
    raise exception
      'public.users.password_hash must not exist when Supabase Auth is authoritative';
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'auth_identities'
  ) then
    raise exception
      'public.auth_identities must not exist when Supabase Auth is authoritative';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'users'
      and column_name = 'auth_user_id'
      and is_nullable = 'NO'
  ) then
    raise exception
      'public.users.auth_user_id must be NOT NULL';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'commercial_offers_source_message_conversation_uq'
  ) then
    raise exception
      'Missing Prisma compatibility unique constraint';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'policy_versions_no_overlap'
      and contype = 'x'
  ) then
    raise exception
      'Missing policy version overlap exclusion constraint';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'offer_session_slots_no_overlap'
      and contype = 'x'
  ) then
    raise exception
      'Missing commercial offer session overlap exclusion constraint';
  end if;

  if not exists (
    select 1
    from pg_trigger
    where tgname = 'ledger_entries_guard_trg'
      and not tgisinternal
  ) then
    raise exception
      'Missing ledger entry immutability trigger';
  end if;

  if not exists (
    select 1
    from pg_trigger
    where tgname = 'ledger_transactions_guard_trg'
      and not tgisinternal
  ) then
    raise exception
      'Missing ledger transaction integrity trigger';
  end if;

  if not exists (
    select 1
    from pg_trigger
    where tgname = 'tutoring_requests_source_integrity_trg'
      and not tgisinternal
  ) then
    raise exception
      'Missing tutoring request source integrity trigger';
  end if;

  if not exists (
    select 1
    from pg_trigger
    where tgname = 'lessons_request_attributes_trg'
      and not tgisinternal
  ) then
    raise exception
      'Missing lesson/request integrity trigger';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'lesson_cancellations'
      and column_name = 'cancellation_code'
      and is_nullable = 'NO'
  ) then
    raise exception
      'lesson_cancellations.cancellation_code is missing or nullable';
  end if;

  -- Every TutorNearMe table must have RLS enabled.
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname in (
        'users','learner_profiles','user_addresses','subjects','education_levels',
        'locations','tutor_profiles','tutor_subjects','tutor_levels','tutor_formats',
        'tutor_service_areas','tutor_availability_slots','tutor_verification_documents',
        'saved_tutors','platform_settings','policy_versions','class_posts',
        'class_post_schedule_slots','class_applications','conversations',
        'conversation_participants','messages','commercial_offers','offer_session_slots',
        'tutoring_requests','request_subjects','request_levels','request_formats',
        'request_locations','request_schedule_slots','lessons','lesson_reschedules',
        'lesson_cancellations','lesson_learning_records','lesson_materials',
        'homework_submissions','lesson_reviews','financial_accounts',
        'ledger_transactions','ledger_entries','payment_intents','escrows',
        'escrow_allocations','bank_accounts','payout_requests','issues','issue_evidence',
        'account_warnings','account_restrictions','appeals','appeal_responses',
        'appeal_evidence','safety_events','safety_share_links','notifications','audit_logs'
      )
      and not c.relrowsecurity
  ) then
    raise exception
      'One or more TutorNearMe business tables do not have RLS enabled';
  end if;
end
$$;

select 'TutorNearMe Database v1 structural verification passed' as result;
