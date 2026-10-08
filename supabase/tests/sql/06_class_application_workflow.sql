-- Class-post multi-session acceptance: source of truth is learner's class schedule.
-- All rows SYNTHETIC and ROLLBACK at end.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=public,extensions;
SET LOCAL statement_timeout='45s';
DO $v3$
DECLARE
  au_t uuid:=gen_random_uuid(); au_l uuid:=gen_random_uuid();
  u_t uuid:=gen_random_uuid(); u_l uuid:=gen_random_uuid();
  t uuid; d uuid; cls uuid; app uuid; req uuid;
  sa uuid; sb uuid; va uuid; vb uuid; ra uuid; rb uuid;
  v_failed boolean;
  s1 timestamptz:='2027-04-05 07:00:00+00';
  s2 timestamptz:='2027-04-07 07:00:00+00';
BEGIN
  SELECT id INTO d FROM public.disciplines LIMIT 1;
  IF d IS NULL THEN RAISE EXCEPTION 'TEST SETUP: missing discipline seed'; END IF;
  INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
  VALUES (au_t,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','v3-class-t-'||u_t||'@example.invalid',now(),now()),
         (au_l,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','v3-class-l-'||u_l||'@example.invalid',now(),now());
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
  VALUES (u_t,au_t,'Synthetic Tutor','Synthetic Tutor','tutor'),
         (u_l,au_l,'Synthetic Learner','Synthetic Learner','learner');
  INSERT INTO public.tutor_profiles(user_id,session_minutes)
  VALUES (u_t,60) RETURNING id INTO t;
  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
  VALUES(t,s1,s1+interval '60 minutes') RETURNING id INTO va;
  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
  VALUES(t,s2,s2+interval '60 minutes') RETURNING id INTO vb;
  INSERT INTO public.class_posts(learner_id,discipline_id,title,format,learning_goal,
       budget_mode,budget_min_minor,budget_max_minor,session_minutes)
  VALUES (u_l,d,'Synthetic two-session class','online','Synthetic goal','fixed',100000,100000,60)
  RETURNING id INTO cls;
  INSERT INTO public.class_post_schedule_slots(class_post_id,starts_at,ends_at)
  VALUES(cls,s1,s1+interval '60 minutes') RETURNING id INTO sa;
  INSERT INTO public.class_post_schedule_slots(class_post_id,starts_at,ends_at)
  VALUES(cls,s2,s2+interval '60 minutes') RETURNING id INTO sb;
  INSERT INTO public.class_applications(class_post_id,tutor_id,proposed_fee_minor,
        platform_fee_bps_snapshot,status)
  VALUES(cls,t,100000,1000,'submitted') RETURNING id INTO app;
  UPDATE public.class_applications SET status='selected' WHERE id=app;
  UPDATE public.class_posts SET selected_application_id=app WHERE id=cls;
  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,
      class_post_id,class_application_id,fee_per_session_minor,discipline_id)
  VALUES(u_l,t,'class_application',cls,app,100000,d) RETURNING id INTO req;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_class_post_schedule_slot_id)
  VALUES(req,s1,s1+interval '60 minutes',sa) RETURNING id INTO ra;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_class_post_schedule_slot_id)
  VALUES(req,s2,s2+interval '60 minutes',sb) RETURNING id INTO rb;

  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,
      source_class_post_schedule_slot_id,source_request_schedule_slot_id,
      starts_at,ends_at,session_minutes_snapshot)
  VALUES(req,t,u_l,'class_application',sa,ra,s1,s1+interval '60 minutes',60);
  v_failed:=false;
  BEGIN
    UPDATE public.tutoring_requests SET status='accepted' WHERE id=req;
  EXCEPTION WHEN OTHERS THEN
    IF position('every' in lower(SQLERRM))=0 AND position('all class' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed:=true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: partial 1/2 class confirmation accepted'; END IF;
  RAISE NOTICE 'PASS: cannot accept incomplete multi-session class';

  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,
      source_class_post_schedule_slot_id,source_request_schedule_slot_id,
      starts_at,ends_at,session_minutes_snapshot)
  VALUES(req,t,u_l,'class_application',sb,rb,s2,s2+interval '60 minutes',60);
  UPDATE public.tutoring_requests SET status='accepted' WHERE id=req;
  IF (SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id=req AND status='confirmed') <> 2 THEN
    RAISE EXCEPTION 'FAIL: accepted multi-session class does not have two confirmed sessions';
  END IF;
  IF (SELECT count(*) FROM public.tutor_availability_slots
      WHERE id IN(va,vb) AND status='invalidated') <> 2 THEN
    RAISE EXCEPTION 'FAIL: class booking failed to invalidate both full tutor slots';
  END IF;
  RAISE NOTICE 'PASS: full class accepted and both whole tutor slots invalidated';
END;
$v3$;
ROLLBACK;
\echo 'PASS: 2-slot class application suite completed; rolled back all synthetic rows'
