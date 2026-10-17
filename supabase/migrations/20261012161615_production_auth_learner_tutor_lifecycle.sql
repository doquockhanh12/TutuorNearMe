-- Additive application permissions. No provider, financial, identity or Admin write authority.
BEGIN;

ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check
  CHECK (operation_kind IN ('learner_class','tutor_class','direct_request','class_offer','class_application','chat_message','lesson_review'));

GRANT SELECT ON public.saved_tutors, public.lesson_reviews TO tnm_backend;
GRANT INSERT (learner_id,tutor_id) ON public.saved_tutors TO tnm_backend;
GRANT DELETE ON public.saved_tutors TO tnm_backend;
CREATE POLICY tnm_backend_saved_read ON public.saved_tutors FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_saved_insert ON public.saved_tutors FOR INSERT TO tnm_backend WITH CHECK (
  learner_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=learner_id AND u.role='learner' AND u.status='active')
  AND EXISTS (SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
    WHERE t.id=tutor_id AND t.moderation_status='approved' AND u.status='active' AND u.identity_verification_status='verified')
);
CREATE POLICY tnm_backend_saved_delete ON public.saved_tutors FOR DELETE TO tnm_backend
  USING (learner_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid);

GRANT UPDATE (title,learning_goal) ON public.class_posts TO tnm_backend;
GRANT UPDATE (rejected_at,cancelled_at) ON public.tutoring_requests TO tnm_backend;
GRANT UPDATE (withdrawn_at) ON public.class_applications TO tnm_backend;
GRANT UPDATE (status,updated_at) ON public.tutor_offerings TO tnm_backend;
CREATE POLICY tnm_backend_offering_archive ON public.tutor_offerings FOR UPDATE TO tnm_backend
  USING (true) WITH CHECK (status='archived');

GRANT INSERT (tutor_id,format) ON public.tutor_formats TO tnm_backend;
GRANT INSERT (tutor_id,education_level_id) ON public.tutor_levels TO tnm_backend;
GRANT DELETE ON public.tutor_formats, public.tutor_levels TO tnm_backend;
CREATE POLICY tnm_backend_format_insert ON public.tutor_formats FOR INSERT TO tnm_backend WITH CHECK (
  EXISTS (SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
    WHERE t.id=tutor_id AND u.status='active' AND u.role='tutor')
);
CREATE POLICY tnm_backend_level_insert ON public.tutor_levels FOR INSERT TO tnm_backend WITH CHECK (
  EXISTS (SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
    WHERE t.id=tutor_id AND u.status='active' AND u.role='tutor')
  AND EXISTS (SELECT 1 FROM public.education_levels e WHERE e.id=education_level_id AND e.is_active)
);
CREATE POLICY tnm_backend_format_delete ON public.tutor_formats FOR DELETE TO tnm_backend USING (true);
CREATE POLICY tnm_backend_level_delete ON public.tutor_levels FOR DELETE TO tnm_backend USING (true);

GRANT UPDATE (read_at) ON public.notifications TO tnm_backend;
CREATE POLICY tnm_backend_notification_read_ack ON public.notifications FOR UPDATE TO tnm_backend
  USING (recipient_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid)
  WITH CHECK (recipient_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND read_at IS NOT NULL);

GRANT INSERT (conversation_id,sender_id,type,body) ON public.messages TO tnm_backend;
GRANT UPDATE (last_message_at) ON public.conversations TO tnm_backend;
CREATE POLICY tnm_backend_text_message ON public.messages FOR INSERT TO tnm_backend WITH CHECK (
  sender_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND type='text'
  AND body IS NOT NULL AND char_length(body) BETWEEN 1 AND 4000 AND body ~ '[^[:space:]]'
  AND EXISTS (SELECT 1 FROM public.conversation_participants p JOIN public.conversations c ON c.id=p.conversation_id
    JOIN public.users u ON u.id=p.user_id WHERE p.conversation_id=messages.conversation_id AND p.user_id=sender_id
      AND p.left_at IS NULL AND c.kind='tutoring' AND c.closed_at IS NULL AND u.status='active' AND u.role IN ('learner','tutor'))
);
CREATE POLICY tnm_backend_conversation_touch ON public.conversations FOR UPDATE TO tnm_backend
  USING (kind='tutoring' AND EXISTS (SELECT 1 FROM public.conversation_participants p
    WHERE p.conversation_id=conversations.id AND p.user_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND p.left_at IS NULL))
  WITH CHECK (kind='tutoring' AND closed_at IS NULL);

-- A bounded row-lock proof avoids granting UPDATE on lessons just to use FOR SHARE.
CREATE FUNCTION tnm_private.lock_review_lesson(p_lesson_id uuid)
RETURNS TABLE(id uuid,status varchar,tutor_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $review_lock$
  SELECT l.id,l.status,l.tutor_id FROM public.lessons l
  WHERE l.id=p_lesson_id AND l.learner_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=l.learner_id AND u.role='learner'
      AND u.status='active' AND u.identity_verification_status='verified')
  FOR SHARE OF l;
$review_lock$;
REVOKE ALL ON FUNCTION tnm_private.lock_review_lesson(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.lock_review_lesson(uuid) TO tnm_backend;

GRANT INSERT (lesson_id,reviewer_id,reviewee_id,direction,rating,comment,moderation_status)
  ON public.lesson_reviews TO tnm_backend;
CREATE POLICY tnm_backend_review_read ON public.lesson_reviews FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_review_create ON public.lesson_reviews FOR INSERT TO tnm_backend WITH CHECK (
  reviewer_id = nullif(current_setting('tnm.actor_user_id',true),'')::uuid
  AND direction='learner_to_tutor' AND moderation_status='pending' AND moderated_by IS NULL
  AND moderated_at IS NULL AND moderation_reason IS NULL AND (comment IS NULL OR char_length(comment) BETWEEN 1 AND 2000)
  AND EXISTS (SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    JOIN public.users u ON u.id=l.learner_id WHERE l.id=lesson_id AND l.status='completed'
      AND l.learner_id=reviewer_id AND t.user_id=reviewee_id AND u.status='active'
      AND u.role='learner' AND u.identity_verification_status='verified')
);

CREATE TABLE tnm_private.api_rate_limit_buckets (
  bucket_key char(64) PRIMARY KEY CHECK (bucket_key ~ '^[0-9a-f]{64}$'),
  total_hits integer NOT NULL CHECK (total_hits>=0),
  expires_at timestamptz NOT NULL,
  blocked_until timestamptz
);
CREATE INDEX api_rate_limit_expiry_idx ON tnm_private.api_rate_limit_buckets(expires_at);
ALTER TABLE tnm_private.api_rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.api_rate_limit_buckets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.api_rate_limit_buckets FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON tnm_private.api_rate_limit_buckets TO tnm_backend;
CREATE POLICY tnm_backend_rate_read ON tnm_private.api_rate_limit_buckets FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_rate_insert ON tnm_private.api_rate_limit_buckets FOR INSERT TO tnm_backend WITH CHECK (true);
CREATE POLICY tnm_backend_rate_update ON tnm_private.api_rate_limit_buckets FOR UPDATE TO tnm_backend USING (true) WITH CHECK (true);
CREATE POLICY tnm_backend_rate_cleanup ON tnm_private.api_rate_limit_buckets FOR DELETE TO tnm_backend USING (true);

CREATE FUNCTION tnm_private.api_rate_limit_increment(p_key text,p_ttl integer,p_limit integer,p_block integer)
RETURNS TABLE(total_hits integer,time_to_expire integer,is_blocked boolean,time_to_block_expire integer)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $rate$
DECLARE v_now timestamptz; v_row tnm_private.api_rate_limit_buckets%ROWTYPE;
BEGIN
  IF p_key !~ '^[0-9a-f]{64}$' OR p_ttl NOT BETWEEN 1 AND 86400000 OR p_limit NOT BETWEEN 1 AND 1000000
    OR p_block NOT BETWEEN 1 AND 86400000 THEN RAISE EXCEPTION 'Invalid rate limit contract' USING errcode='22023'; END IF;
  INSERT INTO tnm_private.api_rate_limit_buckets(bucket_key,total_hits,expires_at)
    VALUES(p_key,0,clock_timestamp()+p_ttl*interval '1 millisecond') ON CONFLICT DO NOTHING;
  SELECT b.* INTO v_row FROM tnm_private.api_rate_limit_buckets b WHERE b.bucket_key=p_key FOR UPDATE;
  v_now:=clock_timestamp();
  IF (v_row.blocked_until IS NOT NULL AND v_row.blocked_until<=v_now)
    OR (v_row.blocked_until IS NULL AND v_row.expires_at<=v_now) THEN
    v_row.total_hits:=0; v_row.expires_at:=v_now+p_ttl*interval '1 millisecond'; v_row.blocked_until:=NULL;
  END IF;
  IF v_row.blocked_until IS NULL THEN
    v_row.total_hits:=least(v_row.total_hits+1,2147483647);
    IF v_row.total_hits>p_limit THEN v_row.blocked_until:=v_now+p_block*interval '1 millisecond'; END IF;
  END IF;
  UPDATE tnm_private.api_rate_limit_buckets b SET total_hits=v_row.total_hits,expires_at=v_row.expires_at,
    blocked_until=v_row.blocked_until WHERE b.bucket_key=p_key;
  -- Bounded maintenance skips live locks; raw identifiers and credentials are never stored.
  DELETE FROM tnm_private.api_rate_limit_buckets b WHERE b.bucket_key IN (
    SELECT x.bucket_key FROM tnm_private.api_rate_limit_buckets x
    WHERE x.expires_at<v_now-interval '1 day' AND (x.blocked_until IS NULL OR x.blocked_until<v_now-interval '1 day')
    ORDER BY x.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
  );
  RETURN QUERY SELECT v_row.total_hits,greatest(0,ceil(extract(epoch FROM(v_row.expires_at-v_now)))::integer),
    coalesce(v_row.blocked_until>v_now,false),greatest(0,ceil(extract(epoch FROM(v_row.blocked_until-v_now)))::integer);
END;
$rate$;
REVOKE ALL ON FUNCTION tnm_private.api_rate_limit_increment(text,integer,integer,integer)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.api_rate_limit_increment(text,integer,integer,integer) TO tnm_backend;
COMMIT;
