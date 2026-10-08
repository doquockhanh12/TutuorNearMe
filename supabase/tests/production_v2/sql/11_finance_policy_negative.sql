-- FIN-POLICY-001: reject unverified payout bank, unfunded escrow and fake success.
-- Transaction is rolled back. Does not test a real PSP/bank transfer.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=public,extensions;
DO $test$
DECLARE
 tutor uuid:=gen_random_uuid(); learner uuid:=gen_random_uuid();
 au_t uuid:=gen_random_uuid(); au_l uuid:=gen_random_uuid();
 bank uuid:=gen_random_uuid(); intent uuid:=gen_random_uuid();
 rejected boolean;
BEGIN
 INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
 VALUES (au_t,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
         'pv2-policy-'||tutor||'@example.invalid',now(),now()),
        (au_l,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
         'pv2-policy-'||learner||'@example.invalid',now(),now());
 INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
 VALUES(tutor,au_t,'Synthetic tutor','Synthetic tutor','tutor'),
       (learner,au_l,'Synthetic learner','Synthetic learner','learner');
 INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
 VALUES(tutor,'user_available','VND');
 INSERT INTO public.financial_accounts(account_type,currency)
 VALUES('payout_pending','VND') ON CONFLICT DO NOTHING;
 INSERT INTO public.bank_accounts(id,user_id,bank_name,account_number_ciphertext,
 account_number_last4,account_holder,verification_status)
 VALUES(bank,tutor,'Synthetic Test Bank',decode('abcd','hex'),'9999','Synthetic Tutor','unverified');
 rejected:=false;
 BEGIN
   INSERT INTO public.payout_requests(tutor_id,bank_account_id,amount_minor,currency)
   VALUES(tutor,bank,100000,'VND');
 EXCEPTION WHEN OTHERS THEN
   IF position('verified bank account' IN lower(SQLERRM))=0 THEN RAISE; END IF;
   rejected:=true;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'FAIL: unverified bank allowed payout'; END IF;
 RAISE NOTICE 'PASS: payout requires verified bank';
 rejected:=false;
 BEGIN
   INSERT INTO public.escrows(learner_id,tutor_id,total_amount_minor,
        platform_fee_bps,status)
   VALUES(learner,tutor,100000,1000,'held');
 EXCEPTION WHEN OTHERS THEN
   IF position('hold_transaction_id' IN lower(SQLERRM))=0 THEN RAISE; END IF;
   rejected:=true;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'FAIL: escrow marked held without ledger hold'; END IF;
 RAISE NOTICE 'PASS: escrow funding needs posted hold reference';
 INSERT INTO public.payment_intents(id,user_id,provider,payment_method,
 amount_minor,idempotency_key)
 VALUES(intent,learner,'pv2-synthetic','bank_transfer',100000,
        'pv2-payment-'||intent);
 UPDATE public.payment_intents SET status='pending' WHERE id=intent;
 rejected:=false;
 BEGIN
   UPDATE public.payment_intents SET status='succeeded' WHERE id=intent;
 EXCEPTION WHEN OTHERS THEN
   IF position('succeeded payment requires' IN lower(SQLERRM))=0 THEN RAISE; END IF;
   rejected:=true;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'FAIL: payment success without provider provenance'; END IF;
 RAISE NOTICE 'PASS: payment success requires funding + provider provenance';
END;
$test$;
ROLLBACK;
\echo 'PASS: FIN-POLICY-001 SQL boundary; no rows committed'
