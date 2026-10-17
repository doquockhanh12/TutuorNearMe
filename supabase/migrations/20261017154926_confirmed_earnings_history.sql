BEGIN;
CREATE FUNCTION tnm_private.tutor_earning_history(p_actor uuid,p_limit integer,p_offset integer,p_order text,p_from timestamptz,p_to timestamptz)
RETURNS TABLE(id uuid,lesson_id uuid,amount_minor text,created_at timestamptz,lesson_starts_at timestamptz,subject text,confirmation_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 PERFORM tnm_private.tutor_earnings(p_actor);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 500000
  OR p_order IS NULL OR p_order NOT IN ('asc','desc') OR (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to)
 THEN RAISE EXCEPTION 'Invalid earnings query' USING ERRCODE='TF001'; END IF;
 RETURN QUERY SELECT e.id,e.lesson_id,e.amount_minor::text,e.created_at,l.starts_at,l.learning_title_snapshot::text,c.status
  FROM tnm_private.tutor_earning_lots e JOIN public.lessons l ON l.id=e.lesson_id
  JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id AND c.status IN ('completion_confirmed','resolved_release')
  JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted' AND t.transaction_type='lesson_settlement'
  JOIN tnm_private.wallet_sandbox_operations o ON o.id=e.escrow_id AND o.status='settled' AND o.final_transaction_id=t.id
  WHERE e.tutor_user_id=p_actor AND (p_from IS NULL OR e.created_at>=p_from) AND (p_to IS NULL OR e.created_at<=p_to)
  ORDER BY CASE WHEN p_order='asc' THEN e.created_at END ASC,CASE WHEN p_order='desc' THEN e.created_at END DESC,
   CASE WHEN p_order='asc' THEN e.id END ASC,CASE WHEN p_order='desc' THEN e.id END DESC LIMIT p_limit OFFSET p_offset;
END $$;
REVOKE ALL ON FUNCTION tnm_private.tutor_earning_history(uuid,integer,integer,text,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_earning_history(uuid,integer,integer,text,timestamptz,timestamptz) TO tnm_backend;
COMMIT;
