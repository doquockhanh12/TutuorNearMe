BEGIN;

-- Existing canonical prices, snapshots and Auth admission are prerequisites, not replaced.
ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check
 CHECK(operation_kind IN ('learner_class','tutor_class','direct_request','class_offer','class_application',
 'chat_message','lesson_review','conversation_start','fixed_invitation','lesson_note','lesson_completion'));

-- A draft is setup. Publication and commerce require independent identity and moderation truth.
DROP POLICY tnm_backend_insert ON public.tutor_offerings;
DROP POLICY tnm_backend_offering_archive ON public.tutor_offerings;
GRANT UPDATE(title,description,discipline_id,session_minutes,status,updated_at) ON public.tutor_offerings TO tnm_backend;
CREATE POLICY tnm_backend_offering_create ON public.tutor_offerings FOR INSERT TO tnm_backend WITH CHECK(
 status='draft' AND fee_minor IS NULL AND currency='VND'
 AND EXISTS(SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
 WHERE t.id=tutor_id AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 AND u.role='tutor' AND u.status='active'));
CREATE POLICY tnm_backend_offering_manage ON public.tutor_offerings FOR UPDATE TO tnm_backend
 USING(EXISTS(SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
 WHERE t.id=tutor_id AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND u.role='tutor' AND u.status='active'))
 WITH CHECK(status IN ('draft','active','archived') AND EXISTS(
 SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id WHERE t.id=tutor_id
 AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND u.role='tutor' AND u.status='active'
 AND (tutor_offerings.status<>'active' OR (u.identity_verification_status='verified' AND t.moderation_status='approved'))));

CREATE FUNCTION tnm_private.phase12_guard_offering() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
 IF current_user<>'tnm_backend' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'draft' AND ROW(NEW.title,NEW.description,NEW.discipline_id,NEW.session_minutes)
   IS DISTINCT FROM ROW(OLD.title,OLD.description,OLD.discipline_id,OLD.session_minutes) THEN
   RAISE EXCEPTION 'Published offering content is immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT(
   (OLD.status='draft' AND NEW.status IN ('active','archived')) OR
   (OLD.status IN ('active','paused') AND NEW.status='archived')) THEN
   RAISE EXCEPTION 'Offering state transition is unavailable' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.status<>'archived' AND (NEW.title !~ '[^[:space:]]' OR char_length(NEW.description)>5000
  OR NOT EXISTS(SELECT 1 FROM public.disciplines d WHERE d.id=NEW.discipline_id AND d.is_active)) THEN
  RAISE EXCEPTION 'Offering content or catalog is unavailable' USING ERRCODE='23514';
 END IF;
 IF NEW.status='active' AND (NOT EXISTS(
  SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
  WHERE t.id=NEW.tutor_id AND u.status='active' AND u.role='tutor'
  AND u.identity_verification_status='verified' AND t.moderation_status='approved')
  OR NOT EXISTS(SELECT 1 FROM public.class_listing_prices p WHERE p.tutor_offering_id=NEW.id)
  OR NOT EXISTS(SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=NEW.id)
  OR EXISTS(SELECT 1 FROM public.tutor_offering_education_levels l JOIN public.education_levels e ON e.id=l.education_level_id
   WHERE l.offering_id=NEW.id AND (NOT e.is_active OR NOT e.is_selectable))) THEN
   RAISE EXCEPTION 'Offering is not eligible for publication' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION tnm_private.phase12_guard_offering() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
CREATE TRIGGER phase12_offering_guard BEFORE INSERT OR UPDATE ON public.tutor_offerings
 FOR EACH ROW EXECUTE FUNCTION tnm_private.phase12_guard_offering();

GRANT SELECT ON public.tutor_offering_education_levels TO tnm_backend;
CREATE POLICY tnm_backend_offering_levels_read ON public.tutor_offering_education_levels FOR SELECT TO tnm_backend USING(true);
GRANT INSERT(offering_id,education_level_id) ON public.tutor_offering_education_levels TO tnm_backend;
GRANT DELETE ON public.tutor_offering_education_levels,public.tutor_offering_formats TO tnm_backend;
DROP POLICY tnm_backend_insert ON public.tutor_offering_formats;
CREATE POLICY tnm_backend_offering_format_create ON public.tutor_offering_formats FOR INSERT TO tnm_backend WITH CHECK(
 EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
 WHERE o.id=offering_id AND o.status='draft' AND t.user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid));
CREATE POLICY tnm_backend_offering_format_delete ON public.tutor_offering_formats FOR DELETE TO tnm_backend USING(
 EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
 WHERE o.id=offering_id AND o.status='draft' AND t.user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid));
CREATE POLICY tnm_backend_offering_level_create ON public.tutor_offering_education_levels FOR INSERT TO tnm_backend WITH CHECK(
 EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
 WHERE o.id=offering_id AND o.status='draft' AND t.user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid)
 AND EXISTS(SELECT 1 FROM public.education_levels e WHERE e.id=education_level_id AND e.is_active AND e.is_selectable));
CREATE POLICY tnm_backend_offering_level_delete ON public.tutor_offering_education_levels FOR DELETE TO tnm_backend USING(
 EXISTS(SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
 WHERE o.id=offering_id AND o.status='draft' AND t.user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid));

-- Legacy contexts stay nullable: do not guess pairs or rewrite historic memberships.
ALTER TABLE public.conversations ADD COLUMN tutor_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
 ADD COLUMN learner_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
 ADD CONSTRAINT conversations_pair_complete_ck CHECK(
 (tutor_user_id IS NULL AND learner_user_id IS NULL) OR
 (tutor_user_id IS NOT NULL AND learner_user_id IS NOT NULL AND tutor_user_id<>learner_user_id));
CREATE UNIQUE INDEX conversations_open_pair_context_uq
 ON public.conversations(tutor_user_id,learner_user_id,class_post_id) NULLS NOT DISTINCT
 WHERE closed_at IS NULL AND kind='tutoring' AND tutor_user_id IS NOT NULL;
GRANT INSERT(kind,class_post_id,tutor_user_id,learner_user_id) ON public.conversations TO tnm_backend;
CREATE POLICY tnm_backend_conversation_start ON public.conversations FOR INSERT TO tnm_backend WITH CHECK(
 kind='tutoring' AND closed_at IS NULL AND last_message_at IS NULL
 AND nullif(current_setting('tnm.actor_user_id',true),'')::uuid IN (tutor_user_id,learner_user_id)
 AND EXISTS(SELECT 1 FROM public.users u JOIN public.tutor_profiles t ON t.user_id=u.id
 WHERE u.id=tutor_user_id AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified' AND t.moderation_status='approved')
 AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=learner_user_id AND u.role='learner' AND u.status='active' AND u.identity_verification_status='verified')
 AND (class_post_id IS NULL OR EXISTS(SELECT 1 FROM public.class_posts c
 WHERE c.id=class_post_id AND c.learner_id=learner_user_id AND c.status='open' AND c.moderation_status='approved'
 AND c.selected_application_id IS NULL AND (c.expires_at IS NULL OR c.expires_at>clock_timestamp()))));
GRANT INSERT(conversation_id,user_id) ON public.conversation_participants TO tnm_backend;
CREATE POLICY tnm_backend_conversation_participant_create ON public.conversation_participants FOR INSERT TO tnm_backend WITH CHECK(
 EXISTS(SELECT 1 FROM public.conversations c WHERE c.id=conversation_id AND c.kind='tutoring' AND c.closed_at IS NULL
 AND user_id IN(c.tutor_user_id,c.learner_user_id)
 AND nullif(current_setting('tnm.actor_user_id',true),'')::uuid IN(c.tutor_user_id,c.learner_user_id))
 AND left_at IS NULL AND last_read_at IS NULL);
CREATE POLICY tnm_backend_fixed_invitation_message ON public.messages FOR INSERT TO tnm_backend WITH CHECK(
 type='custom_offer' AND body IS NULL AND sender_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 AND EXISTS(SELECT 1 FROM public.users u JOIN public.tutor_profiles t ON t.user_id=u.id
 WHERE u.id=sender_id AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified' AND t.moderation_status='approved')
 AND EXISTS(SELECT 1 FROM public.conversation_participants p JOIN public.conversations c ON c.id=p.conversation_id
 WHERE p.conversation_id=messages.conversation_id AND p.user_id=sender_id AND p.left_at IS NULL
 AND c.kind='tutoring' AND c.closed_at IS NULL)
 AND (SELECT count(*) FROM public.conversation_participants p WHERE p.conversation_id=messages.conversation_id)=2
 AND EXISTS(SELECT 1 FROM public.conversation_participants p JOIN public.users u ON u.id=p.user_id
 WHERE p.conversation_id=messages.conversation_id AND u.role='learner' AND u.status='active' AND u.identity_verification_status='verified')
 AND NOT EXISTS(SELECT 1 FROM public.conversation_participants p WHERE p.conversation_id=messages.conversation_id AND p.left_at IS NOT NULL));

-- Private tutor notes are a separate read permission, never part of Learner lesson projections.
GRANT UPDATE(declined_at) ON public.commercial_offers TO tnm_backend;
DROP POLICY tnm_backend_update ON public.commercial_offers;
CREATE POLICY tnm_backend_fixed_offer_transition ON public.commercial_offers FOR UPDATE TO tnm_backend
 USING(nullif(current_setting('tnm.actor_user_id',true),'')::uuid IN(tutor_user_id,learner_user_id)
 AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 AND u.status='active' AND u.identity_verification_status='verified' AND u.role IN('learner','tutor')))
 WITH CHECK((status IN('accepted','declined') AND learner_user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid)
 OR (status='withdrawn' AND tutor_user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid));
CREATE FUNCTION tnm_private.phase12_guard_offer_exit() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
 IF current_user='tnm_backend' AND (OLD.status<>'pending' OR NEW.status NOT IN('accepted','declined','withdrawn')) THEN
  RAISE EXCEPTION 'Only a pending fixed invitation can transition' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION tnm_private.phase12_guard_offer_exit() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
CREATE TRIGGER phase12_offer_exit_guard BEFORE UPDATE ON public.commercial_offers
 FOR EACH ROW EXECUTE FUNCTION tnm_private.phase12_guard_offer_exit();

ALTER TABLE public.lesson_learning_records ADD COLUMN note_revision bigint NOT NULL DEFAULT 0
 CHECK(note_revision>=0);
GRANT SELECT(lesson_id,tutor_notes,updated_by,updated_at,note_revision) ON public.lesson_learning_records TO tnm_backend;
GRANT INSERT(lesson_id,tutor_notes,updated_by,note_revision) ON public.lesson_learning_records TO tnm_backend;
GRANT UPDATE(tutor_notes,updated_by,updated_at,note_revision) ON public.lesson_learning_records TO tnm_backend;
CREATE POLICY tnm_backend_private_note_read ON public.lesson_learning_records FOR SELECT TO tnm_backend USING(
 EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.users u ON u.id=t.user_id
 WHERE l.id=lesson_id AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND u.role='tutor' AND u.status='active'));
CREATE POLICY tnm_backend_private_note_insert ON public.lesson_learning_records FOR INSERT TO tnm_backend WITH CHECK(
 updated_by=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND note_revision=1
 AND progress_summary IS NULL AND homework_instructions IS NULL AND char_length(tutor_notes)<=5000
 AND EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.users u ON u.id=t.user_id
 WHERE l.id=lesson_id AND u.id=updated_by AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'));
CREATE POLICY tnm_backend_private_note_update ON public.lesson_learning_records FOR UPDATE TO tnm_backend
 USING(EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
 WHERE l.id=lesson_id AND t.user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid))
 WITH CHECK(updated_by=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND char_length(tutor_notes)<=5000
 AND EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.users u ON u.id=t.user_id
 WHERE l.id=lesson_id AND u.id=updated_by AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'));
CREATE FUNCTION tnm_private.phase12_guard_note() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
 IF current_user='tnm_backend' AND TG_OP='UPDATE' AND (
  NEW.note_revision<>OLD.note_revision+1 OR NEW.progress_summary IS DISTINCT FROM OLD.progress_summary
  OR NEW.homework_instructions IS DISTINCT FROM OLD.homework_instructions OR NEW.lesson_id<>OLD.lesson_id) THEN
  RAISE EXCEPTION 'Private note revision or immutable fields changed' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION tnm_private.phase12_guard_note() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
CREATE TRIGGER phase12_note_guard BEFORE UPDATE ON public.lesson_learning_records
 FOR EACH ROW EXECUTE FUNCTION tnm_private.phase12_guard_note();

-- User-approved completion changes lifecycle only. No release, ledger or escrow writes.
GRANT UPDATE(status,completed_at,updated_at) ON public.lessons TO tnm_backend;
CREATE POLICY tnm_backend_lesson_complete ON public.lessons FOR UPDATE TO tnm_backend
 USING(EXISTS(SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id WHERE t.id=tutor_id
 AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'))
 WITH CHECK(status='completed' AND completed_at IS NOT NULL AND ends_at<=clock_timestamp()
 AND EXISTS(SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id WHERE t.id=tutor_id
 AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'));
CREATE FUNCTION tnm_private.phase12_guard_completion() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
 IF current_user='tnm_backend' THEN
  IF OLD.status<>'scheduled' OR NEW.status<>'completed' OR OLD.completed_at IS NOT NULL
   OR NEW.ends_at>clock_timestamp() THEN
   RAISE EXCEPTION 'Only an ended scheduled lesson can complete' USING ERRCODE='23514';
  END IF;
  NEW.completed_at:=clock_timestamp();
  NEW.updated_at:=NEW.completed_at;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION tnm_private.phase12_guard_completion() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
CREATE TRIGGER phase12_completion_guard BEFORE UPDATE ON public.lessons
 FOR EACH ROW EXECUTE FUNCTION tnm_private.phase12_guard_completion();

COMMIT;
