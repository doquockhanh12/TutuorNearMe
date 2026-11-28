import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID , READ_CONTEXT_HEADERS} from '../../test/read-test-app.js';
import { CompletionService } from './completion.service.js';
import { TutorEvaluationService } from './tutor-evaluation.service.js';
import { AppealsService } from '../appeals/appeals.service.js';

describe('Admin attendance adjudication and private class evaluation HTTP contracts (RPC doubles)', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let service: TutorEvaluationService;
  const eventId = randomUUID(), evidenceId = randomUUID();
  const decision = () => ({ operationId: randomUUID(), decision: 'verified', evidenceId, expectedRevision: 0, reason: 'Original photo and location reviewed' });
  const decisions = `/api/admin/lessons/${OTHER_ID}/attendance/${eventId}/decisions`;
  const evaluation = `/api/admin/tutor-evaluations/classes/${OTHER_ID}/evaluate`;
  const appeal = `/api/lessons/${OTHER_ID}/attendance/${eventId}/appeals`;
  const post = (path: string, body: object) => request(h.app.getHttpServer()).post(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS).send(body);
  const get = (path: string) => request(h.app.getHttpServer()).get(path).set('Authorization', 'Bearer valid').set(READ_CONTEXT_HEADERS);
  beforeAll(async () => {
    h = await createReadTestApp(); service = h.app.get(TutorEvaluationService);
    vi.spyOn(service, 'command'); vi.spyOn(service, 'evaluation'); vi.spyOn(service, 'attendanceCase'); vi.spyOn(service, 'noShowSummary');
    vi.spyOn(h.app.get(CompletionService), 'signedEvidence');
    vi.spyOn(h.app.get(CompletionService), 'command');
    vi.spyOn(h.app.get(AppealsService), 'submitAbsence');
    vi.spyOn(h.app.get(AppealsService), 'submitAttendance');
  });
  beforeEach(() => {
    h.identity.role = 'admin'; h.identity.status = 'active'; h.identity.identity_verification_status = 'verified';
    vi.mocked(service.command).mockReset().mockResolvedValue({ decision: 'verified', revision: 1 });
    vi.mocked(service.evaluation).mockReset().mockResolvedValue({ totalLessons: 8, persisted: true });
    vi.mocked(service.attendanceCase).mockReset().mockResolvedValue({ events: [{ id: eventId, evidenceId }], noShowEvidence: [{ id: evidenceId, status: 'ready' }] });
    vi.mocked(service.noShowSummary).mockReset().mockResolvedValue({ lessonId: OTHER_ID, decisions: [], appeals: [] });
    vi.mocked(h.app.get(CompletionService).signedEvidence).mockReset().mockResolvedValue({ id: evidenceId, url: 'https://storage.invalid/signed', expiresIn: 60 });
    vi.mocked(h.app.get(CompletionService).command).mockReset().mockResolvedValue({ lessonId: OTHER_ID, evidenceId });
    vi.mocked(h.app.get(AppealsService).submitAbsence).mockReset().mockResolvedValue({ canonicalCaseId: eventId });
    vi.mocked(h.app.get(AppealsService).submitAttendance).mockReset().mockResolvedValue({ canonicalCaseId: eventId });
  });
  afterAll(async () => { vi.restoreAllMocks(); await h?.app.close(); });

  it('requires authentication and Admin role for decisions, case GPS/photo access and persistence', async () => {
    await request(h.app.getHttpServer()).post(decisions).send(decision()).expect(401);
    for (const role of ['learner', 'tutor']) {
      h.identity.role = role;
      await post(decisions, decision()).expect(403);
      await post(evaluation, { operationId: randomUUID() }).expect(403);
      await get(`/api/admin/lessons/${OTHER_ID}/attendance`).expect(403);
    }
    expect(service.command).not.toHaveBeenCalled(); expect(service.evaluation).not.toHaveBeenCalled(); expect(service.attendanceCase).not.toHaveBeenCalled();
  });
  it.each([{ expectedRevision: -1 }, { expectedRevision: 0.5 }, { decision: 'review_required' }, { recordedAt: new Date().toISOString() }, { evidenceId: 'bad' }, { reason: 'short' }])('rejects invalid or client-owned decision fields: %j', async patch => {
    await post(decisions, { ...decision(), ...patch }).expect(400); expect(service.command).not.toHaveBeenCalled();
  });
  it('passes the original photo and revision to the Admin-only command with private caching', async () => {
    const body = decision(); const response = await post(decisions, body).expect(200);
    expect(service.command).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }), OTHER_ID, 'attendance-decision', eventId, body);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });
  it('lets the participants appeal without accepting verification or permitting Admin participation', async () => {
    for (const role of ['learner', 'tutor']) {
      h.identity.role = role;
      await post(appeal, { operationId: randomUUID(), reason: 'Please review the original evidence again' }).expect(201);
    }
    await post(appeal, { operationId: randomUUID(), reason: 'Please review the original evidence again', decision: 'verified' }).expect(400);
    h.identity.role = 'admin'; await post(appeal, { operationId: randomUUID(), reason: 'Please review the original evidence again' }).expect(403);
    expect(h.app.get(AppealsService).submitAttendance).toHaveBeenCalledTimes(2);
    expect(service.command).not.toHaveBeenCalled();
  });
  it('provides a private Admin case and signs only the photo belonging to its requested event', async () => {
    await get(`/api/admin/lessons/${OTHER_ID}/attendance`).expect(200).expect('Cache-Control', 'private, no-store');
    await get(`/api/admin/lessons/${OTHER_ID}/attendance/${eventId}/evidence`).expect(200).expect('Cache-Control', 'private, no-store');
    expect(h.app.get(CompletionService).signedEvidence).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }), OTHER_ID, evidenceId, 'watermark');
    await get(`/api/admin/lessons/${OTHER_ID}/attendance/${randomUUID()}/evidence`).expect(404);
    expect(h.app.get(CompletionService).signedEvidence).toHaveBeenCalledTimes(1);
  });
  it('scopes tutor reads to the authenticated principal and hides another class', async () => {
    h.identity.role = 'tutor'; vi.mocked(service.evaluation).mockRejectedValueOnce(new NotFoundException('Class not found'));
    await get(`/api/tutor/classes/${OTHER_ID}/evaluation`).expect(404);
    expect(service.evaluation).toHaveBeenCalledWith(expect.objectContaining({ role: 'tutor' }), OTHER_ID);
    h.identity.role = 'learner'; await get(`/api/tutor/classes/${OTHER_ID}/evaluation`).expect(403);
  });
  it('requires operation IDs for immutable Admin evaluations and blocks query/body extras', async () => {
    await post(evaluation, {}).expect(400);
    await post(`${evaluation}?persist=false`, { operationId: randomUUID() }).expect(400);
    await post(evaluation, { operationId: randomUUID(), friendlyBadge: true }).expect(400);
    await post(evaluation, { operationId: randomUUID() }).expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.evaluation).toHaveBeenCalledTimes(1);
  });

  it('admits learner no-show evidence before a tutor report and scopes read/appeal to participants', async () => {
    const path = `/api/lessons/${OTHER_ID}/no-show`;
    h.identity.role = 'tutor';
    await post(`${path}/evidence/upload-intent`, { operationId: randomUUID() }).expect(403);
    h.identity.role = 'learner'; const input = { operationId: randomUUID() };
    await post(`${path}/evidence/upload-intent`, input).expect(201).expect('Cache-Control', 'private, no-store');
    expect(h.app.get(CompletionService).command).toHaveBeenCalledWith(expect.objectContaining({ role: 'learner' }), OTHER_ID, 'no-show-upload-intent', input);
    await get(path).expect(200).expect('Cache-Control', 'private, no-store');
    const appealInput = { operationId: randomUUID(), expectedRevision: 1, evidenceIds: [evidenceId],
      reason: 'Review the evidence and absence decision again' };
    await post(`${path}/appeals`, appealInput).expect(201);
    expect(h.app.get(AppealsService).submitAbsence).toHaveBeenCalledWith(expect.objectContaining({ role: 'learner' }),
      OTHER_ID, 'tutor', { operationId: appealInput.operationId, expectedRevision: 1, evidenceIds: [evidenceId], content: appealInput.reason });
    h.identity.role = 'admin'; await get(path).expect(403); await post(`${path}/appeals`, appealInput).expect(403);
  });

  it('requires Admin evidence-backed no-show decisions and signs only ready photos from that case', async () => {
    const path = `/api/admin/lessons/${OTHER_ID}/no-show`;
    const input = { operationId: randomUUID(), decision: 'verified', expectedRevision: 0, evidenceIds: [evidenceId], reason: 'Reviewed participant private photo and absence evidence' };
    h.identity.role = 'learner'; await post(`${path}/decisions`, input).expect(403);
    await get(`${path}/evidence/${evidenceId}`).expect(403);
    h.identity.role = 'admin'; await post(`${path}/decisions`, { ...input, evidenceIds: [] }).expect(400);
    await post(`${path}/decisions`, { ...input, evidenceIds: [evidenceId, evidenceId] }).expect(400);
    await post(`${path}/decisions`, { ...input, penaltyAmount: '50000' }).expect(400);
    await post(`${path}/decisions`, input).expect(200).expect('Cache-Control', 'private, no-store');
    expect(service.command).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }), OTHER_ID, 'no-show-decision', OTHER_ID, input);
    await get(`${path}/evidence/${evidenceId}`).expect(200).expect('Cache-Control', 'private, no-store');
    await get(`${path}/evidence/${randomUUID()}`).expect(404);
    expect(h.app.get(CompletionService).signedEvidence).toHaveBeenCalledTimes(1);
  });
});
