import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(new URL('../../../supabase/migrations/20261018081009_pre_match_tuition_reservations.sql', import.meta.url), 'utf8');
const body = (name: string) => {
  const match = sql.match(new RegExp(`CREATE FUNCTION tnm_private\\.${name}\\([^]*?AS \\$\\$([^]*?)\\$\\$;`));
  expect(match, `${name} must exist`).not.toBeNull();
  return match![1];
};

describe('pre-match tuition migration source checks (no PostgreSQL execution)', () => {
  it('rolls forward the runtime record-shadowing fix without changing financial posting or grants', () => {
    const correction = readFileSync(new URL('../../../supabase/migrations/20261018144152_fix_tuition_allocation_record_shadowing.sql', import.meta.url), 'utf8');
    expect(correction).toContain('CREATE OR REPLACE FUNCTION tnm_private.bind_request_tuition');
    expect(correction).toContain(';lesson_row record;');
    expect(correction).toContain('FOR lesson_row IN');
    expect(correction).toContain('FROM public.lessons l');
    expect(correction).not.toContain(';l record;');
    expect(correction).not.toContain('wallet_sandbox_post(');
    expect(correction).not.toMatch(/\b(?:GRANT|DROP|DELETE|TRUNCATE)\b/);
  });
  it('holds the full authoritative request amount once and checks overflow before posting', () => {
    const reserve = body('reserve_request_tuition');
    expect(reserve).toContain('public.class_listing_prices');
    expect(reserve).toContain("current_setting('tnm.actor_user_id',true) IS DISTINCT FROM r.learner_id::text");
    expect(reserve).toContain('r.fee_per_session_minor::numeric*v_count');
    expect(reserve.indexOf('v_total>9223372036854775807')).toBeLessThan(reserve.indexOf('wallet_sandbox_post('));
    expect(reserve.match(/wallet_sandbox_post\(/g)).toHaveLength(1);
    expect(reserve).toContain("'request-tuition-v1:hold:'||p_request");
    expect(reserve).toContain('min(starts_at)');
    expect(reserve).toContain("ERRCODE='TF009'");
    expect(reserve).toContain("IF f.status='expired' THEN RAISE EXCEPTION 'Request tuition expired' USING ERRCODE='TF009'");
  });

  it('locks participants before tutor, request, reservation and ledger accounts', () => {
    const lock = body('request_tuition_lock');
    const users = lock.indexOf('public.users WHERE id IN(r.learner_id,v_tutor) ORDER BY id FOR UPDATE');
    const tutor = lock.indexOf('public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE');
    const request = lock.indexOf('WHERE id=p_request FOR UPDATE');
    expect(users).toBeGreaterThan(-1);
    expect(users).toBeLessThan(tutor);
    expect(tutor).toBeLessThan(request);
    const reserve = body('reserve_request_tuition');
    expect(reserve.indexOf('request_tuition_lock(')).toBeLessThan(reserve.indexOf('request_id=p_request FOR UPDATE'));
    expect(reserve.indexOf('request_id=p_request FOR UPDATE')).toBeLessThan(reserve.indexOf('wallet_sandbox_post('));
    expect(lock).toContain('wallet_sandbox_authorize(v_actor)');
    expect(lock).toContain('tnm_private.wallet_sandbox_users');
    expect(lock).toContain("t.moderation_status='approved'");
  });

  it('allocates every lesson from the original posting without another debit', () => {
    const bind = body('bind_request_tuition');
    expect(bind).toContain('count(DISTINCT request_schedule_slot_id)');
    expect(bind).toContain('v_allocated<>f.amount_minor');
    expect(bind).toContain("'held',l.id,f.initial_transaction_id");
    expect(bind).not.toContain('wallet_sandbox_post(');
    expect(sql).toContain('request_tuition_before_booking BEFORE INSERT ON public.confirmed_schedule_slots');
    expect(sql).toContain('request_tuition_before_lesson BEFORE INSERT ON public.lessons');
    expect(body('guard_request_funding')).toContain("f.status IS DISTINCT FROM 'bound'");
    expect(sql.match(/DEFERRABLE INITIALLY DEFERRED/g)).toHaveLength(3);
  });

  it('freezes funded session insert/update/delete and verifies the original ledger legs', () => {
    expect(sql).toContain('request_tuition_slots_frozen BEFORE INSERT OR UPDATE OR DELETE');
    expect(body('guard_reserved_request_slots')).toContain('Funded request session snapshots are immutable');
    const valid = body('request_tuition_valid');
    expect(valid).toContain('f.slots_snapshot=tnm_private.request_tuition_slots(r.id)');
    expect(valid).toContain("x.status='posted' AND x.transaction_type='escrow_hold'");
    expect(valid).toContain('e.amount_minor=-f.amount_minor');
    expect(valid).toContain('e.amount_minor=f.amount_minor');
  });

  it('releases pending terminal holds exactly once and bounds autonomous expiry work', () => {
    const terminal = body('release_terminal_request_tuition');
    expect(terminal).toContain("OLD.status='pending' AND NEW.status IN ('cancelled','rejected','schedule_conflict')");
    const release = body('release_request_tuition');
    expect(release).toContain("f.status<>'reserved' THEN RETURN false");
    expect(release).toContain("v_status<>'pending' OR f.expires_at>clock_timestamp()");
    expect(release).toContain("'request-tuition-v1:release:'||p_request");
    expect(release).toContain('final_transaction_id=v_tx,released_at=clock_timestamp()');
    const sweep = body('expire_request_tuitions');
    expect(sweep).toContain('wallet_sandbox_ready()');
    expect(sweep).toContain('p_limit NOT BETWEEN 1 AND 500');
    expect(sweep).toContain('LIMIT p_limit');
    expect(sweep).toContain('request_tuition_lock(candidate.request_id,false)');
    expect(sweep).toContain('EXCEPTION WHEN lock_not_available OR deadlock_detected');
    expect(sql).not.toMatch(/cron\.schedule|CREATE EXTENSION|INSERT INTO public\.lessons/i);
  });

  it('locks escrow before completion mutation and rejects legacy late or duplicate funding', () => {
    const workflow = body('lesson_workflow');
    expect(workflow.indexOf('public.users')).toBeLessThan(workflow.indexOf('public.lessons WHERE id=p_lesson FOR UPDATE'));
    expect(workflow.indexOf('wallet_sandbox_operations WHERE lesson_id=p_lesson FOR UPDATE')).toBeLessThan(workflow.indexOf('lesson_workflow_funded('));
    expect(workflow.indexOf('lesson_workflow_funded(')).toBeLessThan(workflow.indexOf('lesson_workflow_before_tuition('));
    expect(workflow).toContain("ERRCODE='TF011'");
    const funded = body('lesson_workflow_funded');
    expect(funded).toContain("o.status IN ('held','disputed')");
    expect(funded).toContain('o.amount_minor=l.fee_per_session_minor');
    expect(funded).toContain('NOT EXISTS(SELECT 1 FROM tnm_private.request_tuition_reservations WHERE request_id=l.request_id)');
    expect(body('wallet_sandbox_command')).toContain("IF p_action='hold' THEN RAISE EXCEPTION");
    expect(body('wallet_sandbox_command')).toContain("ERRCODE='TF008'");
  });

  it('keeps balance reads owner scoped, avoids bound double counting and grants no table writes', () => {
    const balance = body('request_tuition_balance');
    expect(balance).toContain("current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text");
    expect(balance).toContain("learner_id=p_actor AND status='reserved'");
    expect(balance).not.toContain('wallet_sandbox_authorize(');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('FROM PUBLIC,anon,authenticated,tnm_backend');
    expect(sql).not.toMatch(/GRANT (ALL|SELECT|INSERT|UPDATE|DELETE)/);
    expect(sql).toContain("'request_tuition_funding'".replaceAll("'", "''"));
    expect(sql).toContain('pg_get_expr(conbin,conrelid)');
  });
});
