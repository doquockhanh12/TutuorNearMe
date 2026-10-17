-- Explicit synthetic historical fixture for the authorized Staging pair only.
-- Never changes an existing lesson's time/status or disables a trigger.
BEGIN;
DO $$
DECLARE v_learner uuid;v_tutor_user uuid;v_tutor uuid;v_offering record;v_request uuid;v_free uuid;v_slot uuid;v_confirmed uuid;v_start timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT id INTO STRICT v_learner FROM public.users WHERE email='tnm-stage-learner02@example.test' AND role='learner' AND metadata->>'fixture_namespace' IS NOT NULL;
  SELECT id INTO STRICT v_tutor_user FROM public.users WHERE email='tnm-stage-tutor02@example.test' AND role='tutor' AND metadata->>'fixture_namespace' IS NOT NULL;
  IF EXISTS(SELECT 1 FROM public.tutoring_requests WHERE learner_id=v_learner AND goal='lesson-evidence-v1:r2:approval-fixture') THEN RETURN; END IF;
  PERFORM 1 FROM public.users WHERE id IN(v_learner,v_tutor_user) ORDER BY id FOR UPDATE;
  SELECT id INTO STRICT v_tutor FROM public.tutor_profiles WHERE user_id=v_tutor_user AND moderation_status='approved' FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
    WHERE a.tutor_id=v_tutor AND a.status='submitted' AND c.learner_id<>v_learner
      AND NOT public.class_schedule_fits_tutor_availability_v3(c.id,v_tutor))
    THEN RAISE EXCEPTION 'Historical fixture could affect another learner; refusing'; END IF;
  SELECT o.id,o.discipline_id,o.session_minutes,p.fee_per_session_minor,p.currency INTO STRICT v_offering
    FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE o.tutor_id=v_tutor AND o.status='active' AND EXISTS(SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=o.id AND f.format='online')
    ORDER BY o.id LIMIT 1;
  v_start:=date_trunc('day',now())-interval '20 days'+interval '8 hours';
  PERFORM set_config('tnm.actor_user_id',v_tutor_user::text,true);
  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
    VALUES(v_tutor,v_start,v_start+make_interval(mins=>v_offering.session_minutes)) RETURNING id INTO v_free;
  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,goal,fee_per_session_minor,currency,discipline_id,offering_id)
    VALUES(v_learner,v_tutor,'direct','lesson-evidence-v1:r2:approval-fixture',v_offering.fee_per_session_minor,
      v_offering.currency,v_offering.discipline_id,v_offering.id) RETURNING id INTO v_request;
  INSERT INTO public.request_formats(request_id,format) VALUES(v_request,'online');
  INSERT INTO public.request_levels(request_id,education_level_id)
    SELECT v_request,education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=v_offering.id;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_tutor_availability_slot_id)
    VALUES(v_request,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_free) RETURNING id INTO v_slot;
  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,source_tutor_availability_slot_id,
    source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
    VALUES(v_request,v_tutor,v_learner,'direct',v_free,v_slot,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_offering.session_minutes)
    RETURNING id INTO v_confirmed;
  INSERT INTO public.lessons(request_id,request_schedule_slot_id,tutor_id,learner_id,starts_at,ends_at,format,fee_per_session_minor,currency,
    discipline_id,offering_id,learning_title_snapshot,confirmed_schedule_slot_id)
    VALUES(v_request,v_slot,v_tutor,v_learner,v_start,v_start+make_interval(mins=>v_offering.session_minutes),'online',
      v_offering.fee_per_session_minor,v_offering.currency,v_offering.discipline_id,v_offering.id,
      'lesson-evidence-v1:r2:approval-fixture',v_confirmed);
  UPDATE public.tutoring_requests SET status='accepted',accepted_at=now() WHERE id=v_request;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(v_tutor_user,'sandbox.fixture.historical_lesson','tutoring_requests',v_request,jsonb_build_object('namespace','wallet-staging-v1','synthetic',true));
END $$;
COMMIT;
SELECT l.id,l.request_id,l.fee_per_session_minor::text AS fee,l.status,l.ends_at
  FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
  JOIN public.users u ON u.id=r.learner_id WHERE u.email='tnm-stage-learner02@example.test'
  AND r.goal='lesson-evidence-v1:r2:approval-fixture';

-- Explicit synthetic historical fixture for the authorized Staging pair only.
-- Never changes an existing lesson's time/status or disables a trigger.
BEGIN;
DO $$
DECLARE v_learner uuid;v_tutor_user uuid;v_tutor uuid;v_offering record;v_request uuid;v_free uuid;v_slot uuid;v_confirmed uuid;v_start timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT id INTO STRICT v_learner FROM public.users WHERE email='tnm-stage-learner02@example.test' AND role='learner' AND metadata->>'fixture_namespace' IS NOT NULL;
  SELECT id INTO STRICT v_tutor_user FROM public.users WHERE email='tnm-stage-tutor02@example.test' AND role='tutor' AND metadata->>'fixture_namespace' IS NOT NULL;
  IF EXISTS(SELECT 1 FROM public.tutoring_requests WHERE learner_id=v_learner AND goal='lesson-evidence-v1:r2:admin-refund-fixture') THEN RETURN; END IF;
  PERFORM 1 FROM public.users WHERE id IN(v_learner,v_tutor_user) ORDER BY id FOR UPDATE;
  SELECT id INTO STRICT v_tutor FROM public.tutor_profiles WHERE user_id=v_tutor_user AND moderation_status='approved' FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
    WHERE a.tutor_id=v_tutor AND a.status='submitted' AND c.learner_id<>v_learner
      AND NOT public.class_schedule_fits_tutor_availability_v3(c.id,v_tutor))
    THEN RAISE EXCEPTION 'Historical fixture could affect another learner; refusing'; END IF;
  SELECT o.id,o.discipline_id,o.session_minutes,p.fee_per_session_minor,p.currency INTO STRICT v_offering
    FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE o.tutor_id=v_tutor AND o.status='active' AND EXISTS(SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=o.id AND f.format='online')
    ORDER BY o.id LIMIT 1;
  v_start:=date_trunc('day',now())-interval '21 days'+interval '8 hours';
  PERFORM set_config('tnm.actor_user_id',v_tutor_user::text,true);
  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
    VALUES(v_tutor,v_start,v_start+make_interval(mins=>v_offering.session_minutes)) RETURNING id INTO v_free;
  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,goal,fee_per_session_minor,currency,discipline_id,offering_id)
    VALUES(v_learner,v_tutor,'direct','lesson-evidence-v1:r2:admin-refund-fixture',v_offering.fee_per_session_minor,
      v_offering.currency,v_offering.discipline_id,v_offering.id) RETURNING id INTO v_request;
  INSERT INTO public.request_formats(request_id,format) VALUES(v_request,'online');
  INSERT INTO public.request_levels(request_id,education_level_id)
    SELECT v_request,education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=v_offering.id;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_tutor_availability_slot_id)
    VALUES(v_request,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_free) RETURNING id INTO v_slot;
  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,source_tutor_availability_slot_id,
    source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
    VALUES(v_request,v_tutor,v_learner,'direct',v_free,v_slot,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_offering.session_minutes)
    RETURNING id INTO v_confirmed;
  INSERT INTO public.lessons(request_id,request_schedule_slot_id,tutor_id,learner_id,starts_at,ends_at,format,fee_per_session_minor,currency,
    discipline_id,offering_id,learning_title_snapshot,confirmed_schedule_slot_id)
    VALUES(v_request,v_slot,v_tutor,v_learner,v_start,v_start+make_interval(mins=>v_offering.session_minutes),'online',
      v_offering.fee_per_session_minor,v_offering.currency,v_offering.discipline_id,v_offering.id,
      'lesson-evidence-v1:r2:admin-refund-fixture',v_confirmed);
  UPDATE public.tutoring_requests SET status='accepted',accepted_at=now() WHERE id=v_request;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(v_tutor_user,'sandbox.fixture.historical_lesson','tutoring_requests',v_request,jsonb_build_object('namespace','wallet-staging-v1','synthetic',true));
END $$;
COMMIT;
SELECT l.id,l.request_id,l.fee_per_session_minor::text AS fee,l.status,l.ends_at
  FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
  JOIN public.users u ON u.id=r.learner_id WHERE u.email='tnm-stage-learner02@example.test'
  AND r.goal='lesson-evidence-v1:r2:admin-refund-fixture';

-- Explicit synthetic historical fixture for the authorized Staging pair only.
-- Never changes an existing lesson's time/status or disables a trigger.
BEGIN;
DO $$
DECLARE v_learner uuid;v_tutor_user uuid;v_tutor uuid;v_offering record;v_request uuid;v_free uuid;v_slot uuid;v_confirmed uuid;v_start timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT id INTO STRICT v_learner FROM public.users WHERE email='tnm-stage-learner02@example.test' AND role='learner' AND metadata->>'fixture_namespace' IS NOT NULL;
  SELECT id INTO STRICT v_tutor_user FROM public.users WHERE email='tnm-stage-tutor02@example.test' AND role='tutor' AND metadata->>'fixture_namespace' IS NOT NULL;
  IF EXISTS(SELECT 1 FROM public.tutoring_requests WHERE learner_id=v_learner AND goal='lesson-evidence-v1:r2:admin-release-fixture') THEN RETURN; END IF;
  PERFORM 1 FROM public.users WHERE id IN(v_learner,v_tutor_user) ORDER BY id FOR UPDATE;
  SELECT id INTO STRICT v_tutor FROM public.tutor_profiles WHERE user_id=v_tutor_user AND moderation_status='approved' FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
    WHERE a.tutor_id=v_tutor AND a.status='submitted' AND c.learner_id<>v_learner
      AND NOT public.class_schedule_fits_tutor_availability_v3(c.id,v_tutor))
    THEN RAISE EXCEPTION 'Historical fixture could affect another learner; refusing'; END IF;
  SELECT o.id,o.discipline_id,o.session_minutes,p.fee_per_session_minor,p.currency INTO STRICT v_offering
    FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE o.tutor_id=v_tutor AND o.status='active' AND EXISTS(SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=o.id AND f.format='online')
    ORDER BY o.id LIMIT 1;
  v_start:=date_trunc('day',now())-interval '22 days'+interval '8 hours';
  PERFORM set_config('tnm.actor_user_id',v_tutor_user::text,true);
  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
    VALUES(v_tutor,v_start,v_start+make_interval(mins=>v_offering.session_minutes)) RETURNING id INTO v_free;
  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,goal,fee_per_session_minor,currency,discipline_id,offering_id)
    VALUES(v_learner,v_tutor,'direct','lesson-evidence-v1:r2:admin-release-fixture',v_offering.fee_per_session_minor,
      v_offering.currency,v_offering.discipline_id,v_offering.id) RETURNING id INTO v_request;
  INSERT INTO public.request_formats(request_id,format) VALUES(v_request,'online');
  INSERT INTO public.request_levels(request_id,education_level_id)
    SELECT v_request,education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=v_offering.id;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_tutor_availability_slot_id)
    VALUES(v_request,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_free) RETURNING id INTO v_slot;
  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,source_tutor_availability_slot_id,
    source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
    VALUES(v_request,v_tutor,v_learner,'direct',v_free,v_slot,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_offering.session_minutes)
    RETURNING id INTO v_confirmed;
  INSERT INTO public.lessons(request_id,request_schedule_slot_id,tutor_id,learner_id,starts_at,ends_at,format,fee_per_session_minor,currency,
    discipline_id,offering_id,learning_title_snapshot,confirmed_schedule_slot_id)
    VALUES(v_request,v_slot,v_tutor,v_learner,v_start,v_start+make_interval(mins=>v_offering.session_minutes),'online',
      v_offering.fee_per_session_minor,v_offering.currency,v_offering.discipline_id,v_offering.id,
      'lesson-evidence-v1:r2:admin-release-fixture',v_confirmed);
  UPDATE public.tutoring_requests SET status='accepted',accepted_at=now() WHERE id=v_request;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(v_tutor_user,'sandbox.fixture.historical_lesson','tutoring_requests',v_request,jsonb_build_object('namespace','wallet-staging-v1','synthetic',true));
END $$;
COMMIT;
SELECT l.id,l.request_id,l.fee_per_session_minor::text AS fee,l.status,l.ends_at
  FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
  JOIN public.users u ON u.id=r.learner_id WHERE u.email='tnm-stage-learner02@example.test'
  AND r.goal='lesson-evidence-v1:r2:admin-release-fixture';

-- Explicit synthetic historical fixture for the authorized Staging pair only.
-- Never changes an existing lesson's time/status or disables a trigger.
BEGIN;
DO $$
DECLARE v_learner uuid;v_tutor_user uuid;v_tutor uuid;v_offering record;v_request uuid;v_free uuid;v_slot uuid;v_confirmed uuid;v_start timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT id INTO STRICT v_learner FROM public.users WHERE email='tnm-stage-learner02@example.test' AND role='learner' AND metadata->>'fixture_namespace' IS NOT NULL;
  SELECT id INTO STRICT v_tutor_user FROM public.users WHERE email='tnm-stage-tutor02@example.test' AND role='tutor' AND metadata->>'fixture_namespace' IS NOT NULL;
  IF EXISTS(SELECT 1 FROM public.tutoring_requests WHERE learner_id=v_learner AND goal='lesson-evidence-v1:r2:rollback-fixture') THEN RETURN; END IF;
  PERFORM 1 FROM public.users WHERE id IN(v_learner,v_tutor_user) ORDER BY id FOR UPDATE;
  SELECT id INTO STRICT v_tutor FROM public.tutor_profiles WHERE user_id=v_tutor_user AND moderation_status='approved' FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.class_applications a JOIN public.class_posts c ON c.id=a.class_post_id
    WHERE a.tutor_id=v_tutor AND a.status='submitted' AND c.learner_id<>v_learner
      AND NOT public.class_schedule_fits_tutor_availability_v3(c.id,v_tutor))
    THEN RAISE EXCEPTION 'Historical fixture could affect another learner; refusing'; END IF;
  SELECT o.id,o.discipline_id,o.session_minutes,p.fee_per_session_minor,p.currency INTO STRICT v_offering
    FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE o.tutor_id=v_tutor AND o.status='active' AND EXISTS(SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=o.id AND f.format='online')
    ORDER BY o.id LIMIT 1;
  v_start:=date_trunc('day',now())-interval '23 days'+interval '8 hours';
  PERFORM set_config('tnm.actor_user_id',v_tutor_user::text,true);
  INSERT INTO public.tutor_availability_slots(tutor_id,starts_at,ends_at)
    VALUES(v_tutor,v_start,v_start+make_interval(mins=>v_offering.session_minutes)) RETURNING id INTO v_free;
  INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,goal,fee_per_session_minor,currency,discipline_id,offering_id)
    VALUES(v_learner,v_tutor,'direct','lesson-evidence-v1:r2:rollback-fixture',v_offering.fee_per_session_minor,
      v_offering.currency,v_offering.discipline_id,v_offering.id) RETURNING id INTO v_request;
  INSERT INTO public.request_formats(request_id,format) VALUES(v_request,'online');
  INSERT INTO public.request_levels(request_id,education_level_id)
    SELECT v_request,education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=v_offering.id;
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at,source_tutor_availability_slot_id)
    VALUES(v_request,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_free) RETURNING id INTO v_slot;
  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,source_tutor_availability_slot_id,
    source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
    VALUES(v_request,v_tutor,v_learner,'direct',v_free,v_slot,v_start,v_start+make_interval(mins=>v_offering.session_minutes),v_offering.session_minutes)
    RETURNING id INTO v_confirmed;
  INSERT INTO public.lessons(request_id,request_schedule_slot_id,tutor_id,learner_id,starts_at,ends_at,format,fee_per_session_minor,currency,
    discipline_id,offering_id,learning_title_snapshot,confirmed_schedule_slot_id)
    VALUES(v_request,v_slot,v_tutor,v_learner,v_start,v_start+make_interval(mins=>v_offering.session_minutes),'online',
      v_offering.fee_per_session_minor,v_offering.currency,v_offering.discipline_id,v_offering.id,
      'lesson-evidence-v1:r2:rollback-fixture',v_confirmed);
  UPDATE public.tutoring_requests SET status='accepted',accepted_at=now() WHERE id=v_request;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(v_tutor_user,'sandbox.fixture.historical_lesson','tutoring_requests',v_request,jsonb_build_object('namespace','wallet-staging-v1','synthetic',true));
END $$;
COMMIT;
SELECT l.id,l.request_id,l.fee_per_session_minor::text AS fee,l.status,l.ends_at
  FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id
  JOIN public.users u ON u.id=r.learner_id WHERE u.email='tnm-stage-learner02@example.test'
  AND r.goal='lesson-evidence-v1:r2:rollback-fixture';
