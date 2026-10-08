-- V3 identity + private-address negative and positive tests.
-- Requires V3 applied to disposable Supabase Local DB. ALL DML rolled back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
SET LOCAL statement_timeout = '20s';
DO $v3$
DECLARE
  v_auth1 uuid := gen_random_uuid();
  v_auth2 uuid := gen_random_uuid();
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_addr uuid;
  v_failed boolean;
BEGIN
  INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
  VALUES (v_auth1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
          'v3-id-'||replace(v_u1::text,'-','')||'@example.invalid',now(),now()),
         (v_auth2,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
          'v3-id-'||replace(v_u2::text,'-','')||'@example.invalid',now(),now());
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
  VALUES (v_u1,v_auth1,'Synthetic Learner','Synthetic Learner','learner'),
         (v_u2,v_auth2,'Synthetic Learner 2','Synthetic Learner 2','learner');
  RAISE NOTICE 'PASS: synthetic users created inside rollback transaction';

  v_failed := false;
  BEGIN
    UPDATE public.users SET date_of_birth=current_date WHERE id=v_u1;
  EXCEPTION WHEN OTHERS THEN
    IF position('date_of_birth must be earlier' in SQLERRM)=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: current-date DOB accepted'; END IF;
  RAISE NOTICE 'PASS: current/future DOB blocked';

  v_failed := false;
  BEGIN
    UPDATE public.users SET phone_e164='01234' WHERE id=v_u1;
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: invalid phone accepted'; END IF;
  RAISE NOTICE 'PASS: E.164 check';

  v_failed := false;
  BEGIN
    UPDATE public.users SET email_verified_at=now() WHERE id=v_u1;
  EXCEPTION WHEN OTHERS THEN
    IF position('must mirror confirmed Supabase Auth email' in SQLERRM)=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: fabricated email verification accepted'; END IF;
  RAISE NOTICE 'PASS: unconfirmed email cannot be marked verified';

  INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude)
  VALUES (v_u1,'Synthetic address for regression tests',10.75,106.65)
  RETURNING id INTO v_addr;
  v_failed := false;
  BEGIN
    UPDATE public.user_addresses SET user_id=v_u2 WHERE id=v_addr;
  EXCEPTION WHEN OTHERS THEN
    IF position('owner' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: address ownership changed'; END IF;
  RAISE NOTICE 'PASS: address owner immutable';

  v_failed := false;
  BEGIN
    UPDATE public.users SET default_address_id=v_addr WHERE id=v_u2;
  EXCEPTION WHEN OTHERS THEN
    IF position('address' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: foreign default address permitted'; END IF;
  RAISE NOTICE 'PASS: default address belongs to user';

  -- Verified documents cannot be invented without cryptographic/integrity metadata.
  v_failed := false;
  BEGIN
    INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,
      verification_status,verification_method,verified_at,extracted_legal_name,extracted_date_of_birth)
    VALUES(v_u1,'identity_card','private/synthetic-test-only',
      'verified','provider',now(),'Synthetic Learner',DATE '2004-01-01');
  EXCEPTION WHEN OTHERS THEN
    IF position('encrypted number' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: verified KYC document without encrypted evidence accepted'; END IF;
  RAISE NOTICE 'PASS: cannot verify identity document without required evidence';

  -- Fingerprints have persistent ownership, including when docs are pending.
  INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,
      document_number_hash,verification_status)
  VALUES(v_u1,'identity_card','private/synthetic-test-only',decode(repeat('11',32),'hex'),'pending');
  v_failed := false;
  BEGIN
    INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,
      document_number_hash,verification_status)
    VALUES(v_u2,'identity_card','private/synthetic-test-only-2',decode(repeat('11',32),'hex'),'pending');
  EXCEPTION WHEN OTHERS THEN
    IF position('fingerprint' in lower(SQLERRM))=0 AND SQLSTATE <> '23505' THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: duplicate identity fingerprint accepted for another user'; END IF;
  RAISE NOTICE 'PASS: identity fingerprint belongs to only one user';
END;
$v3$;
ROLLBACK;
\echo 'PASS: identity/address suite completed; no changes committed'
