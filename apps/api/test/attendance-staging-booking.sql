-- Explicit authorized synthetic fixture; real constraints, scheduling lease and balanced sandbox posting remain active.
BEGIN;
DO $$
DECLARE tutor_user uuid:='1baac0d2-a9e4-43fe-9198-38357c27a7dd'; learner uuid:='02550408-ce9f-4647-8def-a4e610537e6f';
 run text:='attendance-1794052973223-0d6c8ea3'; tutor uuid; offering uuid; addr uuid; request uuid; discipline uuid; level uuid;
 wallet uuid; clearing uuid; base timestamptz:=date_trunc('minute',clock_timestamp())+interval '4 minutes'; slot record; confirmed uuid; batch uuid; lease uuid:=gen_random_uuid(); i integer; w integer;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF EXISTS(SELECT 1 FROM public.tutoring_requests WHERE goal=run) THEN RETURN; END IF;
 SELECT id INTO STRICT tutor FROM public.tutor_profiles WHERE user_id=tutor_user AND moderation_status='approved';
 IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=learner AND metadata->>'fixture_namespace'=run) THEN RAISE EXCEPTION 'Fixture boundary required'; END IF;
 INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES(learner,'user_available','VND'),(tutor_user,'user_available','VND') ON CONFLICT DO NOTHING;
 SELECT id INTO STRICT wallet FROM public.financial_accounts WHERE owner_user_id=learner AND account_type='user_available' AND currency='VND';
 SELECT id INTO STRICT clearing FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND';
 PERFORM tnm_private.wallet_sandbox_post('deposit',learner,clearing,wallet,2000000,run||':test-funding');
 SELECT id INTO discipline FROM public.disciplines WHERE level_scheme IN ('academic','mixed') ORDER BY id LIMIT 1;
 SELECT id INTO level FROM public.education_levels WHERE is_selectable ORDER BY id LIMIT 1;
 PERFORM set_config('tnm.actor_user_id',tutor_user::text,true);
 INSERT INTO public.tutor_offerings(tutor_id,discipline_id,title,session_minutes,status) VALUES(tutor,discipline,run,15,'draft') RETURNING id INTO offering;
 INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor,currency) VALUES(offering,100000,'VND');
 INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES(offering,'in_person');
 INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES(offering,level);
 FOR i IN 0..2 LOOP
  INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
  VALUES(offering,extract(isodow FROM base AT TIME ZONE 'Asia/Ho_Chi_Minh'),((base+i*interval '20 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh')::time,'Asia/Ho_Chi_Minh',1);
 END LOOP;
 UPDATE public.tutor_offerings SET status='active' WHERE id=offering;
 INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES(learner,'SYNTHETIC TRAINING LOCATION - NOT A RESIDENCE',10.8,106.7) RETURNING id INTO addr;
 PERFORM set_config('tnm.actor_user_id',learner::text,true);
 INSERT INTO public.tutoring_requests(learner_id,tutor_id,source_type,goal,fee_per_session_minor,currency,discipline_id,offering_id,address_id)
 VALUES(learner,tutor,'direct',run,100000,'VND',discipline,offering,addr) RETURNING id INTO request;
 INSERT INTO public.request_formats(request_id,format) VALUES(request,'in_person');
 INSERT INTO public.request_levels(request_id,education_level_id) VALUES(request,level);
 FOR w IN 0..3 LOOP FOR i IN 0..2 LOOP
  INSERT INTO public.request_schedule_slots(request_id,starts_at,ends_at) VALUES(request,base+w*interval '7 days'+i*interval '20 minutes',base+w*interval '7 days'+i*interval '20 minutes'+interval '15 minutes');
 END LOOP; END LOOP;
 PERFORM tnm_private.reserve_request_tuition(request);
 PERFORM set_config('tnm.actor_user_id',tutor_user::text,true);
 INSERT INTO tnm_private.scheduling_batches(tutor_id,opened_at,closes_at,status,lease_token,lease_until,attempts)
 VALUES(tutor,clock_timestamp()-interval '2 seconds',clock_timestamp()-interval '1 second','processing',lease,clock_timestamp()+interval '30 seconds',1) RETURNING id INTO batch;
 INSERT INTO tnm_private.scheduling_candidates(request_id,batch_id,actor_id,operation_id,arrived_at) VALUES(request,batch,tutor_user,gen_random_uuid(),clock_timestamp()-interval '2 seconds');
 PERFORM set_config('tnm.scheduling_batch_id',batch::text,true);PERFORM set_config('tnm.scheduling_lease_token',lease::text,true);
 FOR slot IN SELECT * FROM public.request_schedule_slots WHERE request_id=request ORDER BY starts_at LOOP
  INSERT INTO public.confirmed_schedule_slots(request_id,tutor_id,learner_id,source_type,source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
  VALUES(request,tutor,learner,'direct',slot.id,slot.starts_at,slot.ends_at,15) RETURNING id INTO confirmed;
  INSERT INTO public.lessons(request_id,request_schedule_slot_id,tutor_id,learner_id,starts_at,ends_at,format,address_snapshot,latitude,longitude,fee_per_session_minor,currency,discipline_id,offering_id,learning_title_snapshot,confirmed_schedule_slot_id,education_level_ids_snapshot)
  VALUES(request,slot.id,tutor,learner,slot.starts_at,slot.ends_at,'in_person','SYNTHETIC TRAINING LOCATION',10.8,106.7,100000,'VND',discipline,offering,run,confirmed,ARRAY[level]);
 END LOOP;
 PERFORM tnm_private.bind_request_tuition(request);
 UPDATE public.tutoring_requests SET status='accepted',accepted_at=clock_timestamp() WHERE id=request;
 UPDATE tnm_private.scheduling_batches SET status='completed',lease_token=NULL,lease_until=NULL,result=jsonb_build_object('synthetic_fixture',true,'winnerIds',jsonb_build_array(request)) WHERE id=batch;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(tutor_user,'sandbox.fixture.attendance_contract','tutoring_requests',request,jsonb_build_object('namespace',run,'synthetic',true,'test_money_no_real_value',true));
END $$;
SELECT set_config('tnm.actor_user_id','1baac0d2-a9e4-43fe-9198-38357c27a7dd',true);
SELECT l.id,l.starts_at,l.ends_at,tnm_private.lesson_workflow_funded('1baac0d2-a9e4-43fe-9198-38357c27a7dd',l.id) funded FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id WHERE r.goal='attendance-1794052973223-0d6c8ea3' ORDER BY l.starts_at;

COMMIT;
