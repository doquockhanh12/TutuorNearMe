"""Static source-contract tests only. These do NOT execute PostgreSQL triggers.
Run: python -m pytest -q tests/test_v3_sql_contracts.py
"""
from pathlib import Path
import re
import pytest

ROOT = Path(__file__).resolve().parents[2]
FILES = sorted((ROOT / 'supabase' / 'migrations').glob('*v3*.sql'))
VERIFICATION = (ROOT / 'supabase/verification/database_v3_verify.sql').read_text()
S = {('identity' if 'identity' in f.name else 'scheduling' if 'scheduling' in f.name else 'finance' if 'finance' in f.name else 'security'): f.read_text() for f in FILES}

@pytest.mark.parametrize('key', ['identity', 'scheduling', 'finance', 'security'])
def test_all_four_files_found(key):
    assert key in S
    assert S[key].lstrip().startswith('-- TutorNearMe Database V3.0')
    assert S[key].rstrip().endswith('commit;')
    assert S[key].count('as $$') == S[key].count('$$;') - S[key].count('do $$')

@pytest.mark.parametrize('needle', [
    'user_identity_documents', 'user_identity_fingerprints', 'guard_identity_fingerprint_owner_v3',
    'identity_verification_status', 'identity_verified_at = null', 'superseded',
    'Verified legal identity fields require a re-verification workflow',
    'current_date', 'phone_verified_at := null', 'email_verified_at := null',
    'validate_user_default_address_owner_v3', 'guard_user_address_owner_v3',
    'guard_guardian_revoke_with_active_class_v3', 'user_identity_fingerprints enable row level security',
])
def test_identity_contract(needle):
    assert needle in S['identity']

@pytest.mark.parametrize('needle', [
    'class_posts_session_minutes_v3_ck', 'session_minutes between 15 and 480',
    'class_post_schedule_no_overlap_v3', 'confirmed_schedule_no_tutor_overlap',
    'confirmed_schedule_no_learner_overlap', 'source_request_schedule_slot_id is null',
    'must EXACTLY match an active source request slot', 'Tutor no longer covers the full learner class schedule',
    'All class schedule slots must be confirmed before acceptance',
    'Accept requires exactly one confirmed slot for EVERY active request schedule slot',
    'confirmed_schedule_source_request_slot_v3_uq', 'for update',
    'status = \'invalidated\'', 'invalidated_at = now()',
    'Every new or active lesson must reference a confirmed schedule slot',
    'Cannot revoke guardian while a dependent',
])
def test_scheduling_contract(needle):
    if 'guardian' in needle: assert needle in S['identity']
    else: assert needle in S['scheduling']

@pytest.mark.parametrize('needle', [
    'payment_provider_events', 'unique (provider, event_id)', 'signature_verified = true',
    "e.processing_status = 'processed'", 'verified_success_event_id',
    'Payment success requires a processed signature-verified provider event',
    "d.verification_status = 'verified'", 'Posting transaction would make user_available account',
    "v_bank.verification_status <> 'verified'", "'payout_reversal'", 'escrow_hold',
])
def test_finance_contract(needle):
    assert needle in S['finance']

@pytest.mark.parametrize('needle', [
    "'cccd'", "'national_id'", "'identity_number'", "'bank_account_number'",
    "like '%account_number%'", 'reject_sensitive_audit_payload_v3',
    'revoke all privileges on all tables in schema public from anon, authenticated',
])
def test_security_contract(needle):
    assert needle in S['security']

@pytest.mark.parametrize('table', [
    'locations','location_versions','location_changes','request_locations','tutor_service_areas'
])
def test_legacy_location_tables_removed(table):
    assert re.search(r'(?im)^drop table(?: if exists)? public\.' + table + r'\b', S['identity'])

@pytest.mark.parametrize('needle', [
    'user_identity_fingerprints', 'fingerprint ownership mismatch',
    'incomplete confirmed schedule', 'confirmed schedule lacks exact request source',
    'active lesson lacks confirmed schedule', 'pi.verified_success_event_id',
])
def test_verification_checks_hardened_fields(needle):
    assert needle in VERIFICATION


def test_no_independent_sessions_per_week():
    assert 'add column sessions_per_week' not in ''.join(S.values())
    assert "column_name = 'sessions_per_week'" in VERIFICATION


def test_no_schedule_hold_table():
    assert not re.search(r'create table public\.schedule_holds?\b', ''.join(S.values()), re.I)


def test_no_legacy_migrations_in_updated_bundle():
    assert len(FILES) == 4
    assert len(list((ROOT/'supabase/migrations').glob('*v3*.sql'))) == 4
