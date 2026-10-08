#!/usr/bin/env python3
"""Confirm anon/authenticated cannot query sensitive public tables (local only).

Tests real SET LOCAL ROLE, not only has_table_privilege catalog metadata.
Does NOT replace HTTP/JWT/IDOR integration testing.
"""
import argparse
import re
import subprocess
import sys

TABLES = ('users', 'user_addresses', 'user_identity_documents', 'bank_accounts',
          'ledger_entries', 'payout_requests', 'payment_provider_events')


def run(container, statement):
    return subprocess.run(
        ['docker','exec','-i',container,'psql','-X','-q','-t','-A',
         '-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
        input=statement, capture_output=True, text=True, timeout=30)


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--container',required=True)
    p.add_argument('--confirm-local',action='store_true')
    args=p.parse_args()
    if not args.confirm_local or not re.fullmatch(r'supabase_db_[A-Za-z0-9_-]+',args.container):
        p.error('Local Supabase DB container and --confirm-local required')
    passed=0
    for role in ('anon','authenticated'):
        for table in TABLES:
            query=f'BEGIN; SET LOCAL ROLE {role}; SELECT * FROM public.{table} LIMIT 1; ROLLBACK;'
            r=run(args.container,query)
            if r.returncode==0 or 'permission denied' not in r.stderr.lower():
                raise AssertionError(f'ROLE FAIL {role} -> {table}: code={r.returncode}, {r.stderr[-900:]}')
            passed+=1
    print(f'PASS: {passed}/{len(TABLES)*2} actual role-denial checks (DB layer only)')


if __name__=='__main__':
    try: main()
    except (AssertionError,subprocess.TimeoutExpired) as exc:
        print('FAIL:',exc,file=sys.stderr); sys.exit(1)
