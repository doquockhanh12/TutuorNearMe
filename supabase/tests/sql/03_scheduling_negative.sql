-- Test tutor/learner duration, availability, class overlap, direct provenance.
-- Generates synthetic actors and rolls back ALL mutations.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
SET LOCAL statement_timeout = '30s';
DO $v3$
DECLARE
  a_t uuid := gen_random_uuid(); a_l uuid := gen_random_uuid();
  u_t uuid := gen_random_uuid(); u_l uuid := gen_random_uuid();
  tutor uuid; disc uuid; cls uuid; av uuid; req uuid;
  v_failed boolean;
  start_at timestamptz := '2027-04-05 07:00:00+00';
BEGIN
  SELECT id INTO disc FROM public.disciplines LIMIT 1;
  IF disc IS NULL THEN RAISE EXCEPTION 'TEST SETUP: seed a discipline before scheduling tests'; END IF;
  INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
  VALUES (a_t,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','v3-t-'||u_t||'@example.invalid',now(),now()),
         (a_l,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','v3-l-'||u_l||'@example.invalid',now(),now());
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
  VALUES (u_t,a_t,'Synthetic Tutor','Synthetic Tutor','tutor'),
         (u_l,a_l,'Synthetic Learner','Synthetic Learner','learner');
  INSERT INTO public.tutor_profiles(user_id,session_minutes) VALUES(u_t,120) RETURNING id INTO tutor;

  v_failed := false;
  BEGIN
    INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
    VALUES(tutor,start_at,start_at+interval '60 minutes');
  EXCEPTION WHEN OTHERS THEN
    IF position('duration' in lower(SQLERRM))=0 AND position('session_minutes' in SQLERRM)=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: tutor 120-minute profile accepted 60-minute slot'; END IF;
  RAISE NOTICE 'PASS: tutor duration mismatch blocked';

  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
  VALUES(tutor,start_at,start_at+interval '120 minutes') RETURNING id INTO av;

  v_failed := false;
  BEGIN
    INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
    VALUES(tutor,start_at+interval '30 minutes',start_at+interval '150 minutes');
  EXCEPTION WHEN exclusion_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: overlapping available tutor slots accepted'; END IF;
  RAISE NOTICE 'PASS: tutor availability exclusion';

  INSERT INTO public.class_posts(learner_id,discipline_id,title,format,learning_goal,
      budget_mode,budget_min_minor,budget_max_minor,session_minutes)
  VALUES(u_l,disc,'Synthetic Class','online','Synthetic goal','fixed',100000,100000,60)
  RETURNING id INTO cls;

  v_failed := false;
  BEGIN
    INSERT INTO public.class_post_schedule_slots(class_post_id,starts_at,ends_at)
    VALUES(cls,start_at,start_at+interval '90 minutes');
  EXCEPTION WHEN OTHERS THEN
    IF position('duration' in lower(SQLERRM))=0 AND position('session_minutes' in SQLERRM)=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: learner class 60 accepted 90-minute slot'; END IF;
  RAISE NOTICE 'PASS: learner class duration mismatch blocked';

  INSERT INTO public.class_post_schedule_slots(class_post_id,starts_at,ends_at)
  VALUES(cls,start_at,start_at+interval '60 minutes');
  v_failed := false;
  BEGIN
    INSERT INTO public.class_post_schedule_slots(class_post_id,starts_at,ends_at)
    VALUES(cls,start_at+interval '15 minutes',start_at+interval '75 minutes');
  EXCEPTION WHEN exclusion_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: overlapping class slots accepted'; END IF;
  RAISE NOTICE 'PASS: learner class exclusion';

  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,fee_per_session_minor,discipline_id)
  VALUES(u_l,tutor,'direct',100000,disc) RETURNING id INTO req;
  v_failed := false;
  BEGIN
    INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_tutor_availability_slot_id)
    VALUES(req,start_at,start_at+interval '60 minutes',av);
  EXCEPTION WHEN OTHERS THEN
    IF position('exactly match' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: direct request accepted mismatched tutor source slot'; END IF;
  RAISE NOTICE 'PASS: direct request provenance checked';

  v_failed := false;
  BEGIN
    UPDATE public.tutoring_requests SET status='accepted' WHERE id=req;
  EXCEPTION WHEN OTHERS THEN
    IF position('requires exactly one confirmed' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: request accepted without booked slots'; END IF;
  RAISE NOTICE 'PASS: cannot accept request lacking confirmed schedule';
END;
$v3$;
ROLLBACK;
\echo 'PASS: scheduling negative suite completed; no changes committed'
