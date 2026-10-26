import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(new URL('../../../supabase/migrations/20261020214738_api_spec_contract_alignment.sql', import.meta.url), 'utf8');
const body = (name: string) => {
  const match = sql.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION tnm_private\\.${name}\\([^]*?AS \\$\\$([^]*?)\\$\\$;`));
  expect(match, `${name} must exist`).not.toBeNull();
  return match![1];
};

// These source invariants prevent known regressions; they do not prove PostgreSQL execution or migration success.
describe('API spec migration structural checks (no database execution)', () => {
  it('checks participant access before examining attendance state and uses only server timestamps', () => {
    const workflow = body('lesson_workflow');
    expect(workflow.indexOf('lesson_workflow_access(p_actor,p_lesson)')).toBeLessThan(workflow.indexOf("IF p_action='submit'"));
    expect(workflow).not.toMatch(/p_body\s*->>\s*'recordedAt'/);
    expect(body('validate_lesson_attendance_event')).toContain('NEW.recorded_at:=clock_timestamp()');
  });

  it('captures mismatch evidence for review without granting automatic verification or settlement', () => {
    const workflow = body('lesson_workflow');
    expect(workflow).toContain("'review_required',flags");
    expect(workflow).toContain("flags jsonb:='[\"geofence_review_required\"]'::jsonb");
    expect(workflow).toContain('l.latitude IS NOT NULL AND l.longitude IS NOT NULL');
    expect(workflow).not.toContain('l.address_id');
    expect(workflow).toContain("USING ERRCODE='TF014'");
    expect(workflow).not.toContain('wallet_sandbox_post(');
  });

  it('requires full escrow and recorded ready evidence for in-person attendance', () => {
    const workflow = body('lesson_workflow'), validate = body('validate_lesson_attendance_event');
    expect(workflow).toContain('lesson_workflow_funded(p_actor,p_lesson)');
    expect(workflow).toContain("IF p_action='attendance-upload-intent'");
    expect(validate).toContain("e.purpose<>'attendance' OR e.status<>'ready'");
    expect(validate).toContain("event_type='check_in' AND verification_result<>'rejected'");
    expect(sql).toContain('REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_before_spec_attendance(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend');
  });

  it('derives a stable class deadline from original outcome events and keeps open disputes held', () => {
    const ended = body('class_teaching_ended_at'), worker = body('finalize_due_lesson_escrows');
    expect(ended).toContain('bool_and(outcome_at IS NOT NULL)');
    expect(ended).toContain("WHEN a.decision='approve' THEN greatest(l.ends_at,a.created_at)");
    expect(ended).not.toContain('lesson_completions');
    expect(worker).toContain("ended+interval '24 hours'>clock_timestamp()");
    expect(worker).toContain("WHERE lesson_id=r.id AND status='open'");
  });

  it('filters non-refundable cancellations and unresolved disputes before the bounded worker batch', () => {
    const worker = body('finalize_due_lesson_escrows');
    const candidates = worker.slice(0, worker.indexOf('LIMIT p_limit'));
    expect(candidates).toContain("l.status IN ('scheduled','completed')");
    expect(candidates).toContain("l.status='cancelled' AND o.status='held'");
    expect(candidates).toContain('cancellation.policy_version_id IS NOT NULL');
    expect(candidates).toContain('cancellation.refund_amount_minor=o.amount_minor');
    expect(candidates).toContain('cancellation.tutor_compensation_minor=0');
    expect(candidates).toContain("NOT EXISTS(SELECT 1 FROM tnm_private.lesson_disputes WHERE lesson_id=l.id AND status='open')");
    expect(candidates).toContain('tnm_private.held_lesson_escrow_valid(l.id)');
  });

  it('validates the original balanced hold before cancellation refunds without depending on actor eligibility', () => {
    const proof = body('held_lesson_escrow_valid'), refund = body('refund_cancelled_lesson_escrow');
    expect(proof).toContain('o.owner_user_id=l.learner_id AND o.beneficiary_user_id=t.user_id');
    expect(proof).toContain('o.final_transaction_id IS NULL');
    expect(proof).toContain("x.status='posted' AND x.transaction_type='escrow_hold'");
    expect(proof).toContain('tnm_private.request_tuition_valid(f.request_id)');
    expect(proof).toContain('WHERE transaction_id=x.id)=2');
    expect(proof).toContain('e.amount_minor=-o.amount_minor');
    expect(proof).toContain('e.amount_minor=o.amount_minor');
    expect(proof).not.toContain('wallet_sandbox_authorize');
    expect(refund.indexOf('held_lesson_escrow_valid(p_lesson)')).toBeLessThan(refund.indexOf('wallet_sandbox_post('));
    expect(sql).toContain('REVOKE ALL ON FUNCTION tnm_private.held_lesson_escrow_valid(uuid) FROM PUBLIC,anon,authenticated,tnm_backend');
  });
});
