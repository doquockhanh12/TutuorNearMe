-- TutorNearMe Database V3.0 verification suite
-- Read-only verification: wrapped in a transaction and rolled back.

begin;
set search_path = public, extensions;

-- =========================================================
-- 1. Required / removed objects
-- =========================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'user_identity_documents',
    'user_identity_fingerprints',
    'learner_dependents',
    'guardian_relationships',
    'confirmed_schedule_slots',
    'payment_provider_events'
  ] loop
    if to_regclass('public.' || t) is null then
      raise exception 'V3 verification failed: missing public.%', t;
    end if;
  end loop;

  foreach t in array array[
    'locations',
    'location_versions',
    'location_changes',
    'request_locations',
    'tutor_service_areas'
  ] loop
    if to_regclass('public.' || t) is not null then
      raise exception 'V3 verification failed: legacy location table public.% still exists', t;
    end if;
  end loop;

  if to_regclass('public.schedule_holds') is not null
     or to_regclass('public.schedule_hold') is not null then
    raise exception 'V3 verification failed: schedule_hold must not exist';
  end if;
end
$$;

-- No location_id / area_id columns remain anywhere in the public business schema.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and column_name in ('location_id', 'area_id')
  ) then
    raise exception 'V3 verification failed: location_id/area_id column still exists in public schema';
  end if;
end
$$;

-- =========================================================
-- 2. Identity / profile invariants
-- =========================================================
do $$
begin
  if exists (
    select 1
    from public.users
    where display_name is null or btrim(display_name) = ''
  ) then
    raise exception 'V3 verification failed: user display_name missing';
  end if;

  if exists (
    select 1
    from public.users
    where date_of_birth is not null and date_of_birth >= current_date
  ) then
    raise exception 'V3 verification failed: future/non-past user date_of_birth';
  end if;

  if exists (
    select 1
    from public.users
    where phone_e164 is not null
      and phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
  ) then
    raise exception 'V3 verification failed: invalid E.164 phone data';
  end if;

  if exists (
    select 1
    from public.users u
    where u.identity_verification_status = 'verified'
      and not exists (
        select 1
        from public.user_identity_documents d
        where d.user_id = u.id
          and d.verification_status = 'verified'
      )
  ) then
    raise exception 'V3 verification failed: verified user without verified identity document';
  end if;

  if exists (
    select 1 from public.users u
    where u.identity_verification_status <> 'verified'
      and u.identity_verified_at is not null
  ) then
    raise exception 'V3 verification failed: stale identity_verified_at';
  end if;

  if exists (
    select 1 from public.user_identity_documents d
    left join public.user_identity_fingerprints f
      on f.document_number_hash = d.document_number_hash
    where d.document_number_hash is not null
      and (f.user_id is null or f.user_id <> d.user_id)
  ) then
    raise exception 'V3 verification failed: fingerprint ownership mismatch';
  end if;

  if exists (
    select 1
    from public.user_identity_documents d
    where d.verification_status = 'verified'
      and (
        d.document_number_ciphertext is null
        or d.document_number_hash is null
        or d.encryption_key_version is null
        or d.extracted_legal_name is null
        or d.extracted_date_of_birth is null
        or d.verified_at is null
        or d.verification_method is null
      )
  ) then
    raise exception 'V3 verification failed: incomplete verified identity document';
  end if;

  if exists (
    select 1
    from public.tutor_verification_documents
    where document_type = 'identity_card'
  ) then
    raise exception 'V3 verification failed: tutor identity card must use user_identity_documents';
  end if;

  if exists (
    select 1
    from public.guardian_relationships gr
    left join public.learner_profiles lp
      on lp.user_id = gr.guardian_user_id and lp.account_type = 'parent'
    where gr.status = 'active' and lp.user_id is null
  ) then
    raise exception 'V3 verification failed: active guardian without parent learner profile';
  end if;
end
$$;

-- =========================================================
-- 3. Address privacy / direct-address model
-- =========================================================
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_addresses' and column_name = 'address_line'
  )
  or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_addresses' and column_name = 'latitude'
  )
  or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_addresses' and column_name = 'longitude'
  ) then
    raise exception 'V3 verification failed: direct address/coordinates are missing from user_addresses';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_addresses' and column_name = 'is_default'
  ) then
    raise exception 'V3 verification failed: user_addresses.is_default should be replaced by users.default_address_id';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'class_posts'
      and column_name in ('address_snapshot', 'latitude', 'longitude')
  ) then
    raise exception 'V3 verification failed: class_posts still duplicates exact address/coordinates';
  end if;

  if exists (
    select 1
    from public.users u
    join public.user_addresses ua on ua.id = u.default_address_id
    where u.default_address_id is not null
      and ua.user_id <> u.id
  ) then
    raise exception 'V3 verification failed: users.default_address_id ownership mismatch';
  end if;

  if exists (
    select 1
    from public.class_posts cp
    join public.user_addresses ua on ua.id = cp.address_id
    where cp.address_id is not null and ua.user_id <> cp.learner_id
  ) then
    raise exception 'V3 verification failed: class post address ownership mismatch';
  end if;

  if exists (
    select 1
    from public.tutoring_requests tr
    join public.user_addresses ua on ua.id = tr.address_id
    where tr.address_id is not null and ua.user_id <> tr.learner_id
  ) then
    raise exception 'V3 verification failed: tutoring request address ownership mismatch';
  end if;

  if exists (
    select 1
    from public.commercial_offers co
    join public.user_addresses ua on ua.id = co.address_id
    where co.address_id is not null and ua.user_id <> co.learner_user_id
  ) then
    raise exception 'V3 verification failed: commercial offer address ownership mismatch';
  end if;

  if exists (
    select 1 from public.class_posts
    where format = 'in_person' and address_id is null
  ) then
    raise exception 'V3 verification failed: in-person class post lacks private address reference';
  end if;
end
$$;

-- =========================================================
-- 4. Scheduling invariants
-- =========================================================
do $$
begin
  if exists (
    select 1
    from public.tutor_profiles
    where session_minutes not between 15 and 480
  ) then
    raise exception 'V3 verification failed: invalid tutor session_minutes';
  end if;

  if exists (
    select 1
    from public.tutor_offerings
    where session_minutes is not null
      and session_minutes not between 15 and 480
  ) then
    raise exception 'V3 verification failed: invalid tutor offering session_minutes';
  end if;

  if exists (
    select 1
    from public.class_posts
    where session_minutes is null or session_minutes not between 15 and 480
  ) then
    raise exception 'V3 verification failed: invalid class_posts.session_minutes';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'class_posts'
      and column_name = 'sessions_per_week'
  ) then
    raise exception 'V3 verification failed: sessions_per_week must be derived from chosen slots';
  end if;

  if exists (
    select 1
    from public.class_post_schedule_slots s
    join public.class_posts cp on cp.id = s.class_post_id
    where extract(epoch from (s.ends_at - s.starts_at)) / 60.0 <> trunc(extract(epoch from (s.ends_at - s.starts_at)) / 60.0)
       or (extract(epoch from (s.ends_at - s.starts_at)) / 60)::smallint <> cp.session_minutes
  ) then
    raise exception 'V3 verification failed: class schedule duration mismatch';
  end if;

  if exists (
    select 1
    from public.tutor_availability_slots tas
    where tas.session_minutes_snapshot <> (extract(epoch from (tas.ends_at - tas.starts_at)) / 60)::smallint
       or extract(epoch from (tas.ends_at - tas.starts_at)) / 60.0 <> trunc(extract(epoch from (tas.ends_at - tas.starts_at)) / 60.0)
  ) then
    raise exception 'V3 verification failed: tutor availability duration mismatch';
  end if;

  if exists (
    select 1
    from public.tutor_availability_slots tas
    where tas.status = 'invalidated'
      and (tas.invalidated_at is null or tas.invalidated_reason is null)
  ) then
    raise exception 'V3 verification failed: invalidated availability lacks audit metadata';
  end if;

  if exists (
    select 1
    from public.confirmed_schedule_slots a
    join public.confirmed_schedule_slots b
      on a.id < b.id
     and a.tutor_id = b.tutor_id
     and a.status = 'confirmed'
     and b.status = 'confirmed'
     and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)')
  ) then
    raise exception 'V3 verification failed: tutor confirmed schedule overlap exists';
  end if;

  if exists (
    select 1
    from public.confirmed_schedule_slots a
    join public.confirmed_schedule_slots b
      on a.id < b.id
     and a.learner_id = b.learner_id
     and a.status = 'confirmed'
     and b.status = 'confirmed'
     and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)')
  ) then
    raise exception 'V3 verification failed: learner confirmed schedule overlap exists';
  end if;

  if exists (
    select 1
    from public.tutoring_requests tr
    where tr.status = 'accepted' and (
      not exists (select 1 from public.request_schedule_slots rss where rss.request_id = tr.id)
      or exists (
        select 1 from public.request_schedule_slots rss
        where rss.request_id = tr.id and rss.status in ('proposed','confirmed')
          and not exists (
            select 1 from public.confirmed_schedule_slots css
            where css.request_id = tr.id
              and css.source_request_schedule_slot_id = rss.id
              and css.status = 'confirmed'
          )
      )
      or (
        tr.source_type = 'class_application' and exists (
          select 1 from public.class_post_schedule_slots cpss
          where cpss.class_post_id = tr.class_post_id
            and not exists (
              select 1 from public.confirmed_schedule_slots css
              where css.request_id = tr.id
                and css.status = 'confirmed'
                and css.source_class_post_schedule_slot_id = cpss.id
            )
        )
      )
    )
  ) then
    raise exception 'V3 verification failed: accepted request has an incomplete confirmed schedule';
  end if;

  if exists (
    select 1 from public.confirmed_schedule_slots css
    left join public.request_schedule_slots rss on rss.id = css.source_request_schedule_slot_id
    where rss.id is null or rss.request_id <> css.request_id
      or rss.starts_at <> css.starts_at or rss.ends_at <> css.ends_at
  ) then
    raise exception 'V3 verification failed: confirmed schedule lacks exact request source';
  end if;

  if exists (
    select 1 from public.lessons l
    where l.status in ('scheduled','in_progress') and l.confirmed_schedule_slot_id is null
  ) then
    raise exception 'V3 verification failed: active lesson lacks confirmed schedule';
  end if;

  if exists (
    select 1
    from public.lessons l
    join public.confirmed_schedule_slots css on css.id = l.confirmed_schedule_slot_id
    where l.confirmed_schedule_slot_id is not null
      and (
        css.request_id is distinct from l.request_id
        or css.tutor_id is distinct from l.tutor_id
        or css.learner_id is distinct from l.learner_id
        or css.starts_at is distinct from l.starts_at
        or css.ends_at is distinct from l.ends_at
      )
  ) then
    raise exception 'V3 verification failed: lesson does not match confirmed schedule';
  end if;
end
$$;

-- Required concurrency constraints exist.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.confirmed_schedule_slots'::regclass
      and conname = 'confirmed_schedule_no_tutor_overlap'
      and contype = 'x'
  ) then
    raise exception 'V3 verification failed: tutor overlap exclusion constraint missing';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.confirmed_schedule_slots'::regclass
      and conname = 'confirmed_schedule_no_learner_overlap'
      and contype = 'x'
  ) then
    raise exception 'V3 verification failed: learner overlap exclusion constraint missing';
  end if;
end
$$;

-- =========================================================
-- 5. Finance invariants
-- =========================================================
do $$
begin
  if exists (
    select 1
    from public.financial_accounts fa
    where fa.account_type = 'user_available'
      and (
        select coalesce(sum(le.amount_minor), 0)
        from public.ledger_entries le
        join public.ledger_transactions lt on lt.id = le.transaction_id
        where le.financial_account_id = fa.id
          and lt.status = 'posted'
      ) < 0
  ) then
    raise exception 'V3 verification failed: negative posted user_available balance';
  end if;

  if exists (
    select 1
    from public.bank_accounts
    where verification_status = 'verified'
      and (verified_at is null or verification_method is null or encryption_key_version is null)
  ) then
    raise exception 'V3 verification failed: incomplete verified bank account';
  end if;

  if exists (
    select 1
    from public.payout_requests pr
    where pr.status in ('pending', 'approved', 'processing')
      and (
        pr.hold_transaction_id is null
        or pr.bank_name_snapshot is null
        or pr.account_number_last4_snapshot is null
        or pr.account_holder_snapshot is null
        or pr.bank_verified_at_snapshot is null
      )
  ) then
    raise exception 'V3 verification failed: active payout missing hold/snapshot data';
  end if;

  if exists (
    select 1
    from public.escrows e
    where e.status in ('held', 'partially_settled', 'settled', 'refunded')
      and e.hold_transaction_id is null
  ) then
    raise exception 'V3 verification failed: funded escrow lacks hold_transaction_id';
  end if;

  if exists (
    select 1
    from public.payment_intents pi
    where pi.status in ('succeeded', 'refunded')
      and (pi.paid_at is null or pi.provider_reference is null
        or pi.funding_transaction_id is null or pi.verified_success_event_id is null
        or not exists (
          select 1 from public.payment_provider_events e
          where e.id = pi.verified_success_event_id
            and e.payment_intent_id = pi.id and e.provider = pi.provider
            and e.provider_reference = pi.provider_reference
            and e.signature_verified and e.processing_status = 'processed'
        ))
  ) then
    raise exception 'V3 verification failed: succeeded payment lacks verified internal funding link';
  end if;

  if exists (
    select 1
    from public.payment_intents pi
    where pi.status = 'refunded'
      and (pi.refunded_at is null or pi.refund_transaction_id is null)
  ) then
    raise exception 'V3 verification failed: refunded payment lacks refund ledger link';
  end if;

  if exists (
    select 1
    from public.payment_provider_events ppe
    where ppe.processing_status = 'processed'
      and ppe.signature_verified = false
  ) then
    raise exception 'V3 verification failed: processed provider event without verified signature';
  end if;
end
$$;

-- Posted ledger rows remain balanced.
do $$
begin
  if exists (
    select lt.id
    from public.ledger_transactions lt
    left join public.ledger_entries le on le.transaction_id = lt.id
    where lt.status = 'posted'
    group by lt.id
    having count(le.id) < 2 or coalesce(sum(le.amount_minor), 0) <> 0
  ) then
    raise exception 'V3 verification failed: posted ledger transaction is unbalanced or has <2 entries';
  end if;
end
$$;

-- =========================================================
-- 6. RLS / browser access / audit protection
-- =========================================================
do $$
declare
  t text;
  r record;
begin
  foreach t in array array[
    'user_identity_documents',
    'user_identity_fingerprints',
    'learner_dependents',
    'guardian_relationships',
    'confirmed_schedule_slots',
    'payment_provider_events'
  ] loop
    select c.relrowsecurity into r
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = t;

    if coalesce(r.relrowsecurity, false) = false then
      raise exception 'V3 verification failed: RLS disabled on public.%', t;
    end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.users', 'SELECT') then
    raise exception 'V3 verification failed: anon can SELECT public.users';
  end if;

  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and has_table_privilege('authenticated', 'public.users', 'SELECT') then
    raise exception 'V3 verification failed: authenticated can SELECT public.users directly';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.audit_logs'::regclass
      and tgname = 'audit_logs_sensitive_payload_v3_trg'
      and not tgisinternal
  ) then
    raise exception 'V3 verification failed: sensitive audit payload guard trigger missing';
  end if;

  if exists (
    select 1 from public.audit_logs al
    where public.jsonb_has_sensitive_key_v3(al.before_data)
       or public.jsonb_has_sensitive_key_v3(al.after_data)
       or public.jsonb_has_sensitive_key_v3(al.metadata)
  ) then
    raise exception 'V3 verification failed: existing audit log contains sensitive payload keys';
  end if;

  if exists (
    select 1 from public.payment_intents pi
    where public.jsonb_has_sensitive_key_v3(pi.provider_payload)
  ) then
    raise exception 'V3 verification failed: payment provider_payload contains sensitive keys';
  end if;
end
$$;

-- =========================================================
-- 7. Prisma risk guard for new V3 tables
-- =========================================================
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name in (
        'user_identity_documents',
        'learner_dependents',
        'guardian_relationships',
        'confirmed_schedule_slots',
        'payment_provider_events'
      )
      and data_type = 'USER-DEFINED'
  ) then
    raise exception 'V3 verification failed: new V3 table introduced USER-DEFINED column type';
  end if;
end
$$;

rollback;
