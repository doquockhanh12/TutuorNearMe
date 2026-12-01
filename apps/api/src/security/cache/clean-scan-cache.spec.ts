import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanObject, ScanResult, ScannerRuntime } from '../scanner/malware-scanner.js';
import { CleanScanCache, type CacheAuthority, type FileScanSnapshot } from './clean-scan-cache.js';

const domain = { environment: 'test', internalTestScanners: false } as const;
const runtime: ScannerRuntime = { ready: true, mode: 'LITE_REAL', environment: 'test', engineVersion: '1',
  signatureProfile: 'lite', manifestSha256: 'a'.repeat(64), generation: 'gen1', instanceId: 'process1' };

function fixture(capacity = 4) {
  const state = new Map<string, FileScanSnapshot>();
  for (const fileId of ['a', 'b', 'c']) {
    state.set(fileId, { revision: 'r1', eligible: true, runtime: { ...runtime }, object: {
      fileId, storageKey: 'key/' + fileId, objectVersion: 'v1', sizeBytes: 4, sha256: '1'.repeat(64), policyRevision: 'p1',
    } });
  }
  const authority: CacheAuthority = {
    read: id => state.get(id),
    blockObject: object => {
      const current = state.get(object.fileId)!;
      state.set(object.fileId, { ...current, eligible: false, revision: current.revision + '-blocked' });
    },
  };
  const cache = new CleanScanCache(authority, 1_000, capacity, domain);
  function clean(id: string): ScanResult {
    const s = state.get(id)!;
    return { status: 'CLEAN', settlement: 'SETTLED', object: { ...s.object }, runtime: { ...s.runtime } };
  }
  const seed = (id: string) => cache.record(cache.begin(id)!, clean(id), Date.now());
  return { state, authority, cache, clean, seed };
}

describe('verified per-file clean scan cache', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('requires a finite configured TTL and capacity and checks fixed expiry on every hit', () => {
    const f = fixture();
    for (const ttl of [Infinity, 0, NaN]) expect(() => new CleanScanCache(f.authority, ttl, 2, domain)).toThrow();
    expect(() => new CleanScanCache(f.authority, 10, 0, domain)).toThrow();
    expect(f.cache.lookup('a').status).toBe('MISS');
    const r = f.seed('a')!;
    expect(r.expiresAt).toBe(r.scannedAt + 1_000);
    vi.advanceTimersByTime(999);
    expect(f.cache.lookup('a')).toEqual({ status: 'HIT', record: r });
    vi.advanceTimersByTime(1);
    expect(f.cache.lookup('a')).toEqual({ status: 'STALE', reason: 'TTL_EXPIRED' });
    expect(f.cache.lookup('b')).toEqual({ status: 'MISS' });
    vi.advanceTimersByTime(59_999);
    expect(f.cache.lookup('a')).toEqual({ status: 'STALE', reason: 'TTL_EXPIRED' });
    vi.advanceTimersByTime(1);
    expect(f.cache.lookup('a').status).toBe('MISS');
    expect(vi.getTimerCount()).toBe(0);
  });

  const objectChanges: Partial<ScanObject>[] = [
    { fileId: 'other' }, { storageKey: 'different' }, { objectVersion: 'v2' }, { sha256: '2'.repeat(64) },
    { sizeBytes: 5 }, { policyRevision: 'p2' },
  ];
  const runtimeChanges: Partial<ScannerRuntime>[] = [
    { mode: 'FULL' }, { environment: 'development' }, { signatureProfile: 'full' }, { generation: 'gen2' },
    { manifestSha256: 'c'.repeat(64) }, { engineVersion: '2' }, { instanceId: 'process2' }, { ready: false },
  ];
  it('binds every file and runtime identity field, eligibility and authority revision', () => {
    for (const change of [...objectChanges.map(object => ({ object })), ...runtimeChanges.map(run => ({ runtime: run })),
      { revision: 'r2' }, { eligible: false }]) {
      const f = fixture();
      f.seed('a');
      const s = f.state.get('a')!;
      if ('object' in change) s.object = { ...s.object, ...change.object };
      else if ('runtime' in change) s.runtime = { ...s.runtime, ...change.runtime };
      else Object.assign(s, change);
      const status = s.object.fileId !== 'a' || s.runtime.environment !== domain.environment || !s.runtime.ready || !s.eligible
        ? 'UNAVAILABLE' : 'STALE';
      expect(f.cache.lookup('a').status).toBe(status);
    }
  });

  it('fences an old pending scan after an eligible version changes and clears STALE with a new exact proof', () => {
    const f = fixture();
    f.seed('a');
    const pending = f.cache.begin('a')!;
    const oldProof = f.clean('a');
    const state = f.state.get('a')!;
    state.object = { ...state.object, objectVersion: 'v2' };
    expect(f.cache.lookup('a')).toEqual({ status: 'STALE', reason: 'OBJECT_VERSION_CHANGED' });
    expect(f.cache.record(pending, oldProof, Date.now())).toBeUndefined();
    expect(f.cache.lookup('a')).toEqual({ status: 'STALE', reason: 'OBJECT_VERSION_CHANGED' });
    const replacement = f.seed('a')!;
    expect(f.cache.lookup('a')).toEqual({ status: 'HIT', record: replacement });
  });

  it('requires current exact CLEAN/SETTLED proof and known authority before recording', () => {
    const f = fixture();
    const mismatches: Partial<ScanResult>[] = [
      { status: 'ERROR' }, { status: 'TIMEOUT' }, { status: 'UNSCANNABLE' }, { settlement: 'UNCERTAIN' },
      { object: undefined }, { runtime: undefined }, { object: f.clean('b').object }, { runtime: { ...runtime, generation: 'old' } },
    ];
    for (const change of mismatches) {
      expect(f.cache.record(f.cache.begin('a')!, { ...f.clean('a'), ...change }, Date.now())).toBeUndefined();
    }
    const old = f.cache.begin('a')!;
    const proof = f.clean('a');
    f.state.get('a')!.revision = 'r2';
    expect(f.cache.record(old, proof, Date.now())).toBeUndefined();
    const pending = f.cache.begin('a')!;
    f.authority.read = () => { throw new Error('authority unavailable'); };
    expect(f.cache.lookup('a')).toEqual({ status: 'UNAVAILABLE' });
    expect(f.cache.record(pending, proof, Date.now())).toBeUndefined();
  });

  it('independently scans equal bytes across files and fences only the invalidated file', () => {
    const f = fixture();
    const first = f.cache.begin('a')!;
    const second = f.cache.begin('a')!;
    const other = f.cache.begin('b')!;
    expect(first.scanId).not.toBe(second.scanId);
    f.cache.invalidate('a');
    expect(f.cache.record(second, f.clean('a'), Date.now())).toBeUndefined();
    expect(f.cache.record(first, f.clean('a'), Date.now())).toBeUndefined();
    expect(f.cache.record(other, f.clean('b'), Date.now())?.scanId).toBe(other.scanId);
    expect(f.cache.lookup('a').status).toBe('MISS');
    expect(f.cache.lookup('b').status).toBe('HIT');
  });

  it('drops the previous positive on a transient scan failure and permits a fresh scan', () => {
    const f = fixture();
    f.seed('a');
    const older = f.cache.begin('a')!;
    const failed = f.cache.begin('a')!;
    f.cache.record(failed, { status: 'TIMEOUT', settlement: 'UNCERTAIN' }, Date.now());
    expect(f.cache.lookup('a').status).toBe('MISS');
    expect(f.cache.record(older, f.clean('a'), Date.now())).toBeUndefined();
    expect(f.seed('a')).toBeDefined();
  });

  it('revokes a result in flight and prevents a late CLEAN after concurrent INFECTED', () => {
    const f = fixture();
    const older = f.cache.begin('a')!;
    const infected = f.cache.begin('a')!;
    f.seed('a');
    f.cache.record(infected, { status: 'INFECTED', settlement: 'SETTLED' }, Date.now());
    expect(f.cache.lookup('a').status).toBe('UNAVAILABLE');
    expect(f.cache.record(older, f.clean('a'), Date.now())).toBeUndefined();
    expect(f.cache.begin('a')).toBeUndefined();
    const other = f.cache.begin('b')!;
    f.cache.revoke(f.state.get('b')!.object);
    expect(f.cache.record(other, f.clean('b'), Date.now())).toBeUndefined();
  });

  it('keeps a replacement independent of an old incident and closes on an unconfirmed block', () => {
    const f = fixture();
    const old = f.cache.begin('a')!;
    const s = f.state.get('a')!;
    s.object = { ...s.object, objectVersion: 'v2' };
    f.seed('a');
    f.cache.record(old, { status: 'INFECTED', settlement: 'SETTLED' }, Date.now());
    expect(f.cache.lookup('a').status).toBe('HIT');
    f.authority.blockObject = () => {};
    expect(() => f.cache.revoke(s.object)).toThrow('block was not confirmed');
    expect(f.cache.lookup('b').status).toBe('UNAVAILABLE');
  });

  it('isolates test-only verdicts and rejects tickets issued by another cache instance', () => {
    const f = fixture();
    f.state.get('a')!.runtime = { ...runtime, mode: 'TEST_SIGNATURES' };
    const isolated = new CleanScanCache(f.authority, 1_000, 2, { environment: 'test', internalTestScanners: true });
    const token = isolated.begin('a')!;
    expect(f.cache.record(token, f.clean('a'), Date.now())).toBeUndefined();
    expect(isolated.record(token, f.clean('a'), Date.now())).toBeDefined();
    expect(f.cache.lookup('a').status).toBe('UNAVAILABLE');
    expect(() => new CleanScanCache(f.authority, 1_000, 2, { environment: 'production', internalTestScanners: true })).toThrow();
  });

  it('bounds cached files and invalidates evicted or expired in-flight fences', () => {
    const f = fixture(1);
    const stale = f.cache.begin('a')!;
    f.seed('b');
    expect(f.cache.record(stale, f.clean('a'), Date.now())).toBeUndefined();
    expect(f.cache.lookup('b').status).toBe('HIT');
    const idle = f.cache.begin('c')!;
    vi.advanceTimersByTime(60_000);
    expect(f.cache.record(idle, f.clean('c'), Date.now())).toBeUndefined();
  });

  it('counts a stale marker against the existing file capacity', () => {
    const f = fixture(1);
    f.seed('a');
    vi.advanceTimersByTime(1_000);
    expect(f.cache.lookup('a')).toEqual({ status: 'STALE', reason: 'TTL_EXPIRED' });
    const current = f.seed('b')!;
    expect(f.cache.lookup('a')).toEqual({ status: 'MISS' });
    expect(f.cache.lookup('b')).toEqual({ status: 'HIT', record: current });
  });

  it('identifies the changed authoritative metadata without exposing original values or extending retention', () => {
    const cases: Array<[Partial<ScanObject>, Partial<ScannerRuntime>, string, string]> = [
      [{storageKey:'other'}, {}, 'r1', 'STORAGE_KEY_CHANGED'], [{objectVersion:'v2'}, {}, 'r2', 'OBJECT_VERSION_CHANGED'],
      [{sha256:'a'.repeat(64)}, {}, 'r1', 'HASH_CHANGED'], [{sizeBytes:12}, {}, 'r1', 'SIZE_CHANGED'],
      [{policyRevision:'p2'}, {}, 'r1', 'POLICY_CHANGED'], [{}, {generation:'gen2'}, 'r1', 'SCANNER_GENERATION_CHANGED'],
      [{}, {manifestSha256:'c'.repeat(64)}, 'r1', 'SCANNER_GENERATION_CHANGED'],
      [{}, {mode:'FULL'}, 'r1', 'SCANNER_CONTEXT_CHANGED'], [{}, {signatureProfile:'full'}, 'r1', 'SCANNER_CONTEXT_CHANGED'],
      [{}, {engineVersion:'2'}, 'r1', 'SCANNER_CONTEXT_CHANGED'], [{}, {instanceId:'next'}, 'r1', 'SCANNER_CONTEXT_CHANGED'],
      [{}, {}, 'r2', 'AUTHORITY_REVISION_CHANGED'],
    ];
    for (const [object,scanner,revision,reason] of cases) {
      const f=fixture(), s=f.state.get('a')!;
      f.seed('a');
      Object.assign(s,{object:{...s.object,...object},runtime:{...s.runtime,...scanner},revision});
      expect(f.cache.lookup('a')).toEqual({status:'STALE',reason});
      vi.advanceTimersByTime(59_999);
      s.revision+='-again';
      expect(f.cache.lookup('a')).toEqual({status:'STALE',reason});
      vi.advanceTimersByTime(1);
      expect(f.cache.lookup('a')).toEqual({status:'MISS'});
    }
  });

  it('reports backwards wall-clock movement without releasing CLEAN', () => {
    const f=fixture();
    const r=f.seed('a')!;
    vi.setSystemTime(r.scannedAt - 1000);
    expect(f.cache.lookup('a')).toEqual({status:'STALE',reason:'CLOCK_ROLLBACK'});
  });
});
