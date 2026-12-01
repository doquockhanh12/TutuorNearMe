import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdmissionError, LiteScanAdmission, type ScanLease } from './admission/lite-scan-admission.js';
import { CleanScanCache, type FileScanSnapshot } from './cache/clean-scan-cache.js';
import { clamavSocket, liteAttestation } from './clamav-attestation.js';
import { FilePolicyService, learningFileMaxBytes, type ValidationAttestation } from './policy/file-policy.js';
import { learningFixtureFormats, validateLearningFixture } from './policy/fixture-learning-document.js';
import { ClamdInstreamScanner } from './scanner/clamd-instream.js';
import { waitFor, within, type RuntimeProbe, type ScanObject, type ScanResult, type ScannerRuntime } from './scanner/malware-scanner.js';

export interface LearningScanInput {
  lessonId: string;
  actorAccountId: string;
  object: Omit<ScanObject, 'policyRevision'>;
  read: (signal: AbortSignal) => Promise<Buffer>;
  verify: (signal: AbortSignal) => Promise<boolean>;
}

const policyRevision = 'learning-fixture-v1';
const stageRef = 'gxplhjprdiomwdrmjwge';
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
  private readonly enabled: boolean;
  private readonly lessons: ReadonlySet<string>;
  private readonly accounts: ReadonlySet<string>;
  private readonly probe?: RuntimeProbe;
  private readonly scanner?: ClamdInstreamScanner;
  private readonly cache: CleanScanCache;
  private cacheState?: FileScanSnapshot;
  private currentInstance?: string;
  private uncertain?: { lease: ScanLease; instanceId: string };
  private recoveryPending = false;

  constructor(config: ConfigService, private readonly prisma: PrismaService) {
    this.enabled = config.get('SECURITY_LEARNING_FIXTURE_SCAN') === 'on';
    const env = config.get<string>('SECURITY_LEARNING_FIXTURE_ENV');
    if (this.enabled && (config.get('NODE_ENV') === 'production' || (env !== 'staging' && env !== 'test'))) {
      throw new Error('Candidate learning formats require a non-production fixture environment');
    }
    this.lessons = this.enabled ? configuredIds(config.get('SECURITY_LEARNING_FIXTURE_LESSONS')) : new Set();
    this.accounts = this.enabled ? configuredIds(config.get('SECURITY_LEARNING_FIXTURE_ACCOUNTS')) : new Set();
    if (this.enabled && env === 'staging') {
      const origin = new URL(config.getOrThrow<string>('SUPABASE_URL'));
      if (origin.origin !== `https://${stageRef}.supabase.co`) throw new Error('Learning fixture scanner only permits the verified Staging project');
    }
    if (this.enabled) {
      this.probe = liteAttestation(env === 'staging' ? 'staging' : 'test');
      this.scanner = ClamdInstreamScanner.unix('LITE_REAL', this.probe, clamavSocket);
    }
    this.cache = new CleanScanCache({
      read: fileId => this.cacheState?.object.fileId === fileId ? this.cacheState : undefined,
      blockObject: () => { throw new Error('Durable infection block must precede cache invalidation'); },
    }, 24 * 60 * 60 * 1000, 512, { environment: env === 'staging' ? 'staging' : 'test', internalTestScanners: false });
  }

  async scope(lessonId: string, actorAccountId: string): Promise<boolean> {
    try {
      const [row] = await this.prisma.$queryRaw<Array<{ scope: number }>>`
        SELECT tnm_private.learning_file_fixture_scope(${lessonId}::uuid,${actorAccountId}::uuid) AS scope`;
      if (row?.scope === 0 && !this.lessons.has(lessonId)) return false;
      if (row?.scope === 2) throw new ForbiddenException('Lesson material access denied');
      // Resolve the business route before checking scanner configuration. A
      // valid Tutor download must commit its edit lock even if scanning fails.
      if (row?.scope !== 1) throw unavailable();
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
    this.cache.invalidate(object.fileId);
    const [result] = await this.prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT tnm_private.learning_file_block(${object.fileId}::uuid,${object.storageKey},${object.objectVersion},${object.sha256},${BigInt(object.sizeBytes)}) AS blocked`;
    if (result?.blocked !== true) throw unavailable();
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

  private async gate(input: LearningScanInput, purpose: 'upload' | 'download') {
    const { probe, scanner } = this;
    const budget = AbortSignal.timeout(5000);
    const object = Object.freeze({ ...input.object, policyRevision });
    let ticket: ReturnType<LiteScanAdmission['admit']> | undefined;
    let lease: ScanLease | undefined;
    let released = false;
    let dispatched = false;
    try {
      if (!this.enabled || !probe || !scanner || !this.lessons.has(input.lessonId) || !this.accounts.has(input.actorAccountId)
        || !id.test(object.fileId) || !Number.isSafeInteger(object.sizeBytes) || object.sizeBytes < 1
        || object.sizeBytes > learningFileMaxBytes || !/^[a-f0-9]{64}$/u.test(object.sha256)
        || !(await this.guard(input, object, budget))) throw unavailable();
      const runtime = await probe(budget);
      this.confirmInstance(runtime);
      if (this.recoveryPending) throw unavailable();
      const check = async (scanId?: string) => {
        try {
          budget.throwIfAborted();
          if (this.recoveryPending || !(await this.guard(input, object, budget))
            || !sameRuntime(runtime, await probe(budget)) || this.recoveryPending) throw unavailable();
          budget.throwIfAborted();
          if (scanId) {
            const current = this.allowSnapshot(object, runtime, () => this.cache.lookup(object.fileId));
            if (current.status !== 'HIT' || current.record.scanId !== scanId) throw unavailable();
          }
        } catch { throw unavailable(); }
      };
      const cached = purpose === 'download' && (() => {
        this.admission.chargeDownload(input.actorAccountId);
        return this.allowSnapshot(object, runtime, () => this.cache.lookup(object.fileId));
      })();
      if (cached && cached.status === 'HIT') {
        this.audit(input, object, runtime, purpose, 'CACHE_HIT', cached.record.scanId);
        return { check: () => check(cached.record.scanId), signal: budget };
      }
      ticket = this.admission.admit(input.actorAccountId, purpose);
      while (!(lease = this.admission.acquire(ticket))) await delay(30, undefined, { signal: budget });
      const active = AbortSignal.any([budget, lease.signal]);
      const gateTicket = this.allowSnapshot(object, runtime, () => this.cache.begin(object.fileId));
      if (!gateTicket) throw unavailable();
      if (purpose === 'download') this.audit(input, object, runtime, purpose, 'CACHE_MISS', gateTicket.scanId);
      const bytes = await waitFor(input.read(within(active, 15_000)), active);
      if (bytes.length !== object.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== object.sha256) throw unavailable();
      const detected = await waitFor(validateLearningFixture(bytes, active), active);
      active.throwIfAborted();
      const policy = new FilePolicyService(policyRevision, [{ purpose: 'fixture', workflow: 'LEARNING_ORIGINAL',
        maxBytes: learningFileMaxBytes, entries: learningFixtureFormats.map(entry => ({ ...entry, policy: 'SCAN_REQUIRED',
          validate: (version): Promise<ValidationAttestation | null> => Promise.resolve(detected ? { ...version, ...detected,
            purpose: 'fixture', policyRevision, validatorRevision: 'v1', magicAndMimeVerified: true, structureVerified: true } : null) })) }],
      () => Promise.resolve(detected));
      const decision = await policy.decide('fixture', object, active);
      active.throwIfAborted();
      if (decision.policy !== 'SCAN_REQUIRED') {
        throw new BadRequestException({ code: 'FILE_POLICY_REJECTED', message: 'File does not meet the supported document policy' });
      }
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
      this.audit(input, object, runtime, purpose, result.status, gateTicket.scanId);
      if (result.status === 'INFECTED') {
        throw new BadRequestException({ code: 'FILE_SCAN_INFECTED', message: 'The file was rejected' });
      }
      if (result.status !== 'CLEAN' || !result.runtime || !released || !sameRuntime(runtime, result.runtime)) {
        // Do not publish a result from the interrupted engine instance.
        this.cache.invalidate(object.fileId);
        throw unavailable();
      }
      // VerifiedScanner just checked both the object guard and loaded scanner
      // instance after scanning these bytes. Delivery still calls check after I/O.
      budget.throwIfAborted();
      const record = this.allowSnapshot(object, runtime, () => this.cache.record(gateTicket, result, Date.now()));
      if (purpose === 'upload') return { check: () => check(), signal: budget };
      if (!record) throw unavailable();
      return { check: () => check(record.scanId), signal: budget, bytes };
    } catch (error) {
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

  private audit(input: LearningScanInput, object: ScanObject, runtime: ScannerRuntime, purpose: string, result: string, scanId: string) {
    this.logger.log(JSON.stringify({ actorAccountId: input.actorAccountId, lessonId: input.lessonId, fileId: object.fileId,
      sha256: object.sha256, objectVersion: object.objectVersion, sizeBytes: object.sizeBytes, policyRevision: object.policyRevision,
      environment: runtime.environment, mode: runtime.mode, signatureProfile: runtime.signatureProfile,
      manifestSha256: runtime.manifestSha256, generation: runtime.generation, instanceId: runtime.instanceId,
      engineVersion: runtime.engineVersion, purpose, result, scanId }));
  }
}
