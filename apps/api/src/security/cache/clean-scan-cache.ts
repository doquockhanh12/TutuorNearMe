import { randomUUID } from 'node:crypto';
import type { ScanObject, ScanResult, ScannerRuntime } from '../scanner/malware-scanner.js';

export interface FileScanSnapshot {
  object: ScanObject;
  runtime: ScannerRuntime;
  eligible: boolean;
  // A trusted authority must change this revision on invalidation or revocation,
  // even when the file still has identical bytes. Revisions may never be reused.
  revision: string;
}

export interface CacheAuthority {
  // Synchronous snapshots and fences share one coordinator. A DB/distributed
  // integration must provide equivalent atomic checks before releasing bytes.
  read(fileId: string): FileScanSnapshot | undefined;
  blockObject(object: ScanObject, reason: 'infected' | 'revoked'): void;
}

export type CleanScanRecord = Readonly<{
  scanId: string;
  scannedAt: number;
  expiresAt: number;
}>;

type FileSlot = { key: string; retainUntil: number; clean?: CleanScanRecord; expiresMonotonic?: number };
export type CacheLookup = { status: 'HIT'; record: CleanScanRecord } | { status: 'MISS' | 'UNAVAILABLE' };
export type CacheScanTicket = Readonly<{ scanId: string }>;
export type CacheDomain = Readonly<{ environment: ScannerRuntime['environment']; internalTestScanners: boolean }>;

function objectKey(o: ScanObject) {
  return JSON.stringify([o.fileId, o.storageKey, o.objectVersion, o.sha256, o.sizeBytes]);
}

function key(s: FileScanSnapshot, domain: CacheDomain): string | undefined {
  const r = s.runtime;
  const o = s.object;
  const fields = [s.revision, o.fileId, o.storageKey, o.objectVersion, o.policyRevision, r.engineVersion,
    r.signatureProfile, r.generation, r.instanceId];
  if (!s.eligible || !r.ready || fields.some(value => typeof value !== 'string' || !value || value.length > 4096)
    || !/^[a-f0-9]{64}$/u.test(o.sha256) || !Number.isSafeInteger(o.sizeBytes) || o.sizeBytes < 1
    || !/^[a-f0-9]{64}$/u.test(r.manifestSha256)
    || r.environment !== domain.environment
    || !['LITE_REAL', 'FULL', 'MOCK', 'TEST_SIGNATURES'].includes(r.mode)
    || ((r.mode === 'MOCK' || r.mode === 'TEST_SIGNATURES') && !domain.internalTestScanners)) return;
  return JSON.stringify([objectKey(o), o.policyRevision, s.revision, r.environment, r.mode,
    r.engineVersion, r.signatureProfile, r.manifestSha256, r.generation, r.instanceId]);
}

// A ticket is consumed once. The cache stores no list of concurrent scans.
// Evicting the slot invalidates every outstanding ticket for that file.
class PendingScan implements CacheScanTicket {
  readonly scanId = randomUUID();
  #state?: { owner: object; object: Readonly<ScanObject>; mode: ScannerRuntime['mode']; startedAt: number;
    deadline: number; slot: FileSlot };

  constructor(owner: object, object: ScanObject, mode: ScannerRuntime['mode'], slot: FileSlot) {
    this.#state = { owner, object: Object.freeze({ ...object }), mode, startedAt: Date.now(),
      deadline: performance.now() + 60_000, slot };
    Object.freeze(this);
  }

  consume(owner: object) {
    if (this.#state?.owner !== owner) return;
    const state = this.#state;
    this.#state = undefined;
    return state;
  }
}

export class CleanScanCache {
  private readonly slots = new Map<string, FileSlot>();
  readonly #ticketOwner = {};
  private closed = false;
  private readonly domain: CacheDomain;
  private sweep?: ReturnType<typeof setTimeout>;

  constructor(private readonly authority: CacheAuthority, private readonly ttlMs: number, private readonly capacity: number,
    domain: CacheDomain) {
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || !Number.isSafeInteger(Date.now() + ttlMs)
      || !Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Finite positive cache TTL and capacity required');
    if (!['development', 'test', 'staging', 'production'].includes(domain.environment)
      || (domain.internalTestScanners && domain.environment !== 'test' && domain.environment !== 'development')) {
      throw new RangeError('Invalid cache environment for scanner modes');
    }
    this.domain = Object.freeze({ ...domain });
  }

  lookup(fileId: string): CacheLookup {
    const snapshot = this.current(fileId);
    const slot = this.slots.get(fileId);
    if (!slot || !snapshot || slot.key !== snapshot.key) {
      this.invalidate(fileId);
      return { status: snapshot ? 'MISS' : 'UNAVAILABLE' };
    }
    const record = slot.clean;
    const now = Date.now();
    if (!record || now < record.scannedAt || now >= record.expiresAt || performance.now() >= slot.expiresMonotonic!) {
      if (record) this.invalidate(fileId);
      return { status: 'MISS' };
    }
    return { status: 'HIT', record };
  }

  begin(fileId: string): CacheScanTicket | undefined {
    const snapshot = this.current(fileId);
    if (!snapshot) {
      this.invalidate(fileId);
      return;
    }
    let slot = this.slots.get(fileId);
    if (!slot || slot.key !== snapshot.key) {
      this.invalidate(fileId);
      if (this.slots.size >= this.capacity) {
        const oldest = this.slots.keys().next();
        if (!oldest.done) this.invalidate(oldest.value);
      }
      slot = { key: snapshot.key, retainUntil: 0 };
      this.slots.set(fileId, slot);
    }
    slot.retainUntil = Math.max(slot.retainUntil, performance.now() + 60_000);
    this.scheduleSweep();
    return new PendingScan(this.#ticketOwner, snapshot.state.object, snapshot.state.runtime.mode, slot);
  }

  // scannedAt is a trusted scanner completion timestamp, never client input.
  record(ticket: CacheScanTicket, result: ScanResult, scannedAt: number): CleanScanRecord | undefined {
    const pending = ticket instanceof PendingScan && ticket.consume(this.#ticketOwner);
    if (!pending) return;
    if (result.status === 'INFECTED') {
      this.block(pending.object, 'infected', pending.mode);
      return;
    }
    const { fileId } = pending.object;
    const snapshot = this.current(fileId);
    if (this.slots.get(fileId) !== pending.slot) return;
    // A failed current scan drops its previous positive and outstanding fences.
    // The next eligible request may independently scan again.
    if (!snapshot || pending.slot.key !== snapshot.key || performance.now() >= pending.deadline
      || result.status !== 'CLEAN' || result.settlement !== 'SETTLED' || !result.object || !result.runtime) {
      this.invalidate(fileId);
      return;
    }
    const verified = key({ ...snapshot.state, object: result.object, runtime: result.runtime }, this.domain);
    const now = Date.now();
    const expiresAt = scannedAt + this.ttlMs;
    if (verified !== snapshot.key || !Number.isSafeInteger(scannedAt) || !Number.isSafeInteger(expiresAt)
      || scannedAt < pending.startedAt || scannedAt > now || expiresAt <= now) return;
    // Independent scans may finish out of order. Older results cannot replace
    // newer observations or extend an existing observation's lifetime.
    if (pending.slot.clean && pending.slot.clean.scannedAt > scannedAt) return;
    const record = Object.freeze({ scanId: ticket.scanId, scannedAt, expiresAt });
    pending.slot.clean = record;
    pending.slot.expiresMonotonic = performance.now() + (expiresAt - now);
    this.scheduleSweep();
    return record;
  }

  invalidate(fileId: string) {
    this.slots.delete(fileId);
  }

  // A single timer bounds retention even when nobody looks up the file again.
  // Pending ticket fences need at most the overall scan job budget of 60 seconds.
  private scheduleSweep() {
    clearTimeout(this.sweep);
    const now = performance.now();
    let next = Infinity;
    for (const [id, slot] of this.slots) {
      if (slot.expiresMonotonic !== undefined && slot.expiresMonotonic <= now) {
        delete slot.clean;
        delete slot.expiresMonotonic;
      }
      if (!slot.clean && slot.retainUntil <= now) this.invalidate(id);
      else next = Math.min(next, slot.expiresMonotonic ?? slot.retainUntil);
    }
    if (Number.isFinite(next)) {
      this.sweep = setTimeout(() => this.scheduleSweep(), Math.min(2_147_483_647, Math.max(1, Math.ceil(next - now))));
      this.sweep.unref();
    }
  }

  revoke(object: ScanObject) {
    this.block(object, 'revoked');
  }

  private current(fileId: string) {
    if (this.closed) return;
    try {
      const state = this.authority.read(fileId);
      if (!state || state.object.fileId !== fileId) return;
      const identity = key(state, this.domain);
      return identity ? { state, key: identity } : undefined;
    } catch {
      return;
    }
  }

  private block(object: ScanObject, reason: 'infected' | 'revoked', mode?: ScannerRuntime['mode']) {
    // Invalidate even if a newer scan of these bytes completed first. Scope the
    // negative decision to exact object identity; a replacement file is separate.
    try {
      const before = this.authority.read(object.fileId);
      if (!before) throw new Error('Object block authority is unavailable');
      if (before.runtime.environment !== this.domain.environment || objectKey(before.object) !== objectKey(object)) return;
      if (mode && before.runtime.mode !== mode && (['MOCK', 'TEST_SIGNATURES'].includes(mode)
        || ['MOCK', 'TEST_SIGNATURES'].includes(before.runtime.mode))) return;
      const previousRevision = before.revision;
      const wasEligible = before.eligible;
      this.invalidate(object.fileId);
      this.authority.blockObject(object, reason);
      const after = this.authority.read(object.fileId);
      if (!after || (objectKey(after.object) === objectKey(object)
        && (after.eligible || (wasEligible && after.revision === previousRevision)))) {
        throw new Error('Object block was not confirmed');
      }
    } catch (error) {
      this.closed = true;
      this.slots.clear();
      throw error;
    }
  }
}
