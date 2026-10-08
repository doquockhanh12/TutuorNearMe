#!/usr/bin/env python3
"""PostgreSQL V3 real concurrent-write probe. Disposable Supabase Local ONLY.

Runs two actual independent psql connections with competing INSERT/UPDATE.
IMPORTANT: Synthetic fixtures for these concurrency scenarios COMMIT and remain
in the local DB for auditability. Reset *local* DB after use if desired.

This is NOT a payment-provider integration or end-to-end payout API test.
"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor
import subprocess
import sys
import uuid
from dataclasses import dataclass


def guid() -> str:
    return str(uuid.uuid4())


def sql_literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


@dataclass
class Pg:
    container: str

    def run(self, sql: str, *, ok: bool = True):
        command = ["docker", "exec", "-i", self.container, "psql", "-X", "-q", "-A", "-t",
                   "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"]
        proc = subprocess.run(command, input=sql, text=True, capture_output=True, timeout=65)
        if ok and proc.returncode != 0:
            raise RuntimeError(f"SQL failed:\n{sql[-1000:]}\n{proc.stderr[-3000:]}")
        return proc


def actor_sql(auth_id: str, user_id: str, role: str) -> str:
    mail = f"v3-local-{user_id}@example.invalid"
    return f"""
INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
VALUES ('{auth_id}', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', '{mail}', now(), now());
INSERT INTO public.users(id, auth_user_id, full_name, display_name, role)
VALUES ('{user_id}', '{auth_id}', 'V3 Synthetic {role}', 'V3 Synthetic {role}', '{role}');
"""


def first_discipline(pg: Pg) -> str:
    result = pg.run('SELECT id FROM public.disciplines ORDER BY id LIMIT 1;').stdout.strip()
    if not result:
        raise RuntimeError('No disciplines available: run V2 migrations + seed first')
    return result.splitlines()[-1]


def run_schedule(pg: Pg, discipline: str, i: int):
    tutor_user, learner1, learner2 = guid(), guid(), guid()
    tutor_profile, available, req1, req2, rss1, rss2 = [guid() for _ in range(6)]
    # Far-future, unique dates/times across iterations; everything stays synthetic.
    interval = f"TIMESTAMPTZ '2030-04-01 07:00:00+00' + INTERVAL '{i * 180} minutes'"
    base = actor_sql(guid(), tutor_user, 'tutor') + actor_sql(guid(), learner1, 'learner') + actor_sql(guid(), learner2, 'learner')
    fixture = f"""
BEGIN;
{base}
INSERT INTO public.tutor_profiles(id,user_id,session_minutes)
VALUES ('{tutor_profile}','{tutor_user}',120);
INSERT INTO public.tutor_availability_slots(id,tutor_id,starts_at,ends_at)
VALUES ('{available}','{tutor_profile}',{interval},({interval}) + INTERVAL '120 minutes');
INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,fee_per_session_minor,discipline_id)
VALUES ('{req1}','{learner1}','{tutor_profile}','direct',100000,'{discipline}'),
       ('{req2}','{learner2}','{tutor_profile}','direct',100000,'{discipline}');
INSERT INTO public.request_schedule_slots(id,request_id,starts_at,ends_at,source_tutor_availability_slot_id)
VALUES ('{rss1}','{req1}',{interval},({interval})+INTERVAL '120 minutes','{available}'),
       ('{rss2}','{req2}',{interval},({interval})+INTERVAL '120 minutes','{available}');
COMMIT;
"""
    pg.run(fixture)

    def try_book(request_id, learner_id, request_slot_id):
        booked_id = guid()
        return pg.run(f"""
BEGIN;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='25s';
INSERT INTO public.confirmed_schedule_slots (
  id,request_id,tutor_id,learner_id,source_type,
  source_tutor_availability_slot_id,source_request_schedule_slot_id,
  starts_at,ends_at,session_minutes_snapshot)
VALUES ('{booked_id}','{request_id}','{tutor_profile}','{learner_id}','direct',
        '{available}','{request_slot_id}',{interval},({interval})+INTERVAL '120 minutes',120);
UPDATE public.tutoring_requests SET status='accepted' WHERE id='{request_id}';
COMMIT;
""", ok=False)

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(try_book,req1,learner1,rss1)
        f2 = pool.submit(try_book,req2,learner2,rss2)
        results=[f1.result(),f2.result()]
    wins=sum(r.returncode == 0 for r in results)
    persisted=int(pg.run(f"""SELECT count(*) FROM public.confirmed_schedule_slots
WHERE tutor_id='{tutor_profile}' AND status='confirmed';""").stdout.strip())
    if wins != 1 or persisted != 1:
        errors='\n'.join((r.stderr or r.stdout)[-1800:] for r in results)
        raise AssertionError(f"schedule case {i}: successful tx={wins}, booked={persisted}\n{errors}")
    slot_status=pg.run(f"SELECT status FROM public.tutor_availability_slots WHERE id='{available}';").stdout.strip()
    if slot_status != 'invalidated':
        raise AssertionError(f'schedule case {i}: expected invalidated whole slot, found {slot_status}')


def platform_account(pg: Pg, typ: str):
    # Use a single existing platform account for each type/currency, or insert one.
    out=pg.run(f"""
INSERT INTO public.financial_accounts(account_type,currency)
VALUES ({sql_literal(typ)},'VND')
ON CONFLICT DO NOTHING;
SELECT id FROM public.financial_accounts
WHERE account_type={sql_literal(typ)} AND currency='VND' AND owner_user_id IS NULL;
""").stdout.strip()
    return out.splitlines()[-1]


def run_finance(pg: Pg, clearing: str, payout_pending: str, i: int):
    user_id, user_account = guid(), guid()
    dep, tx1, tx2 = guid(), guid(), guid()
    funding_key=f'v3-test-deposit-{guid()}'
    p1, p2 = f'v3-test-hold-{guid()}', f'v3-test-hold-{guid()}'
    fixture = f"""
BEGIN;
{actor_sql(guid(),user_id,'tutor')}
INSERT INTO public.financial_accounts(id,owner_user_id,account_type,currency)
VALUES ('{user_account}','{user_id}','user_available','VND');
INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
VALUES ('{dep}','deposit','{funding_key}'),
       ('{tx1}','payout_hold','{p1}'),
       ('{tx2}','payout_hold','{p2}');
INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
VALUES ('{dep}','{user_account}',700000),
       ('{dep}','{clearing}',-700000),
       ('{tx1}','{user_account}',-500000),
       ('{tx1}','{payout_pending}',500000),
       ('{tx2}','{user_account}',-500000),
       ('{tx2}','{payout_pending}',500000);
UPDATE public.ledger_transactions SET status='posted' WHERE id='{dep}';
COMMIT;
"""
    pg.run(fixture)

    def post(tx):
        return pg.run(f"""
BEGIN;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='25s';
UPDATE public.ledger_transactions SET status='posted' WHERE id='{tx}';
COMMIT;
""",ok=False)

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1=pool.submit(post,tx1)
        f2=pool.submit(post,tx2)
        results=[f1.result(),f2.result()]
    wins=sum(r.returncode==0 for r in results)
    balance=int(pg.run(f"""
SELECT coalesce(sum(le.amount_minor),0) FROM public.ledger_entries le
JOIN public.ledger_transactions lt ON lt.id=le.transaction_id
WHERE le.financial_account_id='{user_account}' AND lt.status='posted';
""").stdout.strip())
    if wins != 1 or balance != 200000:
        errors='\n'.join((r.stderr or r.stdout)[-1800:] for r in results)
        raise AssertionError(f'ledger case {i}: successful posts={wins}; remaining balance={balance}\n{errors}')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--container',required=True,help='Exact name from docker ps, must start supabase_db_')
    p.add_argument('--confirm-local',action='store_true',help='Explicitly confirm disposable local Supabase DB')
    p.add_argument('--iterations',type=int,default=10)
    p.add_argument('--case',choices=['schedule','ledger','all'],default='all')
    a=p.parse_args()
    if not a.confirm_local or not a.container.startswith('supabase_db_') or a.iterations < 1 or a.iterations > 200:
        p.error('Must use --confirm-local, local Supabase db container, and 1..200 iterations')
    pg=Pg(a.container)
    pg.run('SELECT 1;')
    pg.run("SELECT id FROM public.confirmed_schedule_slots LIMIT 0;")
    disc=first_discipline(pg)
    clearing = platform_account(pg,'payment_clearing') if a.case in ('ledger','all') else ''
    pending = platform_account(pg,'payout_pending') if a.case in ('ledger','all') else ''
    for i in range(a.iterations):
        if a.case in ('schedule','all'):
            run_schedule(pg,disc,i)
        if a.case in ('ledger','all'):
            run_finance(pg,clearing,pending,i)
        print(f'PASS {i+1}/{a.iterations} (scope: {a.case})',flush=True)
    print('RESULT: PASS. Synthetic concurrent writes were committed to local database. No real provider payment was made.')


if __name__=='__main__':
    try: main()
    except (AssertionError,RuntimeError,subprocess.TimeoutExpired) as error:
        print('FAIL:',error,file=sys.stderr)
        sys.exit(1)
