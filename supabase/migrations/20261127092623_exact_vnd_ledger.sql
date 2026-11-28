-- Existing amount_minor is denominated in whole VND. Preserve posted rows and their original units.
SET LOCAL lock_timeout = '4s';
ALTER TABLE public.ledger_entries
  ADD COLUMN fraction_hundredths smallint NOT NULL DEFAULT 0,
  ADD COLUMN amount_exact numeric(21,2) GENERATED ALWAYS AS
    (amount_minor::numeric + fraction_hundredths::numeric * 0.01) STORED,
  DROP CONSTRAINT ledger_entries_amount_minor_check,
  ADD CONSTRAINT ledger_entries_exact_amount_check CHECK (
    fraction_hundredths BETWEEN -99 AND 99
    AND (amount_minor <> 0 OR fraction_hundredths <> 0)
    AND (amount_minor = 0 OR fraction_hundredths = 0 OR sign(amount_minor) = sign(fraction_hundredths))
  );


CREATE OR REPLACE FUNCTION public.guard_ledger_transaction_posting()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sum numeric;
  v_count integer;
  v_account record;
  v_posted_balance numeric;
  v_current_delta numeric;
  v_approved_by uuid;
  v_admin_role varchar(20);
begin
  if tg_op = 'DELETE' then
    if old.status in ('posted', 'voided') then
      raise exception 'Ledger transaction % in status % cannot be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'Insert ledger transaction as pending, add balanced entries, then post or void it';
    end if;
    if new.posted_at is not null then
      raise exception 'Pending ledger transaction cannot have posted_at';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.idempotency_key is distinct from old.idempotency_key
     or new.created_at is distinct from old.created_at then
    raise exception 'Ledger transaction identity fields are immutable';
  end if;

  if old.status in ('posted', 'voided') then
    if new is distinct from old then
      raise exception 'Ledger transaction % in status % is immutable', old.id, old.status;
    end if;
    return new;
  end if;

  if new.currency is distinct from old.currency
     and exists (select 1 from public.ledger_entries le where le.transaction_id = new.id) then
    raise exception 'Ledger transaction currency cannot change after entries are added';
  end if;

  if new.status = 'posted' then
    -- Fractional entries use only explicitly supported VND posting contracts.
    if exists (select 1 from public.ledger_entries e where e.transaction_id = new.id and e.fraction_hundredths <> 0)
       and (new.currency <> 'VND' or new.transaction_type not in ('wallet_remainder_donation')) then
      raise exception 'This transaction does not support fractional entries';
    end if;

    select coalesce(sum(amount_exact), 0), count(*)
    into v_sum, v_count
    from public.ledger_entries
    where transaction_id = new.id;

    if v_count < 2 then
      raise exception 'Ledger transaction % needs at least two entries before posting', new.id;
    end if;

    if v_sum <> 0 then
      raise exception 'Ledger transaction % is not balanced; sum=%', new.id, v_sum;
    end if;

    -- Lock every account touched by this transaction in deterministic order.
    perform 1
    from public.financial_accounts fa
    where fa.id in (
      select le.financial_account_id
      from public.ledger_entries le
      where le.transaction_id = new.id
    )
    order by fa.id
    for update;

    -- A user_available account may never become negative after posting.
    for v_account in
      select fa.id
      from public.financial_accounts fa
      where fa.account_type = 'user_available'
        and fa.id in (
          select le.financial_account_id
          from public.ledger_entries le
          where le.transaction_id = new.id
        )
    loop
      select coalesce(sum(le.amount_exact), 0)
      into v_posted_balance
      from public.ledger_entries le
      join public.ledger_transactions lt on lt.id = le.transaction_id
      where le.financial_account_id = v_account.id
        and lt.status = 'posted'
        and lt.id <> new.id;

      select coalesce(sum(le.amount_exact), 0)
      into v_current_delta
      from public.ledger_entries le
      where le.financial_account_id = v_account.id
        and le.transaction_id = new.id;

      if v_posted_balance + v_current_delta < 0 then
        raise exception 'Posting transaction would make user_available account % negative', v_account.id;
      end if;
    end loop;

    -- Manual adjustments require an explicit admin approval marker and reason.
    if new.transaction_type = 'manual_adjustment' then
      if nullif(btrim(new.metadata ->> 'reason'), '') is null
         or nullif(new.metadata ->> 'approved_by', '') is null then
        raise exception 'manual_adjustment requires metadata.reason and metadata.approved_by';
      end if;

      begin
        v_approved_by := (new.metadata ->> 'approved_by')::uuid;
      exception when others then
        raise exception 'manual_adjustment metadata.approved_by must be a UUID';
      end;

      select role into v_admin_role from public.users where id = v_approved_by;
      if v_admin_role is distinct from 'admin' then
        raise exception 'manual_adjustment approved_by must reference an admin user';
      end if;
    end if;

    new.posted_at := coalesce(new.posted_at, now());
  elsif new.status = 'voided' then
    new.posted_at := null;
  else
    new.posted_at := null;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_post(p_type text, p_ref uuid, p_from uuid, p_to uuid, p_amount bigint, p_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_id uuid; v_balance numeric;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF p_from IS NULL OR p_to IS NULL OR p_from=p_to OR p_amount IS NULL OR p_amount<=0
    THEN RAISE EXCEPTION 'Invalid posting' USING ERRCODE='TF001'; END IF;
  PERFORM 1 FROM public.financial_accounts WHERE id IN(p_from,p_to) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM public.financial_accounts WHERE id IN(p_from,p_to) AND status='active' AND currency='VND')<>2
    THEN RAISE EXCEPTION 'Account unavailable' USING ERRCODE='TF004'; END IF;
  IF EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_from AND account_type='user_available') THEN
    SELECT floor(COALESCE(sum(e.amount_exact),0)) INTO v_balance FROM public.ledger_entries e
      JOIN public.ledger_transactions t ON t.id=e.transaction_id WHERE e.financial_account_id=p_from AND t.status='posted';
    IF v_balance<p_amount THEN RAISE EXCEPTION 'Insufficient available balance' USING ERRCODE='TF005'; END IF;
  END IF;
  INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
    VALUES(p_type,'VND','wallet_staging_sandbox',p_ref,p_key,'TEST MONEY - NO REAL VALUE',
      jsonb_build_object('namespace','wallet-staging-v1','sandbox',true)) RETURNING id INTO v_id;
  INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
    VALUES(v_id,p_from,-p_amount),(v_id,p_to,p_amount);
  UPDATE public.ledger_transactions SET status='posted',posted_at=clock_timestamp() WHERE id=v_id;
  RETURN v_id;
END $function$;

CREATE OR REPLACE VIEW public.financial_account_balances
WITH (security_invoker = true) AS
SELECT fa.id AS financial_account_id, fa.owner_user_id, fa.account_type, fa.currency,
       (CASE WHEN fa.account_type = 'user_available'
          THEN floor(coalesce(sum(le.amount_exact) FILTER (WHERE lt.status = 'posted'), 0))
          ELSE trunc(coalesce(sum(le.amount_exact) FILTER (WHERE lt.status = 'posted'), 0))
        END)::bigint AS balance_minor,
       coalesce(sum(le.amount_exact) FILTER (WHERE lt.status = 'posted'), 0)::numeric AS balance_exact
FROM public.financial_accounts fa
LEFT JOIN public.ledger_entries le ON le.financial_account_id = fa.id
LEFT JOIN public.ledger_transactions lt ON lt.id = le.transaction_id
GROUP BY fa.id, fa.owner_user_id, fa.account_type, fa.currency;

GRANT SELECT (fraction_hundredths, amount_exact) ON public.ledger_entries TO tnm_backend;
GRANT SELECT (balance_exact) ON public.financial_account_balances TO tnm_backend;
