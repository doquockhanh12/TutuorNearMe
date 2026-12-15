import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PaymentsService } from '../payments/payments.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AttendanceCaptureService } from './attendance-capture.service.js';
import { CompletionService } from './completion.service.js';

const { parseImage } = vi.hoisted(() => ({ parseImage: vi.fn() }));
vi.mock('./evidence-image.js', () => ({ evidenceImage: parseImage }));

const actor = { userId: '00000000-0000-4000-8000-000000000001', role: 'tutor', sessionId: '00000000-0000-4000-8000-000000000005' } as AuthPrincipal;
const lessonId = '00000000-0000-4000-8000-000000000002';
const evidenceId = '00000000-0000-4000-8000-abcdef000003';
const operationId = '00000000-0000-4000-8000-000000000004';
const caseId = '00000000-0000-4000-8000-000000000008';
const sha256 = 'a'.repeat(64);
const file = { buffer: Buffer.from('validated PNG fixture'), mimetype: 'image/png' };

function harness({ wrapPaymentErrors = false } = {}) {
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
    completionWindow: null as { revision: number } | null,
    canonicalAppeal: null as null | { id: string; lessonId: string; revision: number },
    appealIntakeError: null as null | { action: string; code: string },
    appealIntakeReady: false,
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
    if (sql.includes('lesson_completion_window')) return [{ data: state.completionWindow }];
    if (sql.includes('lesson_teaching_confirmation_state')) return [{ data: state.completionWindow ? { outcome: null } : null }];
    if (sql.includes('confirm_lesson_teaching')) return [{ data: { lessonId, status: 'completed', completionRevision: 1 } }];
    if (sql.includes('submit_early_teaching_appeal')) return [{ data: { lessonId, canonicalCaseId: evidenceId, revision: 1 } }];
    if (sql.includes('canonical_teaching_appeal_read')) return [{ data: state.canonicalAppeal }];
    if (sql.includes('canonical_teaching_appeal_mutate')) return [{ data: { lessonId, canonicalCaseId: evidenceId, revision: 2 } }];
    if (sql.includes('tnm_private.appeal_evidence_intake(')) {
      const action = values[4];
      if (action === state.appealIntakeError?.action) {
        throw { meta: { driverAdapterError: { cause: { originalCode: state.appealIntakeError.code } } } };
      }
      if (action === 'record') state.appealIntakeReady = true;
      return [{ data: { ...response, evidenceStatus: state.appealIntakeReady ? 'ready' : 'pending' } }];
    }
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
  const payments = { assertEnabled: vi.fn(), run: wrapPaymentErrors ? PaymentsService.prototype.run : vi.fn((work: () => Promise<unknown>) => work()) };
  const config = { get: vi.fn((name: string) => name === 'SUPABASE_SERVICE_ROLE_KEY' ? state.key : state.url),
    getOrThrow: vi.fn(() => state.url) };
  const captures={upload:vi.fn().mockResolvedValue(response)};
  const service = new CompletionService(prisma as unknown as PrismaService, payments as unknown as PaymentsService, config as unknown as ConfigService,captures as unknown as AttendanceCaptureService);
  return { service, state, query, execute, response, prisma, captures };
}

describe('Completion review authority', () => {
  const learner = { ...actor, role: 'learner', sessionId: '00000000-0000-4000-8000-000000000005' } as AuthPrincipal;
  const approval = { operationId, decision: 'approve', assessment: 'This is my assessment' };

  it('selects the anchored command only and preserves exact replay', async () => {
    const h = harness(); h.state.completionWindow = { revision: 1 };
    await expect(h.service.command(learner, lessonId, 'review', approval)).rejects.toBeInstanceOf(BadRequestException);
    const input = { ...approval, expectedRevision: 1, tutorOnTime: false, tutorTaughtFullDuration: false };
    const result = await h.service.command(learner, lessonId, 'review', input);
    expect(result).toMatchObject({ lessonId, status: 'completed', completionRevision: 1 });
    await expect(h.service.command(learner, lessonId, 'review', input)).resolves.toEqual(result);
    const calls = h.query.mock.calls.filter(([parts]) => parts.join('?').includes('confirm_lesson_teaching'));
    expect(calls).toHaveLength(1);
    expect(calls[0].slice(1)).toEqual([learner.userId, learner.sessionId, lessonId, JSON.stringify(input)]);
    expect(h.query.mock.calls.some(([parts]) => parts.join('?').includes('lesson_workflow('))).toBe(false);
  });

  it('keeps unanchored legacy approval and refuses the new payload on that fallback', async () => {
    const h = harness();
    await expect(h.service.command(learner, lessonId, 'review', approval)).resolves.toEqual(h.response);
    h.state.receipt = null; // The receipt query is scoped to the fresh operation on PostgreSQL.
    await expect(h.service.command(learner, lessonId, 'review', {
      ...approval, operationId: learner.sessionId, expectedRevision: 1,
    })).rejects.toMatchObject({ status: 409, response: { code: 'COMPLETION_WINDOW_UNAVAILABLE' } });
    expect(h.query.mock.calls.filter(([parts]) => parts.join('?').includes('lesson_workflow('))).toHaveLength(1);
  });
});

describe('case-bound appeal evidence intake', () => {
  const confirmedEtag = '"immutable-version"';
  const commands = (h: ReturnType<typeof harness>) => h.query.mock.calls.filter(([parts]) => parts.join('').includes('tnm_private.appeal_evidence_intake('));
  const privateStorage = (bytes = file.buffer) => vi.fn(async (input: string, options: RequestInit) => {
    if (input.endsWith('/bucket/lesson-evidence-private')) return Response.json({ id: 'lesson-evidence-private', public: false });
    if (options.method === 'POST') return new Response(null, { status: 200 });
    if (options.method === 'HEAD') return new Response(null, { headers: { etag: confirmedEtag, 'content-length': String(file.buffer.length) } });
    return new Response(new Uint8Array(bytes), { headers: { etag: confirmedEtag } });
  });

  beforeEach(() => {
    parseImage.mockReturnValue({ buffer: file.buffer, sha256, size: file.buffer.length });
    vi.stubGlobal('fetch', privateStorage());
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it.each(['learner', 'tutor'] as const)('binds reservation and publication to the case for %s', async (role) => {
    const h = harness();
    const participant = { ...actor, role };
    await expect(h.service.reserveAppealEvidence(participant, lessonId, caseId, operationId)).resolves.toEqual(h.response);
    expect(fetch).not.toHaveBeenCalled();
    await expect(h.service.upload(participant, lessonId, evidenceId.toUpperCase(), file, undefined, caseId)).resolves.toEqual({ ...h.response, evidenceStatus: 'ready' });
    expect(commands(h).map(([, ...args]) => args)).toEqual([
      [actor.userId, actor.sessionId, lessonId, caseId, 'reserve', operationId, null, null, null],
      [actor.userId, actor.sessionId, lessonId, caseId, 'prepare', evidenceId.toUpperCase(), sha256, file.buffer.length, null],
      [actor.userId, actor.sessionId, lessonId, caseId, 'record', evidenceId.toUpperCase(), sha256, file.buffer.length, confirmedEtag],
    ]);
    const [[, bucket], [path, upload], [, head], [, read]] = vi.mocked(fetch).mock.calls;
    expect(bucket?.method).toBe('GET');
    expect(String(path)).toContain(`/appeals/${evidenceId}.png`);
    expect(new Headers(upload?.headers).get('x-upsert')).toBe('false');
    expect(head?.method).toBe('HEAD');
    expect(new Headers(read?.headers).get('if-match')).toBe(confirmedEtag);
  });

  it.each([
    ['TF001', 400, { code: 'INVALID_APPEAL_EVIDENCE' }],
    ['TF003', 404, { message: 'Appeal evidence not found' }],
    ['TF004', 409, { code: 'APPEAL_EVIDENCE_STATE_CHANGED' }],
  ] as const)('preserves appeal errors through the finance wrapper before private Storage (%s)', async (code, status, response) => {
    const h = harness({ wrapPaymentErrors: true });
    h.state.appealIntakeError = { action: 'prepare', code };
    await expect(h.service.upload(actor, lessonId, evidenceId, file, undefined, caseId))
      .rejects.toMatchObject({ status, response });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('preserves a reservation conflict through the finance wrapper', async () => {
    const h = harness({ wrapPaymentErrors: true });
    h.state.appealIntakeError = { action: 'reserve', code: 'TF004' };
    await expect(h.service.reserveAppealEvidence(actor, lessonId, caseId, operationId))
      .rejects.toMatchObject({ status: 409, response: { code: 'APPEAL_EVIDENCE_STATE_CHANGED' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns an immutable recorded replay without another Storage write', async () => {
    const h = harness();
    h.state.appealIntakeReady = true;
    await expect(h.service.upload(actor, lessonId, evidenceId, file, undefined, caseId)).resolves.toMatchObject({ evidenceStatus: 'ready' });
    expect(commands(h).map(([, ...args]) => args[4])).toEqual(['prepare']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps a mismatched stored object out of the visible evidence list', async () => {
    const h = harness();
    vi.stubGlobal('fetch', privateStorage(Buffer.alloc(file.buffer.length, 1)));
    await expect(h.service.upload(actor, lessonId, evidenceId, file, undefined, caseId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(commands(h).map(([, ...args]) => args[4])).toEqual(['prepare']);
    expect(h.state.appealIntakeReady).toBe(false);
  });

  it('leaves an upload private if publication loses the deadline race', async () => {
    const h = harness({ wrapPaymentErrors: true });
    h.state.appealIntakeError = { action: 'record', code: 'TF004' };
    await expect(h.service.upload(actor, lessonId, evidenceId, file, undefined, caseId))
      .rejects.toMatchObject({ status: 409, response: { code: 'APPEAL_EVIDENCE_STATE_CHANGED' } });
    expect(h.state.appealIntakeReady).toBe(false);
    expect(commands(h).map(([, ...args]) => args[4])).toEqual(['prepare', 'record']);
  });

  it('rejects generic content uploads for case-bound proof', async () => {
    const h = harness();
    h.state.evidence.purpose = 'appeal';
    await expect(h.service.upload(actor, lessonId, evidenceId, file)).rejects.toBeInstanceOf(NotFoundException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a completion evidence query for a case outside its lesson before reading evidence', async () => {
    const h = harness();
    await expect(h.service.completion(actor, lessonId, caseId)).rejects.toBeInstanceOf(NotFoundException);
    expect(h.query.mock.calls.some(([parts]) => parts.join('').includes('FROM tnm_private.lesson_evidence'))).toBe(false);
  });

  it('only acknowledges cleanup after the private key is confirmed missing', async () => {
    const h = harness();
    const db = vi.fn(async (parts: TemplateStringsArray) => parts.join('').includes('claim_expired') ? [{ id: evidenceId }] : []);
    Object.assign(h.prisma, { $queryRaw: db });
    const remove = vi.fn(async (_input: string, options: RequestInit) => new Response(null, { status: options.method === 'DELETE' ? 200 : 404 }));
    vi.stubGlobal('fetch', remove);
    await h.service['cleanExpiredAppealEvidence']();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove.mock.calls[0][1].body).toBe(JSON.stringify({ prefixes: [`appeals/${evidenceId}.png`] }));
    expect(remove.mock.calls[1][1].method).toBe('HEAD');
    expect(db.mock.calls[1][0].join('')).toContain('complete_expired_appeal_evidence');
  });
});

describe('Canonical teaching appeal HTTP service boundary', () => {
  it('maps a Tutor dispute to one canonical intake while retaining original receipt fields', async () => {
    const h = harness(); h.state.completionWindow = { revision: 1 };
    const input = { operationId, assessment: 'Dispute about the teaching outcome', expectedRevision: 1, evidenceIds: [evidenceId] };
    const result = await h.service.command(actor, lessonId, 'dispute', input);
    await expect(h.service.command(actor, lessonId, 'dispute', input)).resolves.toEqual(result);
    const calls = h.query.mock.calls.filter(([parts]) => parts.join('?').includes('submit_early_teaching_appeal'));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0].at(-1)))).toEqual({ operationId, reason: input.assessment, expectedRevision: 1, evidenceIds: [evidenceId] });
    expect(h.query.mock.calls.some(([parts]) => parts.join('?').includes('lesson_workflow('))).toBe(false);
  });

  it('requires a canonical case and retains one authorized Admin decision on replay', async () => {
    const h = harness();
    const admin = { ...actor, role: 'admin' } as AuthPrincipal;
    const input = { operationId, action: 'initial', reason: 'Decision based on the record', outcome: 'refund', expectedRevision: 1 } as const;
    await expect(h.service.resolveDispute(admin, evidenceId, input)).rejects.toBeInstanceOf(NotFoundException);
    h.state.canonicalAppeal = { id: evidenceId, lessonId, revision: 1 };
    const result = await h.service.resolveDispute(admin, evidenceId, input);
    await expect(h.service.resolveDispute(admin, evidenceId, input)).resolves.toEqual(result);
    const calls = h.query.mock.calls.filter(([parts]) => parts.join('?').includes('canonical_teaching_appeal_mutate'));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0].at(-1)))).toMatchObject({ operationId, outcome: 'not_completed', expectedRevision: 1 });
  });
});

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

  it('passes a funded online attendance photo through the capture validator', async () => {
    const h = harness(); h.state.evidence.purpose = 'attendance'; h.state.lesson.format = 'online';
    const nonce = '00000000-0000-4000-8000-000000000006';
    await expect(h.service.upload(actor, lessonId, evidenceId, file, nonce)).resolves.toEqual(h.response);
    expect(h.captures.upload).toHaveBeenCalledExactlyOnceWith(actor, lessonId, evidenceId, file, nonce);
    h.state.lesson.status = 'cancelled';
    await expect(h.service.upload(actor, lessonId, evidenceId, file, nonce)).rejects.toBeInstanceOf(ConflictException);
    expect(h.captures.upload).toHaveBeenCalledOnce();
  });
  it('keeps evidence upload open after the Tutor report when no canonical outcome exists', async () => {
    const h = harness();
    h.state.evidence.purpose = 'attendance';
    h.state.lesson.completion_status = 'awaiting_learner_confirmation';
    h.state.completionWindow = { revision: 1 };
    const nonce = '00000000-0000-4000-8000-000000000006';
    await expect(h.service.upload(actor, lessonId, evidenceId, file, nonce)).resolves.toEqual(h.response);
    expect(h.captures.upload).toHaveBeenCalledExactlyOnceWith(actor, lessonId, evidenceId, file, nonce);
  });

  it('does not accept attendance photos for hybrid format', async () => {
    const h = harness(); h.state.evidence.purpose = 'attendance'; h.state.lesson.format = 'hybrid';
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
