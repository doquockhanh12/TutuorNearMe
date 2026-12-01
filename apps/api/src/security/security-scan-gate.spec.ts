import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CleanScanCache } from './cache/clean-scan-cache.js';
import { SecurityScanGateService, type LearningScanInput } from './security-scan-gate.service.js';

const fixture = vi.hoisted(() => ({ probe: vi.fn(), scan: vi.fn() }));
vi.mock('./clamav-attestation.js', () => ({ clamavSocket: '/fixture/clamd.sock', liteAttestation: () => fixture.probe }));
vi.mock('./scanner/clamd-instream.js', () => ({ ClamdInstreamScanner: { unix: () => ({ scan: fixture.scan }) } }));

const lesson = '30de9cb9-3c28-4125-ad74-26279eeec320';
const owner = '38330d1e-1093-4fdc-a446-fa92a4effb52';
const file = '3138266c-55db-4e25-9f7d-f23ea2988d50';
const bytes = Buffer.from('fixture bytes for orchestration tests');
const runtime = { ready: true, mode: 'LITE_REAL', environment: 'test', engineVersion: '1.4.7',
  signatureProfile: 'LITE_DAILY_BYTECODE', generation: 'generation-a', manifestSha256: 'a'.repeat(64), instanceId: 'instance-a' };

function setup(marker = 1, flag = true, overrides: Record<string, string> = {}, storageOrigin = 'https://gxplhjprdiomwdrmjwge.supabase.co') {
  let blocked = false;
  const rejectPending = vi.fn((..._args: unknown[]) => true);
  const $queryRaw = vi.fn((strings: TemplateStringsArray, ...args: unknown[]) => {
    const query = strings.join('');
    if (query.includes('learning_file_workflow_scope')) return Promise.resolve([{
      scope: marker, releaseEnvironment: marker === 3 ? 'staging' : null, storageOrigin: marker === 3 ? storageOrigin : null,
    }]);
    if (query.includes('learning_file_is_blocked')) return Promise.resolve([{ blocked }]);
    if (query.includes('learning_file_block(')) { blocked = true; return Promise.resolve([{ blocked }]); }
    if (query.includes('learning_file_reject_pending(')) return Promise.resolve([{ rejected: rejectPending(...args) }]);
    throw new Error('Unexpected SQL');
  });
  const config = new ConfigService({ ...(flag ? { SECURITY_LEARNING_FIXTURE_SCAN: 'on', SECURITY_LEARNING_FIXTURE_ENV: 'test',
    SECURITY_LEARNING_FIXTURE_LESSONS: lesson, SECURITY_LEARNING_FIXTURE_ACCOUNTS: owner } : {}), ...overrides });
  const expected: LearningScanInput = { lessonId: lesson, actorAccountId: owner, object: { fileId: file,
    storageKey: `${lesson}/${file}`, objectVersion: '["object","revision"]', sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') }, read: vi.fn().mockResolvedValue(bytes), verify: vi.fn().mockResolvedValue(true) };
  const make = () => new SecurityScanGateService(config, { $queryRaw } as unknown as PrismaService);
  return { make, expected, $queryRaw, rejectPending };
}

describe('Security V1 fixture gate orchestration', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fixture.probe.mockResolvedValue(runtime);
    fixture.scan.mockImplementation(async ({ object, verify, open, signal }) => {
      expect(await verify(signal)).toEqual(object);
      const source = await open(signal);
      const chunks: Buffer[] = [];
      for await (const chunk of source) chunks.push(chunk);
      expect(Buffer.concat(chunks)).toEqual(bytes);
      return { status: 'CLEAN', settlement: 'SETTLED', runtime, object };
    });
  });

  it('a marked lesson never falls back when the process lacks fixture config', async () => {
    const { make, expected } = setup(1, false);
    const disabled = make();
    await expect(disabled.scope(lesson, owner)).resolves.toBe(true);
    await expect(disabled.download(expected)).rejects.toMatchObject({ status: 503 });
    await expect(setup(2, false).make().scope(lesson, owner)).rejects.toMatchObject({ status: 403 });
    await expect(setup(0, false).make().scope(lesson, owner)).resolves.toBe(false);
    await expect(setup(0).make().scope(lesson, owner)).rejects.toMatchObject({ status: 503 });
  });

  it('scans the approved workflow without fixture IDs and refuses missing or mismatched approvals', async () => {
    const config = { SECURITY_LEARNING_APPROVED_SCAN_ENV: 'staging', SUPABASE_URL: 'https://gxplhjprdiomwdrmjwge.supabase.co' };
    const activeRuntime = { ...runtime, environment: 'staging' };
    fixture.probe.mockResolvedValue(activeRuntime);
    fixture.scan.mockImplementationOnce(async ({ object }) => ({ status: 'CLEAN', settlement: 'SETTLED', runtime: activeRuntime, object }));
    const { make, expected } = setup(3, false, config);
    const gate = make();
    await expect(gate.scope(lesson, owner)).resolves.toBe(true);
    await (await gate.download(expected)).check();
    expect(fixture.scan).toHaveBeenCalledOnce();

    const disabled = setup(3, false).make();
    await expect(disabled.scope(lesson, owner)).resolves.toBe(true);
    await expect(disabled.scope(lesson, owner, 'upload')).rejects.toMatchObject({ status: 503 });
    await expect(disabled.download(expected)).rejects.toMatchObject({ status: 503 });
    await expect(setup(0, false, config).make().scope(lesson, owner)).rejects.toMatchObject({ status: 503 });
    const mismatched = setup(3, false, config, 'https://another-project.supabase.co').make();
    await expect(mismatched.scope(lesson, owner, 'upload')).rejects.toMatchObject({ status: 503 });
    await expect(mismatched.download(expected)).rejects.toMatchObject({ status: 503 });
    await expect(setup(3).make().download(expected)).rejects.toMatchObject({ status: 503 });
    expect(fixture.scan).toHaveBeenCalledOnce();
  });

  it.each([[undefined, false], ['invalid', false], ['60', true]] as const)(
    'enables approved-workflow cache hits only with a valid TTL (TTL: %s)', async (ttl, cached) => {
      const config = { SECURITY_LEARNING_APPROVED_SCAN_ENV: 'staging', SUPABASE_URL: 'https://gxplhjprdiomwdrmjwge.supabase.co',
        ...(ttl === undefined ? {} : { SECURITY_LEARNING_SCAN_CACHE_TTL_SECONDS: ttl }) };
      const activeRuntime = { ...runtime, environment: 'staging' };
      fixture.probe.mockResolvedValue(activeRuntime);
      fixture.scan.mockImplementation(async ({ object }) => ({ status: 'CLEAN', settlement: 'SETTLED', runtime: activeRuntime, object }));
      const { make, expected } = setup(3, false, config);
      const gate = make();
      await (await gate.download(expected)).check();
      const second = await gate.download(expected);
      await second.check();
      expect(second.bytes).toBe(cached ? undefined : bytes);
      expect(fixture.scan).toHaveBeenCalledTimes(cached ? 1 : 2);
    },
  );

  it('runs a fresh scan when the initial cache read throws', async () => {
    const { make, expected } = setup();
    const gate = make();
    const lookup = vi.spyOn(CleanScanCache.prototype, 'lookup').mockImplementationOnce(() => { throw new Error('fixture read failed'); });
    const audit = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      const receipt = await gate.download(expected);
      expect(receipt.bytes).toBe(bytes);
      await receipt.check();
      expect(fixture.scan).toHaveBeenCalledOnce();
      expect(audit.mock.calls.map(([event]) => JSON.parse(String(event)).result)).toEqual(['CACHE_READ_FAILED', 'CLEAN', 'GATE_VERIFIED']);
    } finally {
      lookup.mockRestore();
      audit.mockRestore();
    }
  });

  it('audits a terminal error when scanner readiness cannot be established', async () => {
    const { make, expected } = setup();
    fixture.probe.mockRejectedValueOnce(new Error('fixture scanner unavailable'));
    const audit = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      await expect(make().download(expected)).rejects.toMatchObject({ status: 503 });
      expect(JSON.parse(String(audit.mock.calls[0]?.[0]))).toMatchObject({ result: 'GATE_REJECTED', elapsedMs: expect.any(Number) });
    } finally {
      audit.mockRestore();
    }
  });

  it('correlates a cache-hit Storage read failure with its scan ID', async () => {
    const { make, expected } = setup();
    const audit = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      const gate = make();
      await (await gate.download(expected)).check();
      const hit = await gate.download(expected);
      hit.reportReadFailure?.();
      const events = audit.mock.calls.map(([event]) => JSON.parse(String(event)));
      expect(events.at(-1)).toMatchObject({ result: 'STORAGE_READ_FAILED', scanId: events.at(-2)?.scanId });
    } finally {
      audit.mockRestore();
    }
  });

  it('cancels an active scan on HTTP disconnect and rejects the incomplete receipt', async () => {
    const { make, expected } = setup();
    const client = new AbortController();
    fixture.scan.mockImplementationOnce(async ({ signal }) => {
      client.abort();
      expect(signal.aborted).toBe(true);
      return { status: 'ERROR', settlement: 'SETTLED' };
    });
    const gate = make();
    await expect(gate.download({ ...expected, signal: client.signal })).rejects.toMatchObject({ status: 503 });
    expect(fixture.scan).toHaveBeenCalledOnce();
    expect((await gate.download(expected)).bytes).toBe(bytes);
  });

  it('audits a stale result separately when a new engine generation requires a scan', async () => {
    const { make, expected } = setup();
    const gate = make();
    const audit = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      await (await gate.download(expected)).check();
      const next = { ...runtime, generation: 'generation-b' };
      fixture.probe.mockResolvedValue(next);
      fixture.scan.mockImplementationOnce(async ({ object }) => ({ status: 'CLEAN', settlement: 'SETTLED', runtime: next, object }));
      await (await gate.download(expected)).check();
      expect(audit.mock.calls.map(([event]) => JSON.parse(String(event)).result))
        .toEqual(['CACHE_MISS', 'CLEAN', 'GATE_VERIFIED', 'CACHE_STALE', 'CLEAN', 'GATE_VERIFIED']);
      expect(audit.mock.calls.map(([event]) => JSON.parse(String(event))).find(event => event.result === 'CACHE_STALE'))
        .toMatchObject({ staleReason: 'SCANNER_GENERATION_CHANGED', waitingScans: 0, queueWaitMs: expect.any(Number) });
    } finally {
      audit.mockRestore();
    }
  });

  it('scans a cache miss once, uses a verified hit, and rechecks before delivery', async () => {
    const { make, expected } = setup();
    const gate = make();
    expect(await gate.scope(lesson, owner)).toBe(true);
    const cold = await gate.download(expected);
    expect(cold.bytes).toBe(bytes);
    await cold.check();
    const hit = await gate.download(expected);
    expect(hit.bytes).toBeUndefined();
    expect(expected.read).toHaveBeenCalledTimes(1);
    expect(fixture.scan).toHaveBeenCalledTimes(1);
    fixture.probe.mockResolvedValue({ ...runtime, generation: 'next-generation' });
    await expect(hit.check()).rejects.toMatchObject({ status: 503 });
  });

  it('delivers the current exact cold CLEAN after a cache-write exception and scans again on the next request', async () => {
    const { make, expected } = setup();
    const gate = make();
    const cacheWrite = vi.spyOn(CleanScanCache.prototype, 'record').mockImplementationOnce(() => {
      throw new Error('fixture cache storage unavailable');
    });
    const audit = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      const cold = await gate.download(expected);
      expect(cold.bytes).toBe(bytes);
      await cold.check();
      const next = await gate.download(expected);
      expect(next.bytes).toBe(bytes);
      await next.check();
      expect(fixture.scan).toHaveBeenCalledTimes(2);
      expect(audit.mock.calls.map(([event]) => JSON.parse(String(event)).result))
        .toEqual(['CACHE_MISS', 'CLEAN', 'CACHE_WRITE_FAILED', 'GATE_VERIFIED', 'CACHE_MISS', 'CLEAN', 'GATE_VERIFIED']);
    } finally {
      audit.mockRestore();
      cacheWrite.mockRestore();
    }
  });

  it.each(['download', 'upload'] as const)('fails closed when the cache explicitly rejects a %s receipt', async purpose => {
    const { make, expected } = setup();
    const cacheWrite = vi.spyOn(CleanScanCache.prototype, 'record').mockReturnValueOnce(undefined);
    try {
      await expect(make()[purpose](expected)).rejects.toMatchObject({ status: 503 });
      expect(cacheWrite).toHaveBeenCalledOnce();
    } finally {
      cacheWrite.mockRestore();
    }
  });

  it.each(['authorization', 'generation', 'infection'] as const)(
    'rejects the uncached receipt when %s changes before delivery', async condition => {
      const { make, expected } = setup();
      const gate = make();
      const cacheWrite = vi.spyOn(CleanScanCache.prototype, 'record').mockImplementationOnce(() => {
        throw new Error('fixture cache storage unavailable');
      });
      try {
        const receipt = await gate.download(expected);
        if (condition === 'authorization') vi.mocked(expected.verify).mockResolvedValue(false);
        if (condition === 'generation') fixture.probe.mockResolvedValue({ ...runtime, generation: 'generation-b' });
        if (condition === 'infection') {
          fixture.scan.mockResolvedValueOnce({ status: 'INFECTED', settlement: 'SETTLED' });
          await expect(gate.upload(expected)).rejects.toMatchObject({ status: 400 });
        }
        await expect(receipt.check()).rejects.toMatchObject({ status: 503 });
      } finally {
        cacheWrite.mockRestore();
      }
    },
  );

  it.each([
    { invalidatedFileId: file, blocksDelivery: true },
    { invalidatedFileId: 'da06db38-d404-4530-8cb9-90b20ea98312', blocksDelivery: false },
  ])('checks the file fence after the final runtime probe (blocks delivery: $blocksDelivery)', async ({ invalidatedFileId, blocksDelivery }) => {
    const { make, expected } = setup();
    const gate = make();
    const cacheWrite = vi.spyOn(CleanScanCache.prototype, 'record').mockImplementationOnce(() => {
      throw new Error('fixture cache storage unavailable');
    });
    try {
      const receipt = await gate.download(expected);
      fixture.probe.mockImplementationOnce(async () => {
        fixture.scan.mockImplementationOnce(async ({ object }) => ({ status: 'UNSCANNABLE', settlement: 'SETTLED', runtime, object }));
        await expect(gate.download({ ...expected, object: {
          ...expected.object, fileId: invalidatedFileId, storageKey: `${lesson}/${invalidatedFileId}`,
        } })).rejects.toMatchObject({ status: 400, response: { code: 'FILE_SCAN_UNSCANNABLE' } });
        return runtime;
      });
      if (blocksDelivery) await expect(receipt.check()).rejects.toMatchObject({ status: 503 });
      else await expect(receipt.check()).resolves.toBeUndefined();
    } finally {
      cacheWrite.mockRestore();
    }
  });

  it('expires a warm scan receipt before final delivery if the TTL elapses during I/O', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      const { make, expected } = setup();
      const gate = make();
      await (await gate.download(expected)).check();
      clock.mockReturnValue(1_800_086_399_999);
      const warm = await gate.download(expected);
      expect(warm.bytes).toBeUndefined();
      clock.mockReturnValue(1_800_086_400_000);
      await expect(warm.check()).rejects.toMatchObject({ status: 503 });
      expect(fixture.scan).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });

  it('scans plain text on each upload and primes the download cache for the exact immutable object', async () => {
    const { make, expected } = setup();
    const gate = make();
    await (await gate.upload(expected)).check();
    await (await gate.upload(expected)).check();
    await (await gate.download(expected)).check();
    expect(fixture.scan).toHaveBeenCalledTimes(2);
  });

  it('denies before Storage reads on authorization failure and before scanning on a hash mismatch', async () => {
    const { make, expected } = setup();
    const gate = make();
    await expect(gate.download({ ...expected, verify: async () => false })).rejects.toMatchObject({ status: 503 });
    expect(expected.read).not.toHaveBeenCalled();
    const mismatch = { ...expected, object: { ...expected.object, sha256: 'b'.repeat(64) } };
    await expect(gate.upload(mismatch)).rejects.toMatchObject({ status: 503 });
    expect(fixture.scan).not.toHaveBeenCalled();
  });

  it('keeps an incomplete scan retryable without recording CLEAN or a permanent block', async () => {
    const { make, expected, $queryRaw, rejectPending } = setup();
    const gate = make();
    fixture.scan.mockResolvedValueOnce({ status: 'UNSCANNABLE', settlement: 'SETTLED' });
    await expect(gate.upload(expected)).rejects.toMatchObject({ status: 503 });
    const download = await gate.download(expected);
    await download.check();
    expect(download.bytes).toBe(bytes);
    expect(fixture.scan).toHaveBeenCalledTimes(2);
    expect($queryRaw.mock.calls.some(([sql]) => sql.join('').includes('learning_file_block('))).toBe(false);
    expect(rejectPending).not.toHaveBeenCalled();
  });

  it.each([
    ['UNSCANNABLE', 'FILE_SCAN_UNSCANNABLE'], ['LIMIT_EXCEEDED', 'FILE_SCAN_LIMIT_EXCEEDED'],
  ])('returns a terminal upload error only for an attested %s result', async (status, code) => {
    const { make, expected, $queryRaw, rejectPending } = setup();
    const gate = make();
    fixture.scan.mockImplementationOnce(async ({ object }) => ({ status, settlement: 'SETTLED', runtime, object }));
    await expect(gate.upload(expected)).rejects.toMatchObject({ status: 400, response: { code } });
    const ref = expected.object;
    expect(rejectPending).toHaveBeenCalledExactlyOnceWith(ref.fileId, ref.storageKey, ref.objectVersion, ref.sha256, BigInt(ref.sizeBytes));
    expect($queryRaw.mock.calls.some(([sql]) => sql.join('').includes('learning_file_block('))).toBe(false);
    await (await gate.download(expected)).check();
    expect(fixture.scan).toHaveBeenCalledTimes(2);
  });

  it('keeps the upload retryable when the database cannot durably reject the exact version', async () => {
    const { make, expected, rejectPending } = setup();
    rejectPending.mockReturnValueOnce(false);
    fixture.scan.mockImplementationOnce(async ({ object }) => ({ status: 'UNSCANNABLE', settlement: 'SETTLED', runtime, object }));
    await expect(make().upload(expected)).rejects.toMatchObject({ status: 503 });
    expect(rejectPending).toHaveBeenCalledOnce();
  });

  it('fails closed on an unreadable READY download without scheduling deletion', async () => {
    const { make, expected, rejectPending } = setup();
    fixture.scan.mockImplementationOnce(async ({ object }) => ({ status: 'LIMIT_EXCEEDED', settlement: 'SETTLED', runtime, object }));
    await expect(make().download(expected)).rejects.toMatchObject({ status: 400, response: { code: 'FILE_SCAN_LIMIT_EXCEEDED' } });
    expect(rejectPending).not.toHaveBeenCalled();
  });

  it('retries once after a settled transient scanner error within the same request', async () => {
    const { make, expected } = setup();
    fixture.scan.mockResolvedValueOnce({ status: 'ERROR', settlement: 'SETTLED' });
    await (await make().upload(expected)).check();
    expect(fixture.scan).toHaveBeenCalledTimes(2);
    expect(expected.read).toHaveBeenCalledTimes(1);
  });

  it('retains the exact infection block across a Backend restart', async () => {
    const { make, expected } = setup();
    fixture.scan.mockResolvedValue({ status: 'INFECTED', settlement: 'SETTLED' });
    await expect(make().upload(expected)).rejects.toMatchObject({ status: 400 });
    await expect(make().download(expected)).rejects.toMatchObject({ status: 503 });
    expect(fixture.scan).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch again after unconfirmed stop, even with a healthy unchanged probe', async () => {
    const { make, expected } = setup();
    const gate = make();
    fixture.scan.mockResolvedValue({ status: 'TIMEOUT', settlement: 'UNCERTAIN' });
    await expect(gate.upload(expected)).rejects.toMatchObject({ status: 503 });
    await expect(gate.download(expected)).rejects.toMatchObject({ status: 503 });
    expect(fixture.scan).toHaveBeenCalledTimes(1);
  });

  it('resumes only after the exclusive supervisor provides a new daemon invocation', async () => {
    const { make, expected } = setup();
    const gate = make();
    fixture.scan.mockResolvedValueOnce({ status: 'TIMEOUT', settlement: 'UNCERTAIN' });
    await expect(gate.download(expected)).rejects.toMatchObject({ status: 503 });
    await expect(gate.download(expected)).rejects.toMatchObject({ status: 503 });
    const recovered = { ...runtime, instanceId: 'instance-b' };
    fixture.probe.mockResolvedValue(recovered);
    fixture.scan.mockImplementationOnce(async ({ object }) => ({ status: 'CLEAN', settlement: 'SETTLED', runtime: recovered, object }));
    await (await gate.download(expected)).check();
    expect(fixture.scan).toHaveBeenCalledTimes(2);
  });
});
