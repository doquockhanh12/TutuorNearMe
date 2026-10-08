#!/usr/bin/env python3
"""DB-level V3 production-hardening experiments, disposable Supabase Local ONLY.

NOT HTTP/API idempotency or payment-provider sandbox testing. Successful fixtures
COMMIT synthetic data to local PostgreSQL. Use only a disposable DB.
"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import re
import subprocess
import sys
import threading
import uuid


def uid():
    return str(uuid.uuid4())


def quote(value: str):
    return "'" + value.replace("'", "''") + "'"


@dataclass
class LocalPg:
    container: str

    def exec(self, sql: str, *, expect_ok: bool = True):
        cmd = ["docker", "exec", "-i", self.container, "psql", "-X", "-q", "-A", "-t",
               "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"]
        p = subprocess.run(cmd, input=sql, text=True, capture_output=True, timeout=90)
        if expect_ok and p.returncode != 0:
            raise AssertionError("SQL failed unexpectedly:\n" + p.stderr[-3000:] + "\nSQL:\n" + sql[-1300:])
        return p

    def scalar(self, sql: str) -> str:
        value = self.exec(sql).stdout.strip().splitlines()
        if not value:
            raise AssertionError("Scalar SQL returned no rows: " + sql[:180])
        return value[-1]


def actors(*rows):
    # Every ID is generated locally; roles are fixed test literals.
    assert all(role in ('tutor', 'learner') for _user, _auth, role in rows)
    return "\n".join(
        f"""INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
VALUES ('{auth}','00000000-0000-0000-0000-000000000000','authenticated','authenticated',
        'pv2-{user}@example.invalid',now(),now());
INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
VALUES ('{user}','{auth}','Synthetic {role}','Synthetic {role}','{role}');"""
        for user, auth, role in rows
    )


def start_together(pg: LocalPg, scripts: list[str]):
    barrier = threading.Barrier(len(scripts))

    def worker(sql):
        barrier.wait(timeout=15)
        return pg.exec(sql, expect_ok=False)

    with ThreadPoolExecutor(max_workers=len(scripts)) as pool:
        futures = [pool.submit(worker, x) for x in scripts]
        return [f.result(timeout=100) for f in futures]


def first_discipline(pg: LocalPg):
    return pg.scalar('SELECT id FROM public.disciplines ORDER BY id LIMIT 1;')


def direct_fixture(pg: LocalPg, discipline: str, stamp: str):
    tutor, learner, au_t, au_l = [uid() for _ in range(4)]
    profile, slot, req, rss = [uid() for _ in range(4)]
    base = f"TIMESTAMPTZ {quote(stamp)}"
    setup = f"""BEGIN;
{actors((tutor,au_t,'tutor'), (learner,au_l,'learner'))}
INSERT INTO public.tutor_profiles(id,user_id,session_minutes)
VALUES ('{profile}','{tutor}',60);
INSERT INTO public.tutor_availability_slots(id,tutor_id,starts_at,ends_at)
VALUES ('{slot}','{profile}',{base}, {base}+INTERVAL '60 minutes');
INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,fee_per_session_minor,discipline_id)
VALUES ('{req}','{learner}','{profile}','direct',100000,'{discipline}');
INSERT INTO public.request_schedule_slots(id,request_id,starts_at,ends_at,source_tutor_availability_slot_id)
VALUES ('{rss}','{req}',{base},{base}+INTERVAL '60 minutes','{slot}');
COMMIT;"""
    pg.exec(setup)
    return dict(tutor=profile, learner=learner, slot=slot, req=req, rss=rss, base=base)


def direct_accept(f, booking: str):
    return f"""BEGIN;
SET LOCAL lock_timeout='18s'; SET LOCAL statement_timeout='35s';
INSERT INTO public.confirmed_schedule_slots(
 id,request_id,tutor_id,learner_id,source_type,
 source_tutor_availability_slot_id,source_request_schedule_slot_id,
 starts_at,ends_at,session_minutes_snapshot)
VALUES('{booking}','{f['req']}','{f['tutor']}','{f['learner']}','direct',
 '{f['slot']}','{f['rss']}',{f['base']},{f['base']}+INTERVAL '60 minutes',60);
UPDATE public.tutoring_requests SET status='accepted' WHERE id='{f['req']}';
COMMIT;"""


def check_schedule_retry(pg: LocalPg, discipline: str, i: int):
    f=direct_fixture(pg,discipline,'2036-01-01 07:00:00+00')
    booking=uid()
    # Simulate crash/lost transaction before COMMIT. A deliberate SQL error
    # leaves the session aborted, and psql exits without committing.
    failed=pg.exec(direct_accept(f,booking).replace('COMMIT;', 'SELECT 1/0; COMMIT;'), expect_ok=False)
    if failed.returncode == 0 or 'division by zero' not in failed.stderr.lower():
        raise AssertionError('SCHED-ATOMIC: fault injection was not observed: '+failed.stderr[-700:])
    count=int(pg.scalar(f"SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id='{f['req']}';"))
    status=pg.scalar(f"SELECT status FROM public.tutor_availability_slots WHERE id='{f['slot']}';")
    state=pg.scalar(f"SELECT status FROM public.tutoring_requests WHERE id='{f['req']}';")
    if (count,status,state)!=(0,'available','pending'):
        raise AssertionError(f'SCHED-ATOMIC: partial write after failure: {count=}, {status=}, {state=}')
    pg.exec(direct_accept(f,booking))
    repeated=pg.exec(direct_accept(f,uid()),expect_ok=False)
    count=int(pg.scalar(f"SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id='{f['req']}' AND status='confirmed';"))
    if repeated.returncode==0 or count!=1:
        raise AssertionError('SCHED-RETRY: repeated acceptance created extra confirmation')


def check_accept_doubleclick(pg: LocalPg, discipline: str, i: int):
    """Two independent connections attempt exact SAME request simultaneously."""
    f = direct_fixture(pg, discipline, '2036-01-02 07:00:00+00')
    r = start_together(pg, [direct_accept(f,uid()), direct_accept(f,uid())])
    wins = sum(p.returncode == 0 for p in r)
    booked = int(pg.scalar(f"SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id='{f['req']}' AND status='confirmed';"))
    state = pg.scalar(f"SELECT status FROM public.tutoring_requests WHERE id='{f['req']}';")
    avail = pg.scalar(f"SELECT status FROM public.tutor_availability_slots WHERE id='{f['slot']}';")
    if (wins,booked,state,avail)!=(1,1,'accepted','invalidated'):
        raise AssertionError(f'SCHED-DOUBLECLICK {i}: wins={wins}, bookings={booked}, state={state}, availability={avail}\n'+
                             '\n'.join(p.stderr[-1000:] for p in r))


def check_crossflow(pg: LocalPg, discipline: str, i: int):
    tutor, learner_direct, learner_class, au_t, au_d, au_c = [uid() for _ in range(6)]
    profile, available, direct_req, direct_rss, cls, cls_slot, app, class_req, class_rss = [uid() for _ in range(9)]
    booked_direct, booked_class = uid(), uid()
    # Same tutor, exact overlapping 60-minute interval, two different business paths.
    base="TIMESTAMPTZ '2036-02-05 07:00:00+00'"
    fixture=f"""BEGIN;
{actors((tutor,au_t,'tutor'),(learner_direct,au_d,'learner'),(learner_class,au_c,'learner'))}
INSERT INTO public.tutor_profiles(id,user_id,session_minutes)
VALUES ('{profile}','{tutor}',60);
INSERT INTO public.tutor_availability_slots(id,tutor_id,starts_at,ends_at)
VALUES ('{available}','{profile}',{base},{base}+INTERVAL '60 minutes');
INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,fee_per_session_minor,discipline_id)
VALUES ('{direct_req}','{learner_direct}','{profile}','direct',100000,'{discipline}');
INSERT INTO public.request_schedule_slots(id,request_id,starts_at,ends_at,source_tutor_availability_slot_id)
VALUES('{direct_rss}','{direct_req}',{base},{base}+INTERVAL '60 minutes','{available}');
INSERT INTO public.class_posts(learner_id,discipline_id,title,format,learning_goal,
 budget_mode,budget_min_minor,budget_max_minor,session_minutes)
VALUES('{learner_class}','{discipline}','Synthetic crossflow','online','Synthetic test only',
 'fixed',100000,100000,60) RETURNING id;
INSERT INTO public.class_post_schedule_slots(id,class_post_id,starts_at,ends_at)
VALUES('{cls_slot}',(SELECT id FROM public.class_posts WHERE learner_id='{learner_class}'
 AND title='Synthetic crossflow'),{base},{base}+INTERVAL '60 minutes');
INSERT INTO public.class_applications(id,class_post_id,tutor_id,proposed_fee_minor,
 platform_fee_bps_snapshot,status)
VALUES('{app}',(SELECT id FROM public.class_posts WHERE learner_id='{learner_class}'
 AND title='Synthetic crossflow'),'{profile}',100000,1000,'submitted');
UPDATE public.class_applications SET status='selected' WHERE id='{app}';
UPDATE public.class_posts SET selected_application_id='{app}' WHERE learner_id='{learner_class}'
 AND title='Synthetic crossflow';
INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,
 class_post_id,class_application_id,fee_per_session_minor,discipline_id)
VALUES('{class_req}','{learner_class}','{profile}','class_application',
 (SELECT id FROM public.class_posts WHERE learner_id='{learner_class}' AND title='Synthetic crossflow'),
 '{app}',100000,'{discipline}');
INSERT INTO public.request_schedule_slots(id,request_id,starts_at,ends_at,source_class_post_schedule_slot_id)
VALUES('{class_rss}','{class_req}',{base},{base}+INTERVAL '60 minutes','{cls_slot}');
COMMIT;"""
    pg.exec(fixture)
    sql_direct=f"""BEGIN;
SET LOCAL lock_timeout='18s'; SET LOCAL statement_timeout='35s';
INSERT INTO public.confirmed_schedule_slots(
 id,request_id,tutor_id,learner_id,source_type,source_tutor_availability_slot_id,
 source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
VALUES('{booked_direct}','{direct_req}','{profile}','{learner_direct}','direct',
'{available}','{direct_rss}',{base},{base}+INTERVAL '60 minutes',60);
UPDATE public.tutoring_requests SET status='accepted' WHERE id='{direct_req}';
COMMIT;"""
    sql_class=f"""BEGIN;
SET LOCAL lock_timeout='18s'; SET LOCAL statement_timeout='35s';
INSERT INTO public.confirmed_schedule_slots(
 id,request_id,tutor_id,learner_id,source_type,source_class_post_schedule_slot_id,
 source_request_schedule_slot_id,starts_at,ends_at,session_minutes_snapshot)
VALUES('{booked_class}','{class_req}','{profile}','{learner_class}','class_application',
'{cls_slot}','{class_rss}',{base},{base}+INTERVAL '60 minutes',60);
UPDATE public.tutoring_requests SET status='accepted' WHERE id='{class_req}';
COMMIT;"""
    r=start_together(pg,[sql_direct,sql_class])
    wins=sum(p.returncode==0 for p in r)
    booked=int(pg.scalar(f"SELECT count(*) FROM public.confirmed_schedule_slots WHERE tutor_id='{profile}' AND status='confirmed';"))
    accepted=int(pg.scalar(f"SELECT count(*) FROM public.tutoring_requests WHERE id IN('{direct_req}','{class_req}') AND status='accepted';"))
    avail=pg.scalar(f"SELECT status FROM public.tutor_availability_slots WHERE id='{available}';")
    if (wins,booked,accepted,avail)!=(1,1,1,'invalidated'):
        info='\n'.join(p.stderr[-1600:] for p in r)
        raise AssertionError(f'SCHED-RACE-001 {i}: {wins=}, {booked=}, {accepted=}, {avail=}\n{info}')


def platform_account(pg: LocalPg, acc_type: str):
    out=pg.exec(f"""INSERT INTO public.financial_accounts(account_type,currency)
VALUES ({quote(acc_type)},'VND') ON CONFLICT DO NOTHING;
SELECT id FROM public.financial_accounts WHERE account_type={quote(acc_type)}
AND currency='VND' AND owner_user_id IS NULL;""").stdout.strip().splitlines()
    if not out: raise AssertionError('Missing account '+acc_type)
    return out[-1]


def funded_wallet(pg: LocalPg, clearing: str):
    user,auth,wallet,dep=[uid() for _ in range(4)]
    pg.exec(f"""BEGIN;
{actors((user,auth,'tutor'))}
INSERT INTO public.financial_accounts(id,owner_user_id,account_type,currency)
VALUES('{wallet}','{user}','user_available','VND');
INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
VALUES('{dep}','deposit','pv2-credit-{dep}');
INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
VALUES('{dep}','{wallet}',400000),('{dep}','{clearing}',-400000);
UPDATE public.ledger_transactions SET status='posted' WHERE id='{dep}';
COMMIT;""")
    return wallet


def wallet_balance(pg: LocalPg, wallet: str):
    return int(pg.scalar(f"""SELECT coalesce(sum(le.amount_minor),0) FROM public.ledger_entries le
JOIN public.ledger_transactions lt ON lt.id=le.transaction_id
WHERE le.financial_account_id='{wallet}' AND lt.status='posted';"""))


def payout_hold_sql(wallet,pending,tx,key,*,inject_fault=False):
    return f"""BEGIN;
SET LOCAL lock_timeout='18s'; SET LOCAL statement_timeout='35s';
INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
VALUES('{tx}','payout_hold',{quote(key)});
INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
VALUES('{tx}','{wallet}',-100000),('{tx}','{pending}',100000);
UPDATE public.ledger_transactions SET status='posted' WHERE id='{tx}';
{'SELECT 1/0;' if inject_fault else ''}
COMMIT;"""


def check_samekey_ledger(pg: LocalPg, clearing: str, pending: str, i: int):
    wallet=funded_wallet(pg,clearing)
    key='pv2-db-double-click-'+uid()
    r=start_together(pg,[payout_hold_sql(wallet,pending,uid(),key),
                         payout_hold_sql(wallet,pending,uid(),key)])
    wins=sum(p.returncode==0 for p in r)
    tx_count=int(pg.scalar(f"SELECT count(*) FROM public.ledger_transactions WHERE idempotency_key={quote(key)} AND status='posted';"))
    amount=wallet_balance(pg,wallet)
    if (wins,tx_count,amount)!=(1,1,300000):
        raise AssertionError(f'FIN-RETRY-DB {i}: wins={wins}, posted={tx_count}, balance={amount}\n'+
                             '\n'.join(p.stderr[-1100:] for p in r))
    # The DB duplicate is an error, not automatically a 200 replay response.
    # The API layer must query the original committed request by key.
    record_id=pg.scalar(f"SELECT id FROM public.ledger_transactions WHERE idempotency_key={quote(key)};")
    if not record_id: raise AssertionError('Committed ledger transaction cannot be retrieved after retry')


def check_ledger_atomic(pg: LocalPg, clearing: str, pending: str, i: int):
    wallet=funded_wallet(pg,clearing)
    tx=uid(); key='pv2-atomic-retry-'+uid()
    failed=pg.exec(payout_hold_sql(wallet,pending,tx,key,inject_fault=True),expect_ok=False)
    if failed.returncode==0 or 'division by zero' not in failed.stderr.lower():
        raise AssertionError('FIN-ATOMIC: deliberate post-then-fail was not observed: '+failed.stderr[-500:])
    if wallet_balance(pg,wallet)!=400000:
        raise AssertionError('FIN-ATOMIC: balance modified by aborted transaction')
    if int(pg.scalar(f"SELECT count(*) FROM public.ledger_transactions WHERE idempotency_key={quote(key)};"))!=0:
        raise AssertionError('FIN-ATOMIC: transaction survived abort')
    pg.exec(payout_hold_sql(wallet,pending,tx,key))
    if wallet_balance(pg,wallet)!=300000:
        raise AssertionError('FIN-ATOMIC: retry did not commit exactly one hold')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--container',required=True)
    parser.add_argument('--confirm-local',action='store_true')
    parser.add_argument('--iterations',type=int,default=10)
    parser.add_argument('--case',choices=['all','crossflow','accept_retry','accept_doubleclick','ledger_samekey','ledger_atomic'],default='all')
    opts=parser.parse_args()
    if (not opts.confirm_local or not re.fullmatch(r'supabase_db_[A-Za-z0-9_-]+',opts.container)
            or not (1<=opts.iterations<=200)):
        parser.error('Requires --confirm-local, an exact supabase_db_* container, 1..200 iterations')
    pg=LocalPg(opts.container)
    pg.exec('SELECT 1;')
    disc=first_discipline(pg) if opts.case in ('all','crossflow','accept_retry','accept_doubleclick') else ''
    clearing=platform_account(pg,'payment_clearing') if opts.case in ('all','ledger_samekey','ledger_atomic') else ''
    pending=platform_account(pg,'payout_pending') if opts.case in ('all','ledger_samekey','ledger_atomic') else ''
    for i in range(opts.iterations):
        if opts.case in ('all','crossflow'): check_crossflow(pg,disc,i)
        if opts.case in ('all','accept_retry'): check_schedule_retry(pg,disc,i)
        if opts.case in ('all','accept_doubleclick'): check_accept_doubleclick(pg,disc,i)
        if opts.case in ('all','ledger_samekey'): check_samekey_ledger(pg,clearing,pending,i)
        if opts.case in ('all','ledger_atomic'): check_ledger_atomic(pg,clearing,pending,i)
        print(f'PASS {i+1}/{opts.iterations} (case={opts.case})',flush=True)
    print('RESULT: PASS for DB-level scenarios only. Synthetic data committed to disposable local DB.')


if __name__=='__main__':
    try: main()
    except (AssertionError,RuntimeError,subprocess.TimeoutExpired,threading.BrokenBarrierError) as err:
        print('RESULT: FAIL: '+str(err),file=sys.stderr)
        sys.exit(1)
