BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.post_settlement_support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  owner_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  content text NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_user_id, operation_id)
);
CREATE INDEX post_settlement_support_case_queue
  ON tnm_private.post_settlement_support_cases (created_at, id);
CREATE INDEX post_settlement_support_case_owner
  ON tnm_private.post_settlement_support_cases (owner_user_id, created_at, id);

CREATE TABLE tnm_private.post_settlement_support_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES tnm_private.post_settlement_support_cases(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 8 AND 5242880
    AND substring(image FROM 1 FOR 8) = decode('89504e470d0a1a0a','hex')),
  sha256 text GENERATED ALWAYS AS (encode(sha256(image),'hex')) STORED,
  size_bytes integer GENERATED ALWAYS AS (octet_length(image)) STORED,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (case_id, operation_id)
);
CREATE INDEX post_settlement_support_evidence_case
  ON tnm_private.post_settlement_support_evidence (case_id, created_at, id);

ALTER TABLE tnm_private.post_settlement_support_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.post_settlement_support_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.post_settlement_support_cases, tnm_private.post_settlement_support_evidence
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
CREATE TRIGGER post_settlement_support_cases_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.post_settlement_support_cases FOR EACH ROW
  EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();
CREATE TRIGGER post_settlement_support_evidence_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.post_settlement_support_evidence FOR EACH ROW
  EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

CREATE FUNCTION tnm_private.post_settlement_support_actor(p_actor uuid, p_session uuid)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE actor_role text;
BEGIN
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s
    WHERE s.account_id = p_actor AND p_actor::text = current_setting('tnm.actor_user_id',true)
      AND s.expires_at > clock_timestamp();
  IF actor_role IS NULL OR actor_role NOT IN ('learner','tutor','admin')
    OR (actor_role = 'admin' AND NOT tnm_private.admin_actor_ready()) THEN
    RAISE EXCEPTION 'Support access denied' USING ERRCODE = 'TF002';
  END IF;
  RETURN actor_role;
END $$;

CREATE FUNCTION tnm_private.post_settlement_support_create(
  p_actor uuid, p_session uuid, p_request uuid, p_operation uuid, p_content text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE actor_role text; ticket tnm_private.post_settlement_support_cases;
BEGIN
  actor_role := tnm_private.post_settlement_support_actor(p_actor,p_session);
  IF actor_role NOT IN ('learner','tutor') THEN RAISE EXCEPTION 'Support access denied' USING ERRCODE = 'TF002'; END IF;
  IF p_request IS NULL OR p_operation IS NULL OR p_content IS NULL OR char_length(trim(p_content)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Invalid support request' USING ERRCODE = 'TF001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id = r.tutor_id
    WHERE r.id = p_request AND ((actor_role = 'learner' AND r.learner_id = p_actor)
      OR (actor_role = 'tutor' AND t.user_id = p_actor))) THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'TF003';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s
    JOIN public.ledger_transactions l ON l.id = s.ledger_transaction_id
    WHERE s.request_id = p_request AND l.status = 'posted' AND l.posted_at <= clock_timestamp()
      AND l.transaction_type = 'class_settlement' AND l.reference_type = 'class_financial_closeout'
      AND l.reference_id = p_request AND l.idempotency_key = 'class-closeout-v1:' || p_request::text)
    AND NOT tnm_private.auth_v5_legacy_class_posted(p_request,clock_timestamp()) THEN
    RAISE EXCEPTION 'Class has no posted settlement' USING ERRCODE = 'TF004';
  END IF;
  INSERT INTO tnm_private.post_settlement_support_cases (request_id,owner_user_id,operation_id,content)
    VALUES (p_request,p_actor,p_operation,trim(p_content)) ON CONFLICT (owner_user_id,operation_id) DO NOTHING
    RETURNING * INTO ticket;
  IF NOT FOUND THEN
    SELECT * INTO STRICT ticket FROM tnm_private.post_settlement_support_cases
      WHERE owner_user_id = p_actor AND operation_id = p_operation;
    IF ticket.request_id IS DISTINCT FROM p_request OR ticket.content IS DISTINCT FROM trim(p_content) THEN
      RAISE EXCEPTION 'Operation differs from original support request' USING ERRCODE = 'TF005';
    END IF;
  END IF;
  RETURN jsonb_build_object('id',ticket.id,'requestId',ticket.request_id,'status','received','receivedAt',ticket.created_at);
END $$;

CREATE FUNCTION tnm_private.post_settlement_support_read(
  p_actor uuid, p_session uuid, p_case uuid, p_skip integer, p_take integer, p_ascending boolean,
  p_from timestamptz, p_to timestamptz
) RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE actor_role text;
BEGIN
  actor_role := tnm_private.post_settlement_support_actor(p_actor,p_session);
  RETURN QUERY SELECT jsonb_build_object('id',c.id,'requestId',c.request_id,'accountId',c.owner_user_id,
      'content',c.content,'status','received','receivedAt',c.created_at)
    || CASE WHEN p_case IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('evidence',coalesce((
      SELECT jsonb_agg(jsonb_build_object('id',e.id,'sha256',e.sha256,'sizeBytes',e.size_bytes,'receivedAt',e.created_at)
        ORDER BY e.created_at,e.id) FROM tnm_private.post_settlement_support_evidence e WHERE e.case_id = c.id
    ),'[]'::jsonb)) END
    FROM tnm_private.post_settlement_support_cases c
    WHERE (actor_role = 'admin' OR c.owner_user_id = p_actor)
      AND (p_case IS NULL OR c.id = p_case)
      AND (p_from IS NULL OR c.created_at >= p_from) AND (p_to IS NULL OR c.created_at <= p_to)
    ORDER BY CASE WHEN p_ascending THEN c.created_at END ASC, CASE WHEN p_ascending THEN c.id END ASC,
      c.created_at DESC, c.id DESC
    LIMIT greatest(1,least(coalesce(p_take,1),51)) OFFSET greatest(0,least(coalesce(p_skip,0),500000));
END $$;

CREATE FUNCTION tnm_private.post_settlement_support_append(
  p_actor uuid, p_session uuid, p_case uuid, p_operation uuid, p_image bytea
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE actor_role text; receipt tnm_private.post_settlement_support_evidence;
BEGIN
  actor_role := tnm_private.post_settlement_support_actor(p_actor,p_session);
  IF actor_role NOT IN ('learner','tutor') THEN RAISE EXCEPTION 'Support access denied' USING ERRCODE = 'TF002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.post_settlement_support_cases c WHERE c.id = p_case AND c.owner_user_id = p_actor) THEN
    RAISE EXCEPTION 'Support case not found' USING ERRCODE = 'TF003';
  END IF;
  IF p_operation IS NULL OR p_image IS NULL OR octet_length(p_image) NOT BETWEEN 8 AND 5242880
    OR substring(p_image FROM 1 FOR 8) <> decode('89504e470d0a1a0a','hex') THEN
    RAISE EXCEPTION 'Invalid support evidence' USING ERRCODE = 'TF001';
  END IF;
  INSERT INTO tnm_private.post_settlement_support_evidence (case_id,operation_id,image)
    VALUES (p_case,p_operation,p_image) ON CONFLICT (case_id,operation_id) DO NOTHING RETURNING * INTO receipt;
  IF NOT FOUND THEN
    SELECT * INTO STRICT receipt FROM tnm_private.post_settlement_support_evidence
      WHERE case_id = p_case AND operation_id = p_operation;
    IF receipt.sha256 IS DISTINCT FROM encode(sha256(p_image),'hex') THEN
      RAISE EXCEPTION 'Operation differs from original evidence' USING ERRCODE = 'TF005';
    END IF;
  END IF;
  RETURN jsonb_build_object('id',receipt.id,'sha256',receipt.sha256,'sizeBytes',receipt.size_bytes,'receivedAt',receipt.created_at);
END $$;

CREATE FUNCTION tnm_private.post_settlement_support_download(p_actor uuid, p_session uuid, p_case uuid, p_evidence uuid)
RETURNS bytea LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE actor_role text; result bytea;
BEGIN
  actor_role := tnm_private.post_settlement_support_actor(p_actor,p_session);
  SELECT e.image INTO result FROM tnm_private.post_settlement_support_evidence e
    JOIN tnm_private.post_settlement_support_cases c ON c.id = e.case_id
    WHERE c.id = p_case AND e.id = p_evidence AND (actor_role = 'admin' OR c.owner_user_id = p_actor);
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION tnm_private.post_settlement_support_actor(uuid,uuid),
  tnm_private.post_settlement_support_create(uuid,uuid,uuid,uuid,text),
  tnm_private.post_settlement_support_read(uuid,uuid,uuid,integer,integer,boolean,timestamptz,timestamptz),
  tnm_private.post_settlement_support_append(uuid,uuid,uuid,uuid,bytea),
  tnm_private.post_settlement_support_download(uuid,uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.post_settlement_support_create(uuid,uuid,uuid,uuid,text),
  tnm_private.post_settlement_support_read(uuid,uuid,uuid,integer,integer,boolean,timestamptz,timestamptz),
  tnm_private.post_settlement_support_append(uuid,uuid,uuid,uuid,bytea),
  tnm_private.post_settlement_support_download(uuid,uuid,uuid,uuid) TO tnm_backend;

COMMIT;
