import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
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

function setup(marker = 1, flag = true) {
  let blocked = false;
  const $queryRaw = vi.fn((strings: TemplateStringsArray) => {
    const query = strings.join('');
    if (query.includes('learning_file_fixture_scope')) return Promise.resolve([{ scope: marker }]);
    if (query.includes('learning_file_is_blocked')) return Promise.resolve([{ blocked }]);
    if (query.includes('learning_file_block(')) { blocked = true; return Promise.resolve([{ blocked }]); }
    throw new Error('Unexpected SQL');
  });
  const config = new ConfigService(flag ? { SECURITY_LEARNING_FIXTURE_SCAN: 'on', SECURITY_LEARNING_FIXTURE_ENV: 'test',
    SECURITY_LEARNING_FIXTURE_LESSONS: lesson, SECURITY_LEARNING_FIXTURE_ACCOUNTS: owner } : {});
  const expected: LearningScanInput = { lessonId: lesson, actorAccountId: owner, object: { fileId: file,
    storageKey: `${lesson}/${file}`, objectVersion: '["object","revision"]', sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') }, read: vi.fn().mockResolvedValue(bytes), verify: vi.fn().mockResolvedValue(true) };
  const make = () => new SecurityScanGateService(config, { $queryRaw } as unknown as PrismaService);
  return { make, expected, $queryRaw };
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
    const { make, expected, $queryRaw } = setup();
    const gate = make();
    fixture.scan.mockResolvedValueOnce({ status: 'UNSCANNABLE', settlement: 'SETTLED' });
    await expect(gate.upload(expected)).rejects.toMatchObject({ status: 503 });
    const download = await gate.download(expected);
    await download.check();
    expect(download.bytes).toBe(bytes);
    expect(fixture.scan).toHaveBeenCalledTimes(2);
    expect($queryRaw.mock.calls.some(([sql]) => sql.join('').includes('learning_file_block('))).toBe(false);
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
