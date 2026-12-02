import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdmissionError, LiteScanAdmission, type ScanLease } from './admission/lite-scan-admission.js';
import { CleanScanCache, type FileScanSnapshot } from './cache/clean-scan-cache.js';
import { clamavSocket, liteAttestation } from './clamav-attestation.js';
import { FilePolicyService, learningFileMaxBytes } from './policy/file-policy.js';
import { ClamdInstreamScanner } from './scanner/clamd-instream.js';
import { sameObject, waitFor, within, type RuntimeProbe, type ScanObject, type ScanResult, type ScannerRuntime } from './scanner/malware-scanner.js';

export interface LearningScanInput {
  lessonId: string;
  actorAccountId: string;
  object: Omit<ScanObject, 'policyRevision'>;
  signal?: AbortSignal;
  read: (signal: AbortSignal) => Promise<Buffer>;
  verify: (signal: AbortSignal) => Promise<boolean>;
}

interface LearningScanReceipt {
  signal: AbortSignal;
  bytes?: Buffer;
  check: () => Promise<void>;
  reportReadFailure?: () => void;
}

export const learningFileProtocolRevision = 'lesson-attachment-v1';
const stagingOrigin = 'https://gxplhjprdiomwdrmjwge.supabase.co';
type WorkflowScope = { scope: number; releaseEnvironment: string | null; storageOrigin: string | null };
const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

function configuredIds(value: string | undefined) {
  const ids = value?.split(',').map(part => part.trim().toLowerCase()) ?? [];
  if (ids.length < 1 || ids.length > 16 || ids.some(part => !id.test(part)) || new Set(ids).size !== ids.length) {
    throw new Error('Security fixture scope requires explicit distinct lesson and account IDs');
  }
  return new Set(ids);
}

function unavailable() {
  return new ServiceUnavailableException({ code: 'FILE_SCAN_UNAVAILABLE', message: 'File verification is temporarily unavailable' });
}

function sameRuntime(a: ScannerRuntime, b: ScannerRuntime) {
  return b.ready && a.instanceId === b.instanceId && a.generation === b.generation && a.manifestSha256 === b.manifestSha256
    && a.mode === b.mode && a.environment === b.environment && a.signatureProfile === b.signatureProfile && a.engineVersion === b.engineVersion;
}

@Injectable()
export class SecurityScanGateService {
  private readonly logger = new Logger(SecurityScanGateService.name);
  private readonly admission = new LiteScanAdmission();
  private readonly approved?: { environment: 'staging' | 'production'; storageOrigin: string };
  private readonly lessons: ReadonlySet<string>;
  private readonly accounts: ReadonlySet<string>;
  private readonly probe?: RuntimeProbe;
  private readonly scanner?: ClamdInstreamScanner;
  private readonly cache?: CleanScanCache;
  private cacheState?: FileScanSnapshot;
  private readonly invalidationFences = new Map<string, { revision: number; requests: Set<AbortSignal> }>();
  private currentInstance?: string;
  private uncertain?: { lease: ScanLease; instanceId: string };
  private recoveryPending = false;

  constructor(config: ConfigService, private readonly prisma: PrismaService) {
    const fixtureEnabled = config.get('SECURITY_LEARNING_FIXTURE_SCAN') === 'on';
    const fixtureEnv = config.get<string>('SECURITY_LEARNING_FIXTURE_ENV');
    const approvedEnv = config.get<string>('SECURITY_LEARNING_APPROVED_SCAN_ENV');
    const nodeEnv = config.get<string>('NODE_ENV');
    if (fixtureEnabled && (nodeEnv === 'production' || (fixtureEnv !== 'staging' && fixtureEnv !== 'test'))) {
      throw new Error('Learning scan fixtures require a non-production environment');
    }
    if (approvedEnv) {
      if ((approvedEnv !== 'production' && approvedEnv !== 'staging')
        || (approvedEnv === 'production' && nodeEnv !== 'production')
        || (fixtureEnabled && fixtureEnv !== approvedEnv)) throw new Error('Invalid learning scan approval environment');
      const storage = new URL(config.getOrThrow<string>('SUPABASE_URL'));
      if (storage.protocol !== 'https:' || storage.username || storage.password || storage.pathname !== '/' || storage.search || storage.hash
        || (storage.origin === stagingOrigin) !== (approvedEnv === 'staging')) {
        throw new Error('Learning scan approval requires the corresponding private Storage project');
      }
      this.approved = { environment: approvedEnv, storageOrigin: storage.origin };
    }
    this.lessons = fixtureEnabled ? configuredIds(config.get('SECURITY_LEARNING_FIXTURE_LESSONS')) : new Set();
    this.accounts = fixtureEnabled ? configuredIds(config.get('SECURITY_LEARNING_FIXTURE_ACCOUNTS')) : new Set();
    if (fixtureEnabled && fixtureEnv === 'staging' && new URL(config.getOrThrow<string>('SUPABASE_URL')).origin !== stagingOrigin) {
      throw new Error('Learning fixture scanner only permits the verified Staging project');
    }
    const environment = this.approved?.environment ?? (fixtureEnv === 'staging' ? 'staging' : 'test');
    if (fixtureEnabled || this.approved) {
      this.probe = liteAttestation(environment);
      this.scanner = ClamdInstreamScanner.unix('LITE_REAL', this.probe, clamavSocket);
    }
    const configuredTtl = config.get<string>('SECURITY_LEARNING_SCAN_CACHE_TTL_SECONDS');
    const ttlMs = configuredTtl === undefined && fixtureEnabled && !this.approved
      ? 86_400_000 : /^[1-9][0-9]*$/u.test(configuredTtl ?? '') ? Number(configuredTtl) * 1000 : 0;
    if (ttlMs > 0 && Number.isSafeInteger(Date.now() + ttlMs)) {
      this.cache = new CleanScanCache({
        read: fileId => this.cacheState?.object.fileId === fileId ? this.cacheState : undefined,
        blockObject: () => { throw new Error('Durable infection block must precede cache invalidation'); },
      }, ttlMs, 512, { environment, internalTestScanners: false });
    }
  }

  private scopes(lessonId: string, actorAccountId: string) {
    return this.prisma.$queryRaw<WorkflowScope[]>`
      SELECT scope, release_environment AS "releaseEnvironment", storage_origin AS "storageOrigin"
      FROM tnm_private.learning_file_workflow_scope(${lessonId}::uuid,${actorAccountId}::uuid)`;
  }

  private allowedScope(row: WorkflowScope | undefined, lessonId: string, accountId: string): boolean {
    if (row?.scope === 1) return this.lessons.has(lessonId) && this.accounts.has(accountId);
    return row?.scope === 3 && !!this.approved && row.releaseEnvironment === this.approved.environment
      && row.storageOrigin === this.approved.storageOrigin;
  }

  async scope(lessonId: string, actorAccountId: string, purpose: 'upload' | 'download' = 'download'): Promise<boolean> {
    try {
      const [row] = await this.scopes(lessonId, actorAccountId);
      if (row?.scope === 0 && !this.approved && !this.lessons.has(lessonId)) return false;
      if (row?.scope === 2) throw new ForbiddenException('Lesson material access denied');
      if (row?.scope !== 1 && row?.scope !== 3) throw unavailable();
      // Upload binds the Storage project before writing bytes. Download keeps
      // the Tutor's valid request lock ahead of scanner admission and I/O.
      if (purpose === 'upload' && !this.allowedScope(row, lessonId, actorAccountId)) throw unavailable();
      return true;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw unavailable();
    }
  }

  upload(input: LearningScanInput) { return this.gate(input, 'upload'); }
  download(input: LearningScanInput) { return this.gate(input, 'download'); }

  private allowSnapshot<T>(object: ScanObject, runtime: ScannerRuntime, action: () => T) {
    this.cacheState = { object, runtime, eligible: true, revision: object.objectVersion };
    try { return action(); } finally { this.cacheState = undefined; }
  }

  private async guard(input: LearningScanInput, object: ScanObject, signal: AbortSignal) {
    if (!(await waitFor(input.verify(signal), signal))) return false;
    const [result] = await waitFor(this.prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT tnm_private.learning_file_is_blocked(${object.fileId}::uuid,${object.storageKey},${object.objectVersion}) AS blocked`, signal);
    return result?.blocked === false;
  }

  private async quarantine(object: ScanObject) {
    this.invalidate(object.fileId);
    const [result] = await this.prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT tnm_private.learning_file_block(${object.fileId}::uuid,${object.storageKey},${object.objectVersion},${object.sha256},${BigInt(object.sizeBytes)}) AS blocked`;
    if (result?.blocked !== true) throw unavailable();
  }

  private invalidate(fileId: string) {
    const fence = this.invalidationFences.get(fileId);
    if (fence) fence.revision++;
    this.cache?.invalidate(fileId);
  }

  private trackInvalidation(fileId: string, budget: AbortSignal) {
    budget.throwIfAborted();
    let fence = this.invalidationFences.get(fileId);
    if (!fence) {
      fence = { revision: 0, requests: new Set() };
      this.invalidationFences.set(fileId, fence);
    }
    const current = fence;
    const revision = current.revision;
    current.requests.add(budget);
    // An abandoned receipt keeps its fence only until its delivery deadline.
    budget.addEventListener('abort', () => {
      current.requests.delete(budget);
      if (current.requests.size === 0) this.invalidationFences.delete(fileId);
    }, { once: true });
    return () => current.revision !== revision;
  }

  private confirmInstance(runtime: ScannerRuntime) {
    if (this.currentInstance === runtime.instanceId) return;
    if (this.uncertain && this.uncertain.instanceId !== runtime.instanceId) {
      const { lease } = this.uncertain;
      this.admission.acknowledgeStop(lease, { generation: lease.generation, engine: 'dedicated-engine-reaped', resourcesClosed: true });
      this.uncertain = undefined;
      this.recoveryPending = false;
    }
    this.admission.confirmStartup({ instanceId: this.admission.instanceId, exclusiveEngineIdle: true, resourcesClosed: true });
    this.currentInstance = runtime.instanceId;
  }

  private async gate(input: LearningScanInput, purpose: 'upload' | 'download'): Promise<LearningScanReceipt> {
    const { probe, scanner, cache } = this;
    const timeout = AbortSignal.timeout(5000);
    const budget = input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
    const startedAt = performance.now();
    const object = Object.freeze({ ...input.object, policyRevision: learningFileProtocolRevision });
    let auditedRuntime: ScannerRuntime | undefined;
    let auditScanId: string = randomUUID();
    let queueWaitMs: number | undefined;
    let ticket: ReturnType<LiteScanAdmission['admit']> | undefined;
    let lease: ScanLease | undefined;
    let released = false;
    let dispatched = false;
    try {
      budget.throwIfAborted();
      if (!probe || !scanner || !id.test(object.fileId) || !Number.isSafeInteger(object.sizeBytes) || object.sizeBytes < 1
        || object.sizeBytes > learningFileMaxBytes || !/^[a-f0-9]{64}$/u.test(object.sha256)) throw unavailable();
      const scopeAllowed = async () => {
        const [row] = await waitFor(this.scopes(input.lessonId, input.actorAccountId), budget);
        return this.allowedScope(row, input.lessonId, input.actorAccountId);
      };
      if (!(await scopeAllowed()) || !(await this.guard(input, object, budget))) throw unavailable();
      const runtime = await probe(budget);
      auditedRuntime = runtime;
      this.confirmInstance(runtime);
      if (this.recoveryPending) throw unavailable();
      const check = async (scanId: string, requireCache: boolean, wasInvalidated?: () => boolean) => {
        try {
          budget.throwIfAborted();
          if (this.recoveryPending || !(await scopeAllowed()) || !(await this.guard(input, object, budget))
            || !sameRuntime(runtime, await probe(budget)) || this.recoveryPending) throw unavailable();
          budget.throwIfAborted();
          if (requireCache) {
            const current = this.allowSnapshot(object, runtime, () => cache?.lookup(object.fileId));
            if (current?.status !== 'HIT' || current.record.scanId !== scanId) throw unavailable();
          }
          if (wasInvalidated && (wasInvalidated() || this.currentInstance !== runtime.instanceId)) throw unavailable();
        } catch {
          const outcome = input.signal?.aborted ? 'REQUEST_CANCELLED' : 'GATE_REJECTED';
          this.audit(input, object, runtime, purpose, outcome, scanId, { elapsedMs: performance.now() - startedAt });
          throw unavailable();
        }
        this.audit(input, object, runtime, purpose, 'GATE_VERIFIED', scanId, { elapsedMs: performance.now() - startedAt });
      };
      let cacheReadFailed = false;
      const cached = purpose === 'download' && (() => {
        this.admission.chargeDownload(input.actorAccountId);
        if (!cache) return;
        try {
          return this.allowSnapshot(object, runtime, () => cache.lookup(object.fileId));
        } catch {
          cache.invalidate(object.fileId);
          cacheReadFailed = true;
        }
      })();
      if (cached && cached.status === 'HIT') {
        this.audit(input, object, runtime, purpose, 'CACHE_HIT', cached.record.scanId);
        return {
          check: () => check(cached.record.scanId, true), signal: budget,
          reportReadFailure: () => this.audit(input, object, runtime, purpose,
            input.signal?.aborted ? 'REQUEST_CANCELLED' : 'STORAGE_READ_FAILED', cached.record.scanId,
            { elapsedMs: performance.now() - startedAt }),
        };
      }
      ticket = this.admission.admit(input.actorAccountId, purpose);
      while (!(lease = this.admission.acquire(ticket))) await delay(30, undefined, { signal: budget });
      queueWaitMs = performance.now() - ticket.admittedAt;
      const active = AbortSignal.any([budget, lease.signal]);
      const gateTicket = cache && this.allowSnapshot(object, runtime, () => cache.begin(object.fileId));
      if (cache && !gateTicket) throw unavailable();
      const scanId = gateTicket?.scanId ?? auditScanId;
      auditScanId = scanId;
      const wasInvalidated = this.trackInvalidation(object.fileId, budget);
      if (purpose === 'download') {
        const staleReason = cached && cached.status === 'STALE' ? cached.reason : undefined;
        const event = !cache ? 'CACHE_DISABLED' : cacheReadFailed ? 'CACHE_READ_FAILED' : staleReason ? 'CACHE_STALE' : 'CACHE_MISS';
        this.audit(input, object, runtime, purpose, event, scanId, { staleReason, queueWaitMs });
      }
      const bytes = await waitFor(input.read(within(active, 15_000)), active);
      // Only this scoped lesson workflow uses the existing private attachment policy.
      if (FilePolicyService.lessonAttachment(object, bytes) !== 'SCAN_REQUIRED') throw unavailable();
      active.throwIfAborted();
      const run = (current: ScanLease): Promise<ScanResult> => {
        this.uncertain = { lease: current, instanceId: runtime.instanceId };
        dispatched = true;
        return scanner.scan({ object, signal: AbortSignal.any([budget, current.signal]),
          open: () => Promise.resolve(Readable.from([bytes])),
          verify: async signal => await this.guard(input, object, signal) ? object : null });
      };
      let result = await run(lease);
      if (result.status === 'ERROR' && result.settlement === 'SETTLED' && !budget.aborted && !lease.signal.aborted) {
        const old = lease;
        const now = await probe(budget);
        if (sameRuntime(runtime, now)) {
          // Retry within the same deadline only after confirmed settlement.
          try {
            lease = this.admission.retryTransient(old, { generation: old.generation,
              engine: 'confirmed-stopped', resourcesClosed: true });
          } catch (error) {
            if (!(error instanceof AdmissionError)) throw error;
            this.uncertain = undefined;
            released = true;
            throw error;
          }
          result = await run(lease);
        }
      }
      if (result.status === 'INFECTED') await this.quarantine(object);
      if (result.settlement === 'SETTLED') {
        this.admission.acknowledgeStop(lease, { generation: lease.generation, engine: 'confirmed-stopped', resourcesClosed: true });
        if (this.uncertain?.lease === lease) this.uncertain = undefined;
        released = true;
      }
      this.audit(input, object, runtime, purpose, result.status, scanId, { queueWaitMs, elapsedMs: performance.now() - startedAt });
      if (result.status === 'INFECTED') {
        throw new BadRequestException({ code: 'FILE_SCAN_INFECTED', message: 'The file was rejected' });
      }
      if ((result.status === 'UNSCANNABLE' || result.status === 'LIMIT_EXCEEDED') && released
        && sameObject(object, result.object) && result.runtime && sameRuntime(runtime, result.runtime)) {
        this.invalidate(object.fileId);
        if (purpose === 'upload') {
          const [pending] = await waitFor(this.prisma.$queryRaw<Array<{ rejected: boolean }>>`
            SELECT tnm_private.learning_file_reject_pending(${object.fileId}::uuid,${object.storageKey},
              ${object.objectVersion},${object.sha256},${BigInt(object.sizeBytes)}) AS rejected`, budget);
          if (pending?.rejected !== true) throw unavailable();
        }
        throw new BadRequestException({
          code: result.status === 'UNSCANNABLE' ? 'FILE_SCAN_UNSCANNABLE' : 'FILE_SCAN_LIMIT_EXCEEDED',
          message: 'The scanner could not fully inspect this file',
        });
      }
      if (result.status !== 'CLEAN' || !released || !sameObject(object, result.object)
        || !result.runtime || !sameRuntime(runtime, result.runtime)) {
        // Do not publish a result from the interrupted engine instance.
        this.invalidate(object.fileId);
        throw unavailable();
      }
      // VerifiedScanner just checked both the object guard and loaded scanner
      // instance after scanning these bytes. Delivery still calls check after I/O.
      budget.throwIfAborted();
      const uncached = () => ({ signal: budget, ...(purpose === 'download' && { bytes }), check: () => check(scanId, false, wasInvalidated) });
      if (!cache || !gateTicket) return uncached();
      let record: ReturnType<CleanScanCache['record']>;
      try {
        record = this.allowSnapshot(object, runtime, () => cache.record(gateTicket, result, Date.now()));
      } catch {
        // Discard a partially published record. The request's attested proof
        // can survive a storage exception only while its local fence survives.
        cache.invalidate(object.fileId);
        this.audit(input, object, runtime, purpose, 'CACHE_WRITE_FAILED', scanId);
        return uncached();
      }
      if (!record) throw unavailable();
      if (purpose === 'upload') return { check: () => check(record.scanId, false, wasInvalidated), signal: budget };
      return { check: () => check(record.scanId, true), signal: budget, bytes };
    } catch (error) {
      const outcome = input.signal?.aborted ? 'REQUEST_CANCELLED' : budget.aborted ? 'REQUEST_TIMEOUT'
        : error instanceof AdmissionError ? 'ADMISSION_REJECTED' : 'GATE_REJECTED';
      this.audit(input, object, auditedRuntime, purpose, outcome, auditScanId, { queueWaitMs, elapsedMs: performance.now() - startedAt });
      if (error instanceof HttpException) throw error;
      if (error instanceof AdmissionError) throw new HttpException({ code: 'FILE_SCAN_CAPACITY', message: error.message }, error.status);
      throw unavailable();
    } finally {
      if (ticket && !released) {
        if (lease && dispatched && this.uncertain?.lease === lease) this.recoveryPending = true;
        this.admission.cancel(ticket);
        if (lease && !dispatched) this.admission.acknowledgeStop(lease, { generation: lease.generation, engine: 'never-dispatched', resourcesClosed: true });
      }
    }
  }

  private audit(input: LearningScanInput, object: ScanObject, runtime: ScannerRuntime | undefined, purpose: string, result: string, scanId: string,
    timing: { staleReason?: string; queueWaitMs?: number; elapsedMs?: number } = {}) {
    this.logger.log(JSON.stringify({ actorAccountId: input.actorAccountId, lessonId: input.lessonId, fileId: object.fileId,
      sha256: object.sha256, objectVersion: object.objectVersion, sizeBytes: object.sizeBytes, policyRevision: object.policyRevision,
      environment: runtime?.environment, mode: runtime?.mode, signatureProfile: runtime?.signatureProfile,
      manifestSha256: runtime?.manifestSha256, generation: runtime?.generation, instanceId: runtime?.instanceId,
      engineVersion: runtime?.engineVersion, purpose, result, scanId, waitingScans: this.admission.waitingCount, ...timing }));
  }
}
