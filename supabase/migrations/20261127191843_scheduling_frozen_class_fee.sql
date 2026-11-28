BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v4(p_batch uuid,p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE snapshot jsonb;
BEGIN
  snapshot:=tnm_private.scheduling_batch_snapshot_v3(p_batch,p_lease);
  RETURN jsonb_set(snapshot - 'feeBps', '{requests}', coalesce((
    SELECT jsonb_agg(r.data || jsonb_build_object('platformFeeBps',f.platform_fee_bps) ORDER BY r.ordinal)
    FROM jsonb_array_elements(snapshot->'requests') WITH ORDINALITY AS r(data,ordinal)
    LEFT JOIN tnm_private.class_fee_snapshots f ON f.request_id=(r.data->>'id')::uuid
  ),'[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION tnm_private.scheduling_batch_snapshot_v4(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.scheduling_batch_snapshot_v4(uuid,uuid) TO tnm_backend;

COMMIT;
