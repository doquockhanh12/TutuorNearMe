import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { PaymentsService } from '../payments/payments.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AttendanceCaptureService } from './attendance-capture.service.js';
import { CompletionService } from './completion.service.js';

const { parseImage } = vi.hoisted(() => ({ parseImage: vi.fn() }));
vi.mock('./evidence-image.js', () => ({ evidenceImage: parseImage }));

const actor = { userId: '00000000-0000-4000-8000-000000000001', role: 'tutor' } as AuthPrincipal;
const lessonId = '00000000-0000-4000-8000-000000000002';
const evidenceId = '00000000-0000-4000-8000-000000000003';
const operationId = '00000000-0000-4000-8000-000000000004';
const sha256 = 'a'.repeat(64);
const file = { buffer: Buffer.from('validated PNG fixture'), mimetype: 'image/png' };

function harness() {
  const state = {
    evidence: { id: evidenceId, lesson_id: lessonId, owner_user_id: actor.userId, object_path: `${lessonId}/${evidenceId}.png`, purpose: 'completion', status: 'pending', sha256: null as string | null },
    lesson: { ended: true, status: 'scheduled', format: 'in_person', completion_status: null as string | null },
    receipt: null as null | { operation_kind: string; payload_hash: string; response: unknown },
    key: 'unit-test-storage-key' as string | undefined,
    url: 'https://storage.invalid' as string | undefined,
    eligible: true,
    allowed: true,
    funded: true as boolean | null,
    fundingRows: true,
    fundingError: null as Error | null,
    actorRole: 'tutor',
  };
  const response = { lessonId, evidenceId, evidenceStatus: 'pending' };
  const query = vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.join('?');
    if (sql.includes('SELECT u.id FROM public.users')) {
      state.actorRole = values.find(v => ['learner','tutor','admin'].includes(String(v))) as string;
      return [{ id: actor.userId }];
    }
    if (sql.includes('SELECT role, status FROM public.users')) return [{ role: state.actorRole, status: 'active' }];
    if (sql.includes('pg_advisory_xact_lock')) return [];
    if (sql.includes('FROM public.core_api_mutation_receipts')) return state.receipt ? [state.receipt] : [];
    if (sql.includes('lesson_financial_window')) return [{ data: {} }];
    if (sql.includes('lesson_workflow_access') && !sql.includes('SELECT l.ends_at')) return [{ allowed: state.allowed }];
    if (sql.includes('lesson_workflow_funded')) {
      if (state.fundingError) throw state.fundingError;
      return state.fundingRows ? [{ funded: state.funded }] : [];
    }
    if (sql.includes('lesson_workflow(')) return [{ data: response }];
    if (sql.includes('FROM tnm_private.lesson_evidence')) return [state.evidence];
    if (sql.includes('wallet_sandbox_authorize')) {
      if (!state.eligible) throw new NotFoundException('Actor no longer eligible');
      return [];
    }
    if (sql.includes('SELECT l.ends_at')) return [state.lesson];
    if (sql.includes('lesson_evidence_access')) {
      if (!state.allowed) throw new NotFoundException('Evidence not found');
      return [{ data: { object_path: state.evidence.object_path } }];
    }
    throw new Error('Unexpected query in completion service test');
  });
  const execute = vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    if (parts.join('?').includes('INSERT INTO public.core_api_mutation_receipts')) {
      state.receipt = { operation_kind: values[2] as string, payload_hash: values[3] as string, response: JSON.parse(values[4] as string) };
    }
    return 1;
  });
  const tx = { $queryRaw: query, $executeRaw: execute };
  const prisma = { $transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)) };
  const payments = { assertEnabled: vi.fn(), run: vi.fn((work: () => Promise<unknown>) => work()) };
  const config = { get: vi.fn((name: string) => name === 'SUPABASE_SERVICE_ROLE_KEY' ? state.key : state.url),
    getOrThrow: vi.fn(() => state.url) };
  const captures={upload:vi.fn().mockResolvedValue(response)};
  const service = new CompletionService(prisma as unknown as PrismaService, payments as unknown as PaymentsService, config as unknown as ConfigService,captures as unknown as AttendanceCaptureService);
  return { service, state, query, execute, response, prisma, captures };
}

describe('Private evidence authorization transaction budget', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('uses the bounded financial transaction budget before requesting a short-lived signed URL', async () => {
    const h = harness();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ signedURL: '/object/sign/lesson-evidence-private/synthetic' })));
    await expect(h.service.signedEvidence(actor, lessonId, evidenceId)).resolves.toMatchObject({ id: evidenceId, expiresIn: 60 });
    expect(h.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { maxWait: 5000, timeout: 15000 });
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('lesson_evidence_access'))).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not contact Storage if participant authorization fails', async () => {
    const h = harness(); h.state.allowed = false;
    vi.stubGlobal('fetch', vi.fn());
    await expect(h.service.signedEvidence(actor, lessonId, evidenceId)).rejects.toBeInstanceOf(NotFoundException);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('Completion upload side-effect boundary', () => {
  beforeEach(() => {
    parseImage.mockReset().mockImplementation((buffer: Buffer) => ({ buffer, size: buffer.length, sha256 }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('delegates fresh attendance photos to capture validation without marking evidence ready', async () => {
    const h = harness(); h.state.evidence.purpose = 'attendance'; h.state.lesson.ended = false;
    const command = vi.spyOn(h.service, 'command');
    await h.service.upload(actor, lessonId, evidenceId, file, operationId);
    expect(h.captures.upload).toHaveBeenCalledWith(actor, lessonId, evidenceId, file, operationId);
    expect(fetch).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
  });

  it('uploads learner no-show photos after lesson end without requiring a tutor completion report', async () => {
    const h = harness(); h.state.evidence.purpose = 'no_show'; h.state.lesson.completion_status = null;
    h.state.evidence.owner_user_id = actor.userId;
    const command = vi.spyOn(h.service, 'command').mockResolvedValue(h.response);
    await h.service.upload({ ...actor, role: 'learner' }, lessonId, evidenceId, file);
    expect(fetch).toHaveBeenCalledOnce();
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ role: 'learner' }), lessonId, 'record', expect.objectContaining({ evidenceId }));
  });

  it('does not upload no-show photos before the server lesson end or for the tutor', async () => {
    const h = harness(); h.state.evidence.purpose = 'no_show'; h.state.lesson.ended = false;
    await expect(h.service.upload({ ...actor, role: 'learner' }, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    h.state.lesson.ended = true;
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['online', 'hybrid'])('does not accept attendance photos for format %s', async format => {
    const h = harness(); h.state.evidence.purpose = 'attendance'; h.state.lesson.format = format;
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects learner attempts to upload attendance photos', async () => {
    const h = harness(); h.state.evidence.purpose = 'attendance';
    await expect(h.service.upload({ ...actor, role: 'learner' }, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects MIME before parsing or calling Storage', async () => {
    const h = harness();
    await expect(h.service.upload(actor, lessonId, evidenceId, { ...file, mimetype: 'text/plain' })).rejects.toBeInstanceOf(BadRequestException);
    expect(parseImage).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { ended: false, status: 'scheduled', completion_status: null },
    { ended: true, status: 'cancelled', completion_status: null },
    { ended: true, status: 'scheduled', completion_status: 'awaiting_learner_confirmation' },
  ])('does not upload frozen tutor evidence: %j', async lesson => {
    const h = harness(); h.state.lesson = { ...lesson, format: 'online' };
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    expect(parseImage).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([null, 'completion_confirmed', 'resolved_refund'])('does not upload learner evidence outside an open response window: %s', async status => {
    const h = harness(); h.state.lesson.completion_status = status;
    await expect(h.service.upload({ ...actor, role: 'learner' }, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rechecks current DB eligibility before upload', async () => {
    const h = harness(); h.state.eligible = false;
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(NotFoundException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not cross the Storage boundary for another owner', async () => {
    const h = harness(); h.state.evidence.owner_user_id = operationId;
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(NotFoundException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['learner', 'tutor'] as const)('records a permitted immutable %s upload only after Storage succeeds', async role => {
    const h = harness();
    h.state.lesson.completion_status = role === 'learner' ? 'disputed' : null;
    const command = vi.spyOn(h.service, 'command').mockResolvedValue(h.response as never);
    await h.service.upload({ ...actor, role }, lessonId, evidenceId, file);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/storage/v1/object/lesson-evidence-private/'), expect.objectContaining({ method: 'POST', headers: expect.any(Headers) }));
    const headers = vi.mocked(fetch).mock.calls[0][1]?.headers as Headers;
    expect(headers.get('x-upsert')).toBe('false');
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ role }), lessonId, 'record', { operationId: evidenceId, evidenceId, sha256, size: file.buffer.length });
  });

  it('keeps a ready upload replayable after the response window closes without writing Storage', async () => {
    const h = harness(); h.state.evidence.status = 'ready'; h.state.evidence.sha256 = sha256;
    h.state.lesson.completion_status = 'completion_confirmed';
    const command = vi.spyOn(h.service, 'command').mockResolvedValue(h.response as never);
    await h.service.upload(actor, lessonId, evidenceId, file);
    expect(command).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('wallet_sandbox_authorize'))).toBe(false);
  });

  it('does not overwrite ready evidence with different bytes', async () => {
    const h = harness(); h.state.evidence.status = 'ready'; h.state.evidence.sha256 = 'b'.repeat(64);
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(ConflictException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['key', 'url'] as const)('does not reserve an evidence slot when Storage %s is unavailable', async key => {
    const h = harness(); h.state[key] = undefined;
    await expect(h.service.command(actor, lessonId, 'upload-intent', { operationId })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('lesson_workflow('))).toBe(false);
    expect(h.state.receipt).toBeNull();
  });

  it('preserves an existing upload-intent receipt if Storage becomes unavailable later', async () => {
    const h = harness();
    await expect(h.service.command(actor, lessonId, 'upload-intent', { operationId })).resolves.toEqual(h.response);
    h.state.key = undefined;
    await expect(h.service.command(actor, lessonId, 'upload-intent', { operationId })).resolves.toEqual(h.response);
    expect(h.query.mock.calls.filter(([parts]) => parts.join('').includes('lesson_workflow('))).toHaveLength(1);
  });
});
describe('Completion full-fee funding admission', () => {
  beforeEach(() => {
    parseImage.mockReset().mockImplementation((buffer: Buffer) => ({ buffer, size: buffer.length, sha256 }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each(['upload-intent', 'attendance-upload-intent', 'attendance', 'record', 'submit', 'review', 'dispute', 'dispute-evidence', 'resolve'])('rejects fresh %s before workflow writes when DB funding validation fails', async action => {
    const h = harness(); h.state.funded = false;
    await expect(h.service.command(actor, lessonId, action, { operationId })).rejects.toMatchObject({
      response: { code: action==='dispute'?'DISPUTE_NOT_ALLOWED':'LESSON_FUNDING_REQUIRED' },
    });
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('lesson_workflow('))).toBe(false);
    expect(h.state.receipt).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([null, 'missing'] as const)('fails closed when funding validation returns %s', async result => {
    const h = harness();
    if (result === 'missing') h.state.fundingRows = false;
    else h.state.funded = result;
    await expect(h.service.command(actor, lessonId, 'submit', { operationId })).rejects.toBeInstanceOf(ConflictException);
    expect(h.state.receipt).toBeNull();
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('lesson_workflow('))).toBe(false);
  });

  it('does not continue when the DB funding capability is unavailable', async () => {
    const h = harness(); h.state.fundingError = new Error('Funding helper unavailable');
    await expect(h.service.command(actor, lessonId, 'dispute', { operationId })).rejects.toBe(h.state.fundingError);
    expect(h.state.receipt).toBeNull();
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('lesson_workflow('))).toBe(false);
  });

  it('checks access before exposing a funding conflict', async () => {
    const h = harness(); h.state.allowed = false; h.state.funded = false;
    await expect(h.service.command(actor, lessonId, 'submit', { operationId })).rejects.toBeInstanceOf(NotFoundException);
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('lesson_workflow_funded'))).toBe(false);
    expect(h.state.receipt).toBeNull();
  });

  it.each(['learner', 'tutor'] as const)('rejects pending %s evidence before parsing or Storage for an unfunded legacy lesson', async role => {
    const h = harness(); h.state.funded = false;
    h.state.lesson.completion_status = role === 'learner' ? 'disputed' : null;
    await expect(h.service.upload({ ...actor, role }, lessonId, evidenceId, file)).rejects.toMatchObject({
      response: { code: 'LESSON_FUNDING_REQUIRED' },
    });
    expect(parseImage).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(h.state.receipt).toBeNull();
  });

  it('preserves a committed response after the escrow becomes final without rerunning a mutation', async () => {
    const h = harness();
    await expect(h.service.command(actor, lessonId, 'review', { operationId })).resolves.toEqual(h.response);
    h.state.funded = false;
    await expect(h.service.command(actor, lessonId, 'review', { operationId })).resolves.toEqual(h.response);
    expect(h.query.mock.calls.filter(([parts]) => parts.join('').includes('lesson_workflow('))).toHaveLength(1);
    expect(h.query.mock.calls.filter(([parts]) => parts.join('').includes('lesson_workflow_funded'))).toHaveLength(1);
  });

  it('does not trust a client-supplied funded flag', async () => {
    const h = harness(); h.state.funded = false;
    await expect(h.service.command(actor, lessonId, 'submit', { operationId, funded: true })).rejects.toBeInstanceOf(ConflictException);
    expect(h.state.receipt).toBeNull();
  });

  it.each(['dispute','review'])('rejects an unfunded %s as a financial dispute, without creating a receipt', async action=>{
    const h=harness();h.state.funded=false;
    await expect(h.service.command({...actor,role:'learner'},lessonId,action,{operationId,decision:'dispute'}))
      .rejects.toMatchObject({response:{code:'DISPUTE_NOT_ALLOWED'}});
    expect(h.state.receipt).toBeNull();
    expect(h.query.mock.calls.some(([parts])=>parts.join('').includes('lesson_workflow('))).toBe(false);
  });
});
